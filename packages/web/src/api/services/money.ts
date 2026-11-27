/**
 * Money helpers. All amounts are integer paisa (1 NPR = 100 paisa).
 * No floating-point arithmetic touches stored values; only display formatting
 * converts to a decimal string.
 */

export function formatMoney(cents: number, currency = "NPR"): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const wholeStr = whole.toLocaleString("en-US");
  const amount = frac === 0 ? wholeStr : `${wholeStr}.${String(frac).padStart(2, "0")}`;
  return `${negative ? "-" : ""}${currency} ${amount}`;
}

export type BillInput = {
  lines: { quantity: number; unitPriceCents: number }[];
  discountCents: number;
  taxRateBps: number;
};

export type BillTotals = {
  subtotalCents: number;
  discountCents: number;
  taxableCents: number;
  taxCents: number;
  totalCents: number;
};

/**
 * Pure bill calculation. The server is the only place this runs for authoritative
 * totals. Line totals are quantity x unit price, subtotal is the sum of lines,
 * the discount is clamped to the subtotal, tax is rounded half-up in integer math.
 */
export function calculateBill(input: BillInput): BillTotals {
  const subtotalCents = input.lines.reduce(
    (sum, l) => sum + l.quantity * l.unitPriceCents,
    0,
  );
  const discountCents = Math.min(Math.max(0, input.discountCents), subtotalCents);
  const taxableCents = subtotalCents - discountCents;
  const taxCents = Math.floor((taxableCents * input.taxRateBps + 5000) / 10000);
  return {
    subtotalCents,
    discountCents,
    taxableCents,
    taxCents,
    totalCents: taxableCents + taxCents,
  };
}
