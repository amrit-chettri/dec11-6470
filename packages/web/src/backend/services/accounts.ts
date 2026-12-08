import { ORPCError } from "@orpc/server";
import { hashPassword } from "better-auth/crypto";
import { eq } from "../database/query";
import type { DB } from "../database/db-type";
import * as s from "../database/schema";
import { assertReviewerEmailFree } from "./reviewer-credentials";
import { placeholderEmail } from "../../shared/phone";

/** Fails with CONFLICT when the phone or the (real) email is already registered. */
export async function assertIdentityFree(db: DB, phone: string, email: string | null, exceptUserId?: string) {
  const [byPhone] = await db
    .select({ id: s.user.id })
    .from(s.user)
    .where(eq(s.user.phoneNumber, phone));
  if (byPhone && byPhone.id !== exceptUserId) {
    throw new ORPCError("CONFLICT", { message: "An account with this phone number already exists" });
  }
  if (email) {
    await assertReviewerEmailFree(db, email);
    const [byEmail] = await db.select({ id: s.user.id }).from(s.user).where(eq(s.user.email, email));
    if (byEmail && byEmail.id !== exceptUserId) {
      throw new ORPCError("CONFLICT", { message: "An account with this email already exists" });
    }
  }
}

/**
 * Inserts an administrator user plus a Better Auth credential account, the same rows
 * Better Auth itself writes on sign-up. Run inside a transaction.
 */
export async function insertAdminUser(
  tx: DB,
  input: { name: string; phone: string; email: string | null; password: string },
) {
  await assertIdentityFree(tx, input.phone, input.email);
  const id = crypto.randomUUID();
  const now = new Date();
  await tx.insert(s.user).values({
    id,
    name: input.name,
    email: input.email ?? placeholderEmail(input.phone),
    emailVerified: false,
    phoneNumber: input.phone,
    phoneNumberVerified: false,
    role: "admin",
    createdAt: now,
    updatedAt: now,
  });
  await tx.insert(s.account).values({
    id: crypto.randomUUID(),
    accountId: id,
    providerId: "credential",
    userId: id,
    password: await hashPassword(input.password),
    createdAt: now,
    updatedAt: now,
  });
  return { id, createdAt: now };
}
