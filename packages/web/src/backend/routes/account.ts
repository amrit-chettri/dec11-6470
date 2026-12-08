import { z } from "zod";
import { and, eq } from "../database/query";
import { ORPCError } from "@orpc/server";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { base } from "../../api/__core/app";
import { adminAnyRestaurant } from "../middleware/auth";
import { mongoLimiter } from "../database/mongo-rate-limit";
import { db, mongo } from "../database/backend";
import * as s from "../database/schema";
import { assertIdentityFree, insertAdminUser } from "../services/accounts";
import { clientIp, createLimiter } from "../services/attempt-limiter";
import { isPlaceholderEmail, isValidPhone, normalizePhone } from "../../shared/phone";
import { insertRestaurant } from "../services/restaurants";
import {
  QUESTION_IDS,
  SECURITY_QUESTIONS,
  checkSecurityAnswers,
  decoyQuestionIds,
  questionText,
  saveSecurityAnswers,
  userQuestionIds,
} from "../services/security-questions";

export const phoneInput = z
  .string()
  .max(30)
  .transform(normalizePhone)
  .refine(isValidPhone, "Enter a valid phone number (7 to 15 digits)");

const optionalEmail = z
  .union([z.literal(""), z.string().trim().toLowerCase().email("Enter a valid email").max(120)])
  .optional()
  .transform((v) => (v ? v : null));

const password = z.string().min(8, "Password must be at least 8 characters").max(128);

const twoQuestions = z
  .array(
    z.object({
      questionId: z.enum(QUESTION_IDS),
      answer: z.string().trim().min(2, "Answers need at least 2 characters").max(100),
    }),
  )
  .length(2, "Pick two security questions")
  .refine((a) => a[0].questionId !== a[1].questionId, "Pick two different questions");

function formLimiter(namespace: string, max: number, windowMs: number) {
  if (!mongo) return createLimiter({ max, windowMs });
  const store = mongoLimiter(mongo.database, namespace);
  return { take: async (key: string) => (await store.consume(key, { max, windowMs })).allowed, reset: store.reset };
}
const signupLimiter = formLimiter("signup", 10, 60 * 60_000);
const lookupLimiter = formLimiter("recovery-lookup", 30, 15 * 60_000);
const resetPhoneLimiter = formLimiter("recovery-phone", 5, 15 * 60_000);
const resetIpLimiter = formLimiter("recovery-ip", 20, 15 * 60_000);

const tooMany = () =>
  new ORPCError("TOO_MANY_REQUESTS", { message: "Too many attempts. Wait 15 minutes and try again." });

async function findByPhone(phone: string) {
  const [row] = await db.select().from(s.user).where(eq(s.user.phoneNumber, phone));
  return row ?? null;
}

async function credentialHash(userId: string) {
  const [row] = await db
    .select({ password: s.account.password })
    .from(s.account)
    .where(and(eq(s.account.userId, userId), eq(s.account.providerId, "credential")));
  return row?.password ?? null;
}

export const account = {
  /** The fixed list of 8 security questions. */
  questions: base.handler(() => SECURITY_QUESTIONS.map((q) => ({ id: q.id, text: q.text }))),

  /**
   * Admin self-registration: creates the admin, their hashed security answers and
   * their first restaurant in one transaction. The client signs in by phone afterwards.
   */
  signup: base
    .input(
      z.object({
        name: z.string().trim().min(1, "Name is required").max(80),
        phone: phoneInput,
        email: optionalEmail,
        password,
        restaurantName: z.string().trim().min(2, "Enter the restaurant name").max(100),
        questions: twoQuestions,
      }),
    )
    .handler(async ({ input, context }) => {
      if (!(await signupLimiter.take(clientIp(context.headers)))) throw tooMany();
      const result = await db.transaction(async (tx) => {
        const user = await insertAdminUser(tx, input);
        await saveSecurityAnswers(tx, user.id, input.questions);
        const restaurant = await insertRestaurant(tx, user.id, input.restaurantName);
        return { restaurantId: restaurant.id };
      });
      return { ok: true, phone: input.phone, restaurantId: result.restaurantId };
    }),

  recovery: {
    /**
     * The two questions for a phone number. Unknown numbers get stable decoy
     * questions, so this screen does not reveal which numbers are registered.
     */
    questions: base.input(z.object({ phone: phoneInput })).handler(async ({ input, context }) => {
      if (!(await lookupLimiter.take(clientIp(context.headers)))) throw tooMany();
      const user = await findByPhone(input.phone);
      const own = user ? await userQuestionIds(db, user.id) : [];
      const ids = own.length >= 2 ? own : decoyQuestionIds(input.phone);
      return { phone: input.phone, questions: ids.map((id) => ({ id, text: questionText(id) })) };
    }),

    /** Checks both answers, sets the new password and signs the account out everywhere. */
    reset: base
      .input(
        z.object({
          phone: phoneInput,
          answers: z
            .array(z.object({ questionId: z.string().max(40), answer: z.string().max(100) }))
            .length(2),
          newPassword: password,
        }),
      )
      .handler(async ({ input, context }) => {
        if (!(await resetIpLimiter.take(clientIp(context.headers)))) throw tooMany();
        if (!(await resetPhoneLimiter.take(input.phone))) throw tooMany();
        const user = await findByPhone(input.phone);
        const ok = user ? await checkSecurityAnswers(db, user.id, input.answers) : false;
        if (!user || !ok) {
          throw new ORPCError("BAD_REQUEST", { message: "Those answers don't match our records" });
        }
        const hash = await hashPassword(input.newPassword);
        await db.transaction(async (tx) => {
          const updated = await tx
            .update(s.account)
            .set({ password: hash, updatedAt: new Date() })
            .where(and(eq(s.account.userId, user.id), eq(s.account.providerId, "credential")))
            .returning({ id: s.account.id });
          if (updated.length === 0) {
            throw new ORPCError("BAD_REQUEST", { message: "This account has no password to reset" });
          }
          await tx.delete(s.session).where(eq(s.session.userId, user.id));
        });
        await resetPhoneLimiter.reset(input.phone);
        return { ok: true };
      }),
  },

  /** The signed-in admin's own login phone, real email (if any) and chosen questions. */
  profile: adminAnyRestaurant.handler(async ({ context }) => {
    const [row] = await db.select().from(s.user).where(eq(s.user.id, context.user.id));
    const questionIds = await userQuestionIds(db, context.user.id);
    return {
      name: row?.name ?? "",
      phone: row?.phoneNumber ?? null,
      email: row && !isPlaceholderEmail(row.email) ? row.email : null,
      questions: questionIds.map((id) => ({ id, text: questionText(id) })),
    };
  }),

  /** Sets the login phone and replaces the security questions. Needs the current password. */
  updateRecovery: adminAnyRestaurant
    .input(z.object({ currentPassword: z.string().min(1).max(128), phone: phoneInput, questions: twoQuestions }))
    .handler(async ({ input, context }) => {
      const hash = await credentialHash(context.user.id);
      if (!hash || !(await verifyPassword({ hash, password: input.currentPassword }))) {
        throw new ORPCError("BAD_REQUEST", { message: "Current password is incorrect" });
      }
      await assertIdentityFree(db, input.phone, null, context.user.id);
      await db.transaction(async (tx) => {
        await tx
          .update(s.user)
          .set({ phoneNumber: input.phone, updatedAt: new Date() })
          .where(eq(s.user.id, context.user.id));
        await saveSecurityAnswers(tx, context.user.id, input.questions);
      });
      return { ok: true, phone: input.phone };
    }),
};
