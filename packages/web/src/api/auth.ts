import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer, phoneNumber } from "better-auth/plugins";
import { isValidPhone, normalizePhone } from "./services/phone";
import { authRateLimitStorage } from "./database/mongo-rate-limit";
import { db, mongo, turso } from "./database/backend";
import { defaultRestaurantId } from "./services/restaurants";
import { eq } from "./database/query";
import { user } from "./database/schema";
import { isEnrolledReviewer } from "./services/reviewer-auth";
import { authSecret, platformOnly, roleOnSurface, websiteOrigin, webSurface } from "./surface";

// Admins sign in with phone number + password (phone-number plugin). Email + password
// still works for accounts created before phone login. Better Auth's own sign-up
// endpoints stay disabled: accounts are created by the account.signup procedure
// (which also creates the restaurant and security answers), by admins.users.create,
// or by `bun run seed:admin`. Password recovery uses security questions
// (account.recovery), so the plugin's SMS/OTP endpoints are switched off.
export const auth = betterAuth({
  basePath: "/api/auth",
  baseURL: process.env.WEBSITE_URL,
  database: mongo ? mongodbAdapter(mongo.database, { client: mongo.client }) : drizzleAdapter(turso!, { provider: "sqlite" }),
  advanced: {
    ...(mongo ? { database: { generateId: () => crypto.randomUUID() } } : {}),
    ...(platformOnly ? { cookiePrefix: "hk-platform", defaultCookieAttributes: { sameSite: "strict" as const } } : {}),
  },
  emailAndPassword: { enabled: true, disableSignUp: true },
  disabledPaths: [
    "/phone-number/send-otp",
    "/phone-number/verify",
    "/phone-number/request-password-reset",
    "/phone-number/reset-password",
  ],
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (!["/change-password", "/set-password", "/change-email"].includes(ctx.path)) return;
      const current = await getSessionFromCtx(ctx);
      if (current?.user.role === "platform_reviewer") {
        throw new APIError("FORBIDDEN", { message: "Use Account settings in the platform console to change credentials." });
      }
    }),
  },
  secret: authSecret(),
  trustedOrigins: (request) => {
    const origin = request?.headers.get("origin");
    if (websiteOrigin) return [websiteOrigin.origin];
    if (!origin || !request) return [];
    try {
      // Dev/preview can terminate HTTPS at a reverse proxy. Trust the browser
      // origin only when the request was sent to that same host.
      const url = new URL(origin);
      return /^https?:$/.test(url.protocol) && url.host === new URL(request.url).host ? [url.origin] : [];
    } catch {
      return [];
    }
  },
  rateLimit: { enabled: true, ...(mongo ? { customStorage: authRateLimitStorage(mongo.database) } : {}), customRules: { "/sign-in/phone-number": { window: 60, max: 10 } } },
  user: {
    additionalFields: {
      role: { type: "string", defaultValue: "customer", input: false },
    },
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          if (webSurface !== "combined") {
            const [identity] = await db.select({ role: user.role }).from(user).where(eq(user.id, session.userId));
            if (!identity || !roleOnSurface(identity.role) ||
                (platformOnly && !(await isEnrolledReviewer(db, session.userId)))) {
              throw new APIError("UNAUTHORIZED", { message: "Email or password is incorrect." });
            }
          }
          return { data: { ...session, activeRestaurantId: platformOnly ? undefined : await defaultRestaurantId(db, session.userId) } };
        },
      },
    },
  },
  session: {
    additionalFields: {
      // Set server-side on sign-in and on restaurant switches.
      activeRestaurantId: { type: "number", required: false, input: false },
    },
  },
  plugins: platformOnly ? [] : [
    bearer({ requireSignature: true }),
    phoneNumber({
      // Required by the plugin type; unreachable because the OTP paths are disabled.
      sendOTP: () => {
        throw new Error("SMS codes are not enabled");
      },
      // Same canonical form the signup and recovery procedures store.
      phoneNumberValidator: (value) => isValidPhone(value) && value === normalizePhone(value),
    }),
  ],
});
