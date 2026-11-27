import { useSyncExternalStore } from "react";

export type CartLine = { menuItemId: number; name: string; priceCents: number; quantity: number };

const KEY = "hk-cart";
let lines: CartLine[] = read();
const listeners = new Set<() => void>();

function read(): CartLine[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as CartLine[]) : [];
  } catch {
    return [];
  }
}

function write(next: CartLine[]) {
  lines = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage full or blocked: keep in memory */
  }
  listeners.forEach((l) => l());
}

export const cart = {
  add(item: Omit<CartLine, "quantity">, quantity = 1) {
    const found = lines.find((l) => l.menuItemId === item.menuItemId);
    write(
      found
        ? lines.map((l) =>
            l.menuItemId === item.menuItemId ? { ...l, quantity: Math.min(50, l.quantity + quantity) } : l,
          )
        : [...lines, { ...item, quantity }],
    );
  },
  setQuantity(menuItemId: number, quantity: number) {
    write(
      quantity <= 0
        ? lines.filter((l) => l.menuItemId !== menuItemId)
        : lines.map((l) => (l.menuItemId === menuItemId ? { ...l, quantity: Math.min(50, quantity) } : l)),
    );
  },
  clear() {
    write([]);
  },
  /**
   * Re-price the cart from the live menu. Prices and names change when staff edit
   * the menu; items that were removed or hidden are dropped. Writes only on change.
   */
  sync(menu: { id: number; name: string; priceCents: number; isAvailable: boolean }[]) {
    const live = new Map(menu.filter((m) => m.isAvailable).map((m) => [m.id, m]));
    let changed = false;
    const next: CartLine[] = [];
    for (const l of lines) {
      const m = live.get(l.menuItemId);
      if (!m) {
        changed = true;
        continue;
      }
      if (m.priceCents !== l.priceCents || m.name !== l.name) changed = true;
      next.push({ ...l, name: m.name, priceCents: m.priceCents });
    }
    if (changed) write(next);
  },
};

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useCart() {
  const current = useSyncExternalStore(subscribe, () => lines, () => lines);
  const count = current.reduce((n, l) => n + l.quantity, 0);
  const subtotalCents = current.reduce((n, l) => n + l.quantity * l.priceCents, 0);
  return { lines: current, count, subtotalCents };
}
