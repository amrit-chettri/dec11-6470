/** Operator-only. Run in a private terminal with the production environment loaded. */
import { Writable } from "node:stream";
import { createInterface } from "node:readline/promises";
import { randomBytes } from "node:crypto";
import { eq } from "./query";
import { createOTP } from "@better-auth/utils/otp";
import { constantTimeEqual, hashPassword, symmetricEncrypt } from "better-auth/crypto";
import { z } from "zod";
import { platformDirectory, platformSetup } from "../../shared/platform-paths";
import { db, mongo } from "./backend";
import * as s from "./schema";
import { assertReviewerEmailFree, issueReviewerInvite } from "../services/reviewer-credentials";
import { reviewerEncryptionKey } from "../services/reviewer-auth";

async function main() {
  const disabling = process.argv[2] === "--disable";
  const inviting = process.argv[2] === "--invite";
  const email = z.email().parse(process.argv[disabling || inviting ? 3 : 2]?.trim().toLowerCase());
  if (inviting) {
    const { code, expiresAt } = await issueReviewerInvite(db, email);
    console.log(`Platform owner setup for ${email}\n\nOpen ${platformSetup} on the website, then enter this one-time code:\n\n${code}\n\nExpires: ${expiresAt.toISOString()} (UTC). Keep this code private. Do not share the authenticator key.`);
    return;
  }
  const [existing] = await db.select({ id: s.user.id }).from(s.user).where(eq(s.user.email, email));
  if (disabling) {
    if (!existing) throw new Error("Reviewer not found.");
    await db.transaction(async (tx) => {
      const [row] = await tx.update(s.platformReviewers).set({ disabledAt: new Date() })
        .where(eq(s.platformReviewers.userId, existing.id)).returning({ userId: s.platformReviewers.userId });
      if (!row) throw new Error("Reviewer not found.");
      await tx.delete(s.reviewerGrants).where(eq(s.reviewerGrants.userId, existing.id));
      await tx.delete(s.session).where(eq(s.session.userId, existing.id));
    });
    console.log("Reviewer disabled and signed out.");
    return;
  }
  if (existing) throw new Error("Use a new dedicated email. Existing accounts are never elevated.");
  if (!process.stdin.isTTY || !process.stderr.isTTY) throw new Error("Run enrollment from a trusted, private terminal.");
  const terminal = createInterface({ input: process.stdin, terminal: true, output: new Writable({ write(_chunk, _enc, cb) { cb(); } }) });
  terminal.on("SIGINT", () => { terminal.close(); process.exit(130); });
  async function hidden(prompt: string) {
    process.stderr.write(prompt);
    const value = await terminal.question("");
    process.stderr.write("\n");
    return value;
  }
  try {
    const password = await hidden("New reviewer password (min 16 characters, input hidden): ");
    if (!z.string().min(16).max(128).safeParse(password).success || password !== await hidden("Confirm password: ")) throw new Error("Password length or confirmation invalid.");
    const seed = randomBytes(24).toString("base64url");
    const otp = createOTP(seed);
    const uri = otp.url("Himalayan Kitchen Review", email);
    process.stderr.write(`Add this setup key to your authenticator (time-based, 6 digits, 30 seconds). Keep it private.\n${new URL(uri).searchParams.get("secret")}\n`);
    const code = await hidden("Enter a code from your authenticator to confirm: ");
    if (!/^\d{6}$/.test(code) || !constantTimeEqual(await otp.totp(), code)) throw new Error("Authenticator confirmation failed. No account was created.");
    const id = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    const totpCiphertext = await symmetricEncrypt({ key: reviewerEncryptionKey(), data: seed });
    const now = new Date();
    await db.transaction(async (tx) => {
      await assertReviewerEmailFree(tx, email);
      await tx.insert(s.user).values({ id, name: "Platform reviewer", email, role: "platform_reviewer", createdAt: now, updatedAt: now });
      await tx.insert(s.account).values({ id: crypto.randomUUID(), accountId: id, providerId: "credential", userId: id, password: passwordHash, createdAt: now, updatedAt: now });
      await tx.insert(s.platformReviewers).values({ userId: id, totpCiphertext });
    });
    console.log(`Reviewer enrolled. Sign in at ${platformDirectory}.`);
  } finally { terminal.close(); }
}

main().finally(() => mongo?.client.close()).catch((err) => {
  console.error(err instanceof Error && !err.message.includes("Failed query") ? err.message : "Reviewer provisioning failed.");
  process.exitCode = 1;
});
