/**
 * Small in-memory fixed-window limiter for unauthenticated forms (signup, recovery)
 * that Better Auth's own rate limiter does not cover. Per process: with several
 * server instances each one keeps its own count.
 */
export function createLimiter(opts: { max: number; windowMs: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return {
    /** Returns false when the key is over its limit for the current window. */
    take(key: string): boolean {
      const now = Date.now();
      if (hits.size > 10_000) {
        for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
      }
      const entry = hits.get(key);
      if (!entry || entry.resetAt <= now) {
        hits.set(key, { count: 1, resetAt: now + opts.windowMs });
        return true;
      }
      entry.count += 1;
      return entry.count <= opts.max;
    },
    reset(key: string) {
      hits.delete(key);
    },
  };
}

export const clientIp = (headers: Headers) =>
  headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "local";
