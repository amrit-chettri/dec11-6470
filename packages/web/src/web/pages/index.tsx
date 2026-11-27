import { Link } from "wouter";
import { PublicLayout } from "../components/public-layout";
import { useRestaurant } from "../queries/public";

function Home() {
  const restaurant = useRestaurant();
  const r = restaurant.data;
  return (
    <PublicLayout>
      <section className="grid gap-10 md:grid-cols-[1.2fr_1fr] md:items-end">
        <div className="motion-safe:animate-[fade-up_0.6s_ease-out_both]">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[var(--hk-saffron)]">
            {r?.tagline || "Home-style Himalayan cooking"}
          </p>
          <h1 className="font-display mt-3 text-5xl font-bold leading-[1.05] md:text-6xl">
            {r?.name ?? "Welcome"}
          </h1>
          <p className="mt-5 max-w-md text-[17px] leading-relaxed text-[var(--hk-muted)]">
            Momo, dal bhat, thukpa and slow curries. Order for your table or take away.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/menu" className="rounded-full bg-[var(--hk-saffron)] px-6 py-3 text-sm font-semibold text-white hover:bg-[#b05f20]">
              See the menu
            </Link>
            <Link href="/checkout" className="rounded-full border border-[var(--hk-line)] bg-white px-6 py-3 text-sm font-semibold hover:bg-[#f5efe4]">
              Order now
            </Link>
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--hk-ink)] p-7 text-[#f5e9d8] motion-safe:animate-[fade-up_0.6s_0.12s_ease-out_both]">
          <p className="font-display text-2xl">Visit us</p>
          <p className="mt-3 text-sm leading-relaxed opacity-80">{r?.address || "Address coming soon"}</p>
          {r?.phone && <p className="mt-2 text-sm opacity-80">{r.phone}</p>}
        </div>
      </section>
    </PublicLayout>
  );
}

export default Home;
