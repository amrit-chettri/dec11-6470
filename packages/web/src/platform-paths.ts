export const platformDirectory = "/main-panel";
export const platformSetup = `${platformDirectory}/setup`;
export const platformAccount = `${platformDirectory}/account`;
export const platformPayments = `${platformDirectory}/payments`;
export const platformSubscriptions = `${platformDirectory}/subscriptions`;
export const platformSettings = `${platformDirectory}/settings`;

export function isPlatformPath(path: string) {
  return path === platformDirectory || path.startsWith(`${platformDirectory}/`);
}