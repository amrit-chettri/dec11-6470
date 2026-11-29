import { createHash } from "node:crypto";
import type { Db } from "mongodb";
import { LIMITS } from "./mongo-schema";

type Counter = { _id: string; count: number; lastRequest: number; resetAt: Date };
export function mongoLimiter(db: Db, namespace: string) {
  const collection = db.collection<Counter>(LIMITS);
  const idFor = (key: string) => createHash("sha256").update(namespace).update("\0").update(key).digest("hex");
  return {
    async consume(key: string, opts: { max: number; windowMs: number; sliding?: boolean }) {
      const now = Date.now();
      const id = idFor(key);
      const expired = { $lte: [{ $ifNull: ["$resetAt", new Date(0)] }, new Date(now)] };
      const count = { $ifNull: ["$count", 0] };
      const allowed = { $or: [expired, { $lt: [count, opts.max] }] };
      const newWindow = opts.sliding ? allowed : expired;
      const pipeline = [{ $set: {
        count: { $cond: [expired, 1, { $min: [{ $add: [count, 1] }, opts.max + 1] }] },
        lastRequest: { $cond: [allowed, now, "$lastRequest"] },
        resetAt: { $cond: [newWindow, new Date(now + opts.windowMs), "$resetAt"] },
      } }];
      const filter = { _id: id };
      let record;
      try {
        record = await collection.findOneAndUpdate(filter, pipeline, { upsert: true, returnDocument: "after" });
      } catch (error) {
        // Concurrent first requests can race to upsert the same key. Count both.
        if (!error || typeof error !== "object" || !("code" in error) || error.code !== 11000) throw error;
        record = await collection.findOneAndUpdate(filter, pipeline, { upsert: true, returnDocument: "after" });
      }
      if (!record) throw new Error("Could not record rate-limit attempt.");
      return record.count <= opts.max
        ? { allowed: true, retryAfter: null }
        : { allowed: false, retryAfter: Math.max(1, Math.ceil((record.resetAt.getTime() - now) / 1_000)) };
    },
    async get(key: string) {
      const record = await collection.findOne({ _id: idFor(key), resetAt: { $gt: new Date() } });
      return record ? { key, count: record.count, lastRequest: record.lastRequest } : null;
    },
    async set(key: string, value: { count: number; lastRequest: number }) {
      await collection.updateOne({ _id: idFor(key) }, { $set: { ...value, resetAt: new Date(value.lastRequest + 60_000) } }, { upsert: true });
    },
    async reset(key: string) { await collection.deleteOne({ _id: idFor(key) }); },
  };
}

export function authRateLimitStorage(db: Db) {
  const store = mongoLimiter(db, "auth");
  return {
    get: store.get, set: store.set,
    consume: (key: string, rule: { max: number; window: number }) => store.consume(key, { max: rule.max, windowMs: rule.window * 1_000, sliding: true }),
  };
}
