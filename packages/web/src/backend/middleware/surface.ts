import type { Context, Next } from "hono";
import { auth } from "../auth";
import { isAllowedOrigin, platformOnly, roleOnSurface, webSurface } from "../surface";

const readSession = "GET /api/auth/get-session";
const coreAuth = new Set(["POST /api/auth/sign-in/email", "POST /api/auth/sign-out", readSession]);
const staffPhoneSignIn = "POST /api/auth/sign-in/phone-number";

export async function authOnSurface(c: Context) {
  const request = c.req.raw;
  const route = `${c.req.method} ${new URL(request.url).pathname}`;
  if (webSurface === "combined") return auth.handler(request);
  if (!coreAuth.has(route) && (platformOnly || route !== staffPhoneSignIn)) return c.notFound();
  const response = await auth.handler(request);
  if (route !== readSession || !response.ok) return response;
  // Keep old staff sessions during cutover, but don't surface any legacy owner
  // session from the former combined deployment on the restaurant address.
  const session: { user: { role?: string } } | null = await response.clone().json();
  return session && !roleOnSurface(session.user.role) ? c.json(null) : response;
}

export async function browserBoundary(c: Context, next: Next) {
  c.header("Cache-Control", "no-store");
  if (!isAllowedOrigin(c.req.raw)) return c.text("Request origin is not allowed", 403);
  await next();
}
