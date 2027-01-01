/**
 * রিজকো — ডিল শোকেস (হোমের লাইভ-ডিল সেকশন — /flash-sale-এর চেয়েও উপরে)
 *
 * চলমান সব অ্যাডমিন-ডিল ক্যাম্পেইন এক জায়গায় — প্রতিটার নিজের লাইভ কাউন্টডাউন,
 * ব্যাজ, পণ্য-গ্রিড। ৩টি লেআউট-ভ্যারিয়েন্ট:
 *  - featured (ডিফল্ট): নিকটতম-শেষ ডিল বড় হিরো-কার্ডে + বাকিগুলো কম্প্যাক্ট স্ট্রিপ
 *  - stacked: /flash-sale-স্টাইল সব ডিল স্ট্যাক-কার্ডে (১২-পণ্য গ্রিড)
 *  - tabs: DealTabs (Daraz মেগা-ডিল ট্যাব)
 *
 * ডিল না থাকলে আগের ছাড়-গ্রিড ফলব্যাক (ফ্ল্যাশ-টাইটেল + কাউন্টডাউন) — খালি সেকশন কখনো নয়।
 */
import Link from 'next/link'
import type { FlashDealSection, ProductCardVM } from '@/lib/catalog'
import type { DealShowcaseLayout } from '@/lib/home-sections'
import { ProductCard } from './ProductCard'
import { Countdown } from './Countdown'
import { DealTabs } from './DealTabs'

