import { useStorefrontId, storefrontMenu } from "../lib/storefront";
import { Link, useParams, useSearch } from "wouter";
import { PublicLayout } from "../components/public-layout";
import { Card, money } from "../components/kit";

function OrderPlaced() {
  const restaurantId = useStorefrontId();
  const { id } = useParams<{ id: string }>();
  const search = new URLSearchParams(useSearch());
  const table = search.get("table");
  const total = Number(search.get("total") ?? 0);
  return (
    <PublicLayout>
      <Card className="mx-auto max-w-lg text-center">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[var(--hk-blue)]">Order received</p>
        <h1 className="font-display mt-2 text-4xl font-bold">Thank you</h1>
        <p className="mt-4 text-[var(--hk-muted)]">
          Order <span className="font-semibold text-[var(--hk-ink)]">#{id}</span>
          {table ? <> for table <span className="font-semibold text-[var(--hk-ink)]">{table}</span></> : " for takeaway"}
        </p>
        {total > 0 && <p className="mt-2 tabular-nums">Items subtotal {money(total)}</p>}
        <Link href={storefrontMenu(restaurantId)} className="mt-6 inline-block text-sm font-semibold text-[var(--hk-blue)]">Order more</Link>
      </Card>
    </PublicLayout>
  );
}

export default OrderPlaced;
