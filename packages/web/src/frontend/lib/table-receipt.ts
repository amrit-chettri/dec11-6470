type Receipt = { orderId: number; receipt: string; tableNumber: number | null; subtotalCents: number };
const memory = new Map<string, string>();
const receiptKey = (restaurantId: number | undefined, orderId?: number) => `hk:table-receipt:${restaurantId ?? "main"}:${orderId ?? "latest"}`;

export function saveTableReceipt(restaurantId: number | undefined, details: Receipt) {
  for (const key of [receiptKey(restaurantId, details.orderId), receiptKey(restaurantId)]) {
    const value = JSON.stringify(details);
    memory.set(key, value);
    try { sessionStorage.setItem(key, value); } catch { /* Keep the receipt for this visit even if storage is restricted. */ }
  }
}

export function readTableReceipt(restaurantId: number | undefined, orderId?: number): Receipt | null {
  const key = receiptKey(restaurantId, orderId);
  try {
    const receipt = JSON.parse(memory.get(key) ?? sessionStorage.getItem(key) ?? "null") as Receipt | null;
    return receipt && Number.isSafeInteger(receipt.orderId) && receipt.orderId > 0 && /^[\w-]{43}$/.test(receipt.receipt) ? receipt : null;
  } catch { return null; }
}
