import { backendFrom } from "./backend-config";
// Creates or promotes an administrator. Credentials come from the environment,
// never from source code:
//   ADMIN_EMAIL=... ADMIN_PASSWORD=... [ADMIN_NAME=...] bun run seed:admin
import { eq } from "drizzle-orm";
import { hashPassword } from "better-auth/crypto";
import * as s from "./schema";

// Admins created here become owners of the original restaurant (id 1).
const RID = 1;

if (backendFrom(process.env).backend !== "turso") throw new Error("Legacy seed commands are Turso-only. Use normal signup in MongoDB.");
const { db } = await import("../../api/database/__client");

async function ensureOwner(userId: string) {
  await db.insert(s.restaurants).values({ id: RID, name: "Himalayan Kitchen" }).onConflictDoNothing();
  await db
    .insert(s.restaurantMemberships)
    .values({ restaurantId: RID, userId, role: "owner" })
    .onConflictDoNothing();
}

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD ?? "";
  const name = process.env.ADMIN_NAME?.trim() || "Administrator";
  if (!email || !email.includes("@")) throw new Error("Set ADMIN_EMAIL to a valid email");
  if (password.length < 8) throw new Error("Set ADMIN_PASSWORD (at least 8 characters)");

  const now = new Date();
  const hash = await hashPassword(password);
  const [existing] = await db.select().from(s.user).where(eq(s.user.email, email));

  if (existing) {
    await db.update(s.user).set({ role: "admin", updatedAt: now }).where(eq(s.user.id, existing.id));
    await db
      .update(s.account)
      .set({ password: hash, updatedAt: now })
      .where(eq(s.account.userId, existing.id));
    await ensureOwner(existing.id);
    console.log(`Promoted ${email} to admin and reset the password.`);
    return;
  }

  const id = crypto.randomUUID();
  await db.insert(s.user).values({ id, name, email, emailVerified: true, role: "admin", createdAt: now, updatedAt: now });
  await db.insert(s.account).values({
    id: crypto.randomUUID(),
    accountId: id,
    providerId: "credential",
    userId: id,
    password: hash,
    createdAt: now,
    updatedAt: now,
  });
  await ensureOwner(id);
  console.log(`Created admin ${email}.`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e.message ?? e);
    process.exit(1);
  });
