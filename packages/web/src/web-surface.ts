// Deployment-time setting. No request, query string or browser state can select it.
export type WebSurface = "restaurant" | "platform" | "combined";

export function parseWebSurface(value: string | undefined): WebSurface {
  if (value === undefined || value === "restaurant") return "restaurant";
  if (value === "platform" || value === "combined") return value;
  throw new Error("HK_WEB_SURFACE must be restaurant, platform, or combined.");
}
