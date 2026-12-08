import { ArrowRight, MapPin, Phone, Utensils } from "lucide-react";
import { Link } from "wouter";
import { PublicLayout } from "../components/public-layout";
import { useRestaurant } from "../queries/public";

function MountainArtwork() {
  return (
    <div aria-hidden="true" className="hk-hero-art relative min-h-48 overflow-hidden rounded-[1.4rem] sm:min-h-64 md:min-h-full">
      <svg viewBox="0 0 520 420" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full" fill="none">
        <defs>
          <linearGradient id="ridge-blue" x1="115" y1="160" x2="489" y2="397" gradientUnits="userSpaceOnUse">
            <stop stopColor="#b3d2f7"/><stop offset="1" stopColor="#497bb6"/>
          </linearGradient>
          <linearGradient id="ridge-front" x1="258" y1="285" x2="349" y2="456" gradientUnits="userSpaceOnUse">
            <stop stopColor="#78a7dc"/><stop offset="1" stopColor="#3768a3"/>
          </linearGradient>
        </defs>
        <circle cx="369" cy="110" r="38" fill="#fff" opacity=".8"/>
        <circle cx="369" cy="110" r="52" stroke="#a7c6eb" opacity=".65"/>
        <circle cx="369" cy="110" r="64" stroke="#a7c6eb" strokeDasharray="2 7" opacity=".7"/>
        <path d="M0 231 101 146l67 58 69-85 74 91 46-17 47-39 116 89v177H0Z" fill="#b9d6f9"/>
        <path d="M0 305 79 254l49-56 49 22L272 89l74 103 35 28 29-20 110 89v131H0Z" fill="url(#ridge-blue)"/>
        <path d="m210 174 62-85 74 103-45-22-29-34-27 39-15-10Z" fill="#f5faff"/>
        <path d="m272 89 74 103 35 28 29-20 110 89-94-44-53 13-65-56Z" fill="#487ab6" opacity=".45"/>
        <path d="m0 371 114-85 86-31 62 45 74 17 68-38 116 52v89H0Z" fill="url(#ridge-front)"/>
        <g stroke="#eef7ff" opacity=".5" strokeWidth="1.2">
          <path d="m0 385 119-82 80-29 56 40 81 19 69-35 115 48"/>
          <path d="m0 403 128-84 72-27 51 35 87 22 68-32 114 46"/>
          <path d="m0 421 135-86 63-25 46 29 94 26 70-30 112 45"/>
          <path d="m25 422 117-71 56-24 40 25 101 30 68-29 113 44"/>
        </g>
      </svg>
    </div>
  );
}

function Home() {
  const { data: r } = useRestaurant();
  return (
    <PublicLayout>
      <section className="hk-raised grid gap-4 rounded-[1.75rem] p-3 sm:p-4 md:grid-cols-[1.14fr_1fr]">
        <div className="px-5 py-8 sm:px-8 sm:py-12 md:px-9 md:py-16 motion-safe:animate-[fade-up_0.5s_ease-out_both]">
          <p className="hk-kicker flex items-center gap-2"><span className="h-px w-5 bg-current" />{r?.tagline || "Home-style Himalayan cooking"}</p>
          <h1 className="font-display mt-5 text-[clamp(2.5rem,6vw,4.8rem)] leading-[1.02] [overflow-wrap:anywhere]">{r?.name ?? "Welcome"}</h1>
          <p className="mt-5 max-w-sm text-base leading-relaxed text-[var(--hk-muted)] sm:text-lg">
            Momo, dal bhat, thukpa and slow curries. Order for your table or take away.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/menu" className="hk-action inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold">See the menu <ArrowRight size={16} aria-hidden="true" /></Link>
            <Link href="/checkout" className="hk-secondary inline-flex items-center rounded-xl px-5 py-3 text-sm font-semibold">Order now</Link>
          </div>
        </div>
        <MountainArtwork />
      </section>
      <section aria-label="Visit and ordering information" className="hk-raised mt-5 grid gap-5 rounded-2xl p-5 sm:grid-cols-2 sm:divide-x sm:divide-[var(--hk-line)] sm:p-6">
        <div className="flex items-start gap-4">
          <span className="hk-inset grid size-11 shrink-0 place-items-center rounded-xl text-[var(--hk-blue)]"><MapPin size={19} aria-hidden="true" /></span>
          <div><h2 className="font-semibold">Visit us</h2><p className="mt-1 text-sm leading-relaxed text-[var(--hk-muted)]">{r?.address || "Address coming soon"}</p>
            {r?.phone && <p className="mt-1 flex items-center gap-2 text-sm text-[var(--hk-muted)]"><Phone size={13} aria-hidden="true" />{r.phone}</p>}
          </div>
        </div>
        <div className="flex items-start gap-4 border-t border-[var(--hk-line)] pt-5 sm:border-t-0 sm:pl-6 sm:pt-0">
          <span className="hk-inset grid size-11 shrink-0 place-items-center rounded-xl text-[var(--hk-blue)]"><Utensils size={18} aria-hidden="true" /></span>
          <div><h2 className="font-semibold">Dine in or take away</h2><p className="mt-1 text-sm leading-relaxed text-[var(--hk-muted)]">Choose how you’d like to order at checkout.</p></div>
        </div>
      </section>
    </PublicLayout>
  );
}

export default Home;
