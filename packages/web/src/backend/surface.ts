import { parseWebSurface } from "../shared/web-surface";

export const webSurface = parseWebSurface(process.env.HK_WEB_SURFACE);
export const platformOnly = webSurface === "platform";

function getWebsiteOrigin(value: string | undefined) {
  if (webSurface === "combined") return null;
  const url = new URL(value ?? "");
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password ||
      !(url.protocol === "https:" || (loopback && url.protocol === "http:"))) {
    throw new Error("WEBSITE_URL must be a single HTTPS origin (HTTP is allowed only on loopback).");
  }
  return url;
}

export const websiteOrigin = getWebsiteOrigin(process.env.WEBSITE_URL);

export function authSecret() {
  if (!platformOnly) return process.env.BETTER_AUTH_SECRET;
  const secret = process.env.HK_PLATFORM_AUTH_SECRET;
  if (!secret || secret.length < 32 || secret === process.env.BETTER_AUTH_SECRET) {
    throw new Error("Set a separate, high-entropy HK_PLATFORM_AUTH_SECRET for the platform console.");
  }
  return secret;
}

export function roleOnSurface(role: string | null | undefined) {
  if (webSurface === "combined") return true;
  return platformOnly ? role === "platform_reviewer" : role !== "platform_reviewer";
}

export function isAllowedOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") return false;
  if (websiteOrigin && new URL(request.url).host !== websiteOrigin.host) return false;
  if (!origin) return true;
  try {
    const url = new URL(origin);
    if (url.origin !== origin || !/^https?:$/.test(url.protocol)) return false;
    return websiteOrigin ? origin === websiteOrigin.origin : url.host === new URL(request.url).host;
  } catch {
    return false;
  }
}
