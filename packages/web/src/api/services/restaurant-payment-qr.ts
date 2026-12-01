import type { DB } from "../database/db-type";
import { and, eq } from "../database/query";
import { restaurantPaymentQr as active, restaurantPaymentQrVersions as versions } from "../database/schema";

type Details = { recipientName: string; qrPng: string };

export async function getActiveQrId(db: DB, rid: number) {
  const [current] = await db.select({ id: active.qrVersionId }).from(active).where(eq(active.restaurantId, rid));
  return current?.id ?? null;
}

export async function getPaymentQr(db: DB, rid: number, id: number | null): Promise<Details | null> {
  if (id === null) return null;
  const [qr] = await db.select({ recipientName: versions.recipientName, qrPng: versions.qrPng }).from(versions)
    .where(and(eq(versions.restaurantId, rid), eq(versions.id, id)));
  return qr ?? null;
}

export async function savePaymentQr(db: DB, rid: number, details: Details) {
  await db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: versions.id }).from(versions).where(and(
      eq(versions.restaurantId, rid), eq(versions.recipientName, details.recipientName), eq(versions.qrPng, details.qrPng),
    )).limit(1);
    const id = existing?.id ?? (await tx.insert(versions).values({ restaurantId: rid, ...details }).returning({ id: versions.id }))[0]!.id;
    await tx.insert(active).values({ restaurantId: rid, qrVersionId: id })
      .onConflictDoUpdate({ target: active.restaurantId, set: { qrVersionId: id } });
  });
  return details;
}
