/**
 * Phone numbers are stored in one canonical form so login, signup and recovery
 * all match: spaces, dashes, dots and brackets are removed, a leading "+" is kept.
 * "+977 981-234 5678" -> "+9779812345678". "98 1234 5678" -> "9812345678".
 */
export function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  const plus = trimmed.startsWith("+") ? "+" : "";
  return plus + trimmed.replace(/\D/g, "");
}

/** 7 to 15 digits (E.164 maximum), optional leading "+". */
export function isValidPhone(normalized: string): boolean {
  return /^\+?\d{7,15}$/.test(normalized);
}

/** Better Auth requires a unique email. Phone-only accounts get an unroutable placeholder. */
export function placeholderEmail(normalizedPhone: string): string {
  return `${normalizedPhone.replace(/\D/g, "")}@noemail.invalid`;
}

export const isPlaceholderEmail = (email: string) => email.endsWith("@noemail.invalid");
