/** Formats integer paisa (1 NPR = 100 paisa) for display. */
export function formatMoney(cents: number, currency = "NPR"): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const wholeStr = whole.toLocaleString("en-US");
  const amount = frac === 0 ? wholeStr : `${wholeStr}.${String(frac).padStart(2, "0")}`;
  return `${negative ? "-" : ""}${currency} ${amount}`;
}
