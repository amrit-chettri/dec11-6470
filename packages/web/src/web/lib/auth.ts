import { createAuthClient } from "better-auth/react";
import { inferAdditionalFields, phoneNumberClient } from "better-auth/client/plugins";

// Cookie session against /api/auth. `role` is typed on the client so the admin
// shell can redirect early; the server still enforces it on every admin procedure.
export const authClient = createAuthClient({
  baseURL: window.location.origin,
  plugins: [phoneNumberClient(), inferAdditionalFields({ user: { role: { type: "string" } } })],
});

export const isAdmin = (user: { role?: string | null } | null | undefined) =>
  user?.role === "admin";
