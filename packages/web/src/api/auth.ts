import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer, phoneNumber } from "better-auth/plugins";
import { isValidPhone, normalizePhone } from "./services/phone";
import { db } from "./database";
import { defaultRestaurantId } from "./services/restaurants";

// Admins sign in with phone number + password (phone-number plugin). Email + password
// still works for accounts created before phone login. Better Auth's own sign-up
// endpoints stay disabled: accounts are created by the account.signup procedure
// (which also creates the restaurant and security answers), by admins.users.create,
// or by `bun run seed:admin`. Password recovery uses security questions
// (account.recovery), so the plugin's SMS/OTP endpoints are switched off.
export const auth = betterAuth({
  basePath: "/api/auth",
  baseURL: process.env.WEBSITE_URL,
  database: drizzleAdapter(db, { provider: "sqlite" }),
  emailAndPassword: { enabled: true, disableSignUp: true },
  disabledPaths: [
    "/phone-number/send-otp",
    "/phone-number/verify",
    "/phone-number/request-password-reset",
    "/phone-number/reset-password",
  ],
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins: (request) => {
    const origin = request?.headers.get("origin");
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
  rateLimit: { enabled: true, customRules: { "/sign-in/phone-number": { window: 60, max: 10 } } },
  user: {
    additionalFields: {
      role: { type: "string", defaultValue: "customer", input: false },
    },
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session) => ({
          data: { ...session, activeRestaurantId: await defaultRestaurantId(db, session.userId) },
        }),
      },
    },
  },
  session: {
    additionalFields: {
      // Set server-side on sign-in and on restaurant switches.
      activeRestaurantId: { type: "number", required: false, input: false },
    },
  },
  plugins: [
    bearer(),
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
