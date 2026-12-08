export function backendFrom(env: Record<string, string | undefined>) {
  const backend = env.DATABASE_BACKEND ?? "turso";
  if (backend === "turso") return { backend } as const;
  if (backend !== "mongodb") throw new Error("DATABASE_BACKEND must be turso or mongodb.");
  const uri = env.MONGODB_URI?.trim();
  const name = env.MONGODB_DATABASE?.trim();
  if (!uri || !/^mongodb(?:\+srv)?:\/\//.test(uri) || !name || !/^[\w-]{1,63}$/.test(name) || /^(admin|local|config)$/i.test(name)) {
    throw new Error("MongoDB requires MONGODB_URI and a valid, dedicated MONGODB_DATABASE.");
  }
  return { backend, uri, name } as const;
}