/** এক ক্যাম্পেইনের সম্পূর্ণ কার্ড — লাইভ-ব্লিঙ্ক + কাউন্টডাউন + ব্যাজ + পণ্য-গ্রিড */
function CampaignCard({ s, tokenRate, limit }: { s: FlashDealSection; tokenRate: number; limit: number }) {
  return (
    <section className="overflow-hidden rounded-xl border border-orange-200 shadow-sm">
      <div className="bg-gradient-to-r from-orange-600 to-red-500 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-white sm:text-lg">
            {/* লাইভ-ব্লিঙ্কিং ডট — আর্জেন্সি (Daraz-স্টাইল) */}
            <span className="relative flex h-2.5 w-2.5 flex-none">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white/70" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white" />
            </span>
            ⚡ {s.title}
          </h3>
          {s.endsAt && (
            <div className="rounded-xl bg-black/25 px-3 py-1.5 ring-1 ring-white/25">
              <Countdown endsAt={s.endsAt} size="xl" />
            </div>
          )}
        </div>
        {s.subtitle && <p className="mt-0.5 text-xs text-orange-100">{s.subtitle}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {s.freeDelivery && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-700">🚚 ফ্রি ডেলিভারি</span>
          )}
          {s.tokenOnly && (
            <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-[11px] font-bold text-teal-700">🎟 টোকেনে কেনা শুধু</span>
          )}
          {s.note && <span className="text-xs text-orange-100">📝 {s.note}</span>}
          {s.gift && <span className="text-xs font-semibold text-white">🎁 {s.gift}</span>}
          {s.message && <span className="text-xs text-orange-100">📣 {s.message}</span>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5 bg-white p-3 sm:grid-cols-3 lg:grid-cols-6">
        {/* টোকেন-ডিলের সেকশন = টোকেন-ফর্ম (টোকেন-দাম, শুধু টোকেনে কেনা যায়) */}
        {s.products.slice(0, limit).map((p) => (
          <ProductCard key={p.id} p={p} tokenRate={tokenRate} tokenForm={s.tokenOnly} />
        ))}
      </div>
      <div className="bg-white px-3 pb-3 text-right">
        <Link href="/flash-sale" className="text-sm font-semibold text-teal-700 hover:underline">সব দেখুন →</Link>
      </div>
    </section>
  )
}

/** কম্প্যাক্ট ডিল-স্ট্রিপ — একাধিক ডিলে দ্বিতীয়-পরেরগুলো (টাইটেল+মিনি-কাউন্টডাউন+হরাইজন্টাল রো) */
function CampaignStrip({ s, tokenRate }: { s: FlashDealSection; tokenRate: number }) {
  return (
    <div className="overflow-hidden rounded-xl border border-orange-200 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-2 bg-orange-50 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="relative flex h-2 w-2 flex-none">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-orange-400" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-orange-500" />
          </span>
          <b className="truncate text-sm font-bold text-neutral-800">⚡ {s.title}</b>
          {s.tokenOnly && <span className="flex-none rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-bold text-teal-700">🎟 টোকেন</span>}
          {s.freeDelivery && <span className="hidden flex-none rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 sm:inline">🚚 ফ্রি ডেলিভারি</span>}
        </div>
        {s.endsAt ? (
          <Countdown endsAt={s.endsAt} size="sm" />
        ) : (
          <Link href="/flash-sale" className="flex-none text-xs font-bold text-orange-600 hover:underline">দেখুন →</Link>
        )}
      </div>
      <div className="flex snap-x snap-mandatory gap-2.5 overflow-x-auto p-3">
        {s.products.slice(0, 8).map((p) => (
          <div key={p.id} className="w-36 flex-none snap-start sm:w-40">
            <ProductCard p={p} tokenRate={tokenRate} tokenForm={s.tokenOnly} />
          </div>
        ))}
      </div>
    </div>
  )
}

export function DealShowcase({
  sections,
  layout,
  limitPerDeal,
  tokenRate,
  title,
  subtitle,
  flashDeals,
  flashEnd,
  flashTitle,
}: {
  sections: FlashDealSection[]
  layout: DealShowcaseLayout
  limitPerDeal: number
  tokenRate: number
  title: string
  subtitle: string
  flashDeals: ProductCardVM[]
  flashEnd: string | null
  flashTitle: string
}) {
  const first = sections[0] ?? null

  // ফলব্যাক — অ্যাডমিন-ডিল নেই → আগের ছাড়-গ্রিড (ফ্ল্যাশ-টাইটেল + কাউন্টডাউন)
  if (!first) {
    if (flashDeals.length === 0) return null
    return (
      <section id="flash" className="scroll-mt-16 overflow-hidden rounded-xl border border-orange-200 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-orange-600 to-red-500 px-4 py-3">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-extrabold text-white">{flashTitle}</h2>
            {flashEnd && (
              <div className="rounded-xl bg-black/25 px-3 py-1.5 ring-1 ring-white/25">
                <Countdown endsAt={flashEnd} size="xl" />
              </div>
            )}
          </div>
          <Link href="/flash-sale" className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-orange-600 hover:bg-orange-50">সব দেখুন →</Link>
        </div>
        <div className="grid grid-cols-2 gap-2.5 bg-white p-3 sm:grid-cols-3 lg:grid-cols-6">
          {flashDeals.slice(0, 12).map((p) => (
            <ProductCard key={p.id} p={p} tokenRate={tokenRate} />
          ))}
        </div>
      </section>
    )
  }

  // ট্যাব-লেআউট — Daraz মেগা-ডিল ট্যাব (≥২ ডিলে অর্থবহ)
  if (layout === 'tabs') {
    if (sections.length >= 2) {
      return (
        <div id="flash" className="scroll-mt-16">
          <DealTabs sections={sections} tokenRate={tokenRate} />
        </div>
      )
    }
    return <div id="flash" className="scroll-mt-16"><CampaignCard s={first} tokenRate={tokenRate} limit={limitPerDeal} /></div>
  }

  // হেডার — লাইভ-পিল + মোট গোনা + নিকটতম-শেষ কাউন্টডাউন (featured/stacked দুটোতেই)
  const endsList = sections.map((s) => s.endsAt).filter((e): e is string => !!e)
  const nearestEnd = endsList.length ? endsList.sort()[0] : null
  const totalProducts = sections.reduce((n, s) => n + s.products.length, 0)
  const header = (
    <div className="relative overflow-hidden rounded-xl bg-gradient-to-r from-red-600 via-orange-600 to-amber-500 px-4 py-3.5 text-white shadow-sm">
      <div className="pointer-events-none absolute -right-6 -top-8 h-24 w-24 rounded-full bg-white/10" />
      <div className="pointer-events-none absolute -bottom-10 right-16 h-20 w-20 rounded-full bg-white/10" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {/* লাইভ পিল — 'সব ডিল এক জায়গায়' বোঝায় */}
          <span className="flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-extrabold uppercase ring-1 ring-white/30">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white/80" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-white" />
            </span>
            LIVE
          </span>
          <h2 className="text-base font-extrabold sm:text-lg">{title || '⚡ লাইভ ডিল — এখন চলছে'}</h2>
        </div>
        {nearestEnd && layout === 'stacked' && (
          <div className="rounded-xl bg-black/25 px-3 py-1.5 ring-1 ring-white/25">
            <Countdown endsAt={nearestEnd} size="md" />
          </div>
        )}
      </div>
      {subtitle && <p className="mt-0.5 text-xs text-orange-50/95">{subtitle}</p>}
      <p className="mt-1 text-[11px] font-semibold text-white/90">
        {sections.length} ডিল চলছে · {totalProducts} পণ্যে ছাড় — শেষ হওয়ার আগেই নিন
      </p>
    </div>
  )

  if (layout === 'stacked') {
    // /flash-sale-স্টাইল — সব ডিল পূর্ণ-কার্ডে স্ট্যাক
    return (
      <div id="flash" className="scroll-mt-16 space-y-3.5">
        {header}
        {sections.map((s) => (
          <CampaignCard key={s.id} s={s} tokenRate={tokenRate} limit={limitPerDeal} />
        ))}
      </div>
    )
  }

  // featured (ডিফল্ট) — নিকটতম-শেষ ডিল বড় কার্ডে + বাকিগুলো কম্প্যাক্ট স্ট্রিপ
  const [hero, ...rest] = sections
  return (
    <div id="flash" className="scroll-mt-16 space-y-3.5">
      {header}
      {hero && <CampaignCard s={hero} tokenRate={tokenRate} limit={limitPerDeal} />}
      {rest.map((s) => (
        <CampaignStrip key={s.id} s={s} tokenRate={tokenRate} />
      ))}
    </div>
  )
}
