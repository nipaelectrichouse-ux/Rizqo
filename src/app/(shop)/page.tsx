/**
 * রিজকো — হোম পেজ (Daraz-স্টাইল)
 * ব্যানার ক্যারোসেল → ক্যাটাগরি টাইল → ফ্ল্যাশ-ডিল (কাউন্টডাউনসহ) →
 * বেস্ট-সেলার → নতুন এসেছে → ট্রাস্ট ব্যাজ।
 * Hormozi গ্রোথ মডিউল (সোশ্যাল প্রুফ/রেফারেল/ট্রাস্ট ব্যাজ/শিরোনাম) —
 * ERP 'হরমোজি গ্রোথ' ট্যাব থেকে টগল+কাস্টমাইজ (getGrowth — ক্যাশড)।
 *
 * ULTRA-FAST: সব ডাটা 'use cache' ফাংশন থেকে — পেজ প্রিরেন্ডার হয়ে এজ থেকে
 * তাত্ক্ষণিক সার্ভ হয় (কনেকশন/ব্লকিং নেই)। অ্যাডমিন কিছু বদলালে revalidateTag
 * সাথে সাথে ফ্রেশ করে; এর-মধ্যে stale-while-revalidate — ক্লিকে কখনো অপেক্ষা নেই।
 */
import Link from 'next/link'
import { homeData } from '@/lib/catalog'
import { getGrowth } from '@/lib/growth'
import { BannerCarousel } from '@/components/shop/BannerCarousel'
import { ProductCard, ProductRow } from '@/components/shop/ProductCard'
import { Countdown } from '@/components/shop/Countdown'
import { CouponStrip } from '@/components/shop/CouponStrip'
import { DealTabs } from '@/components/shop/DealTabs'
import { FlashBubble } from '@/components/shop/FlashBubble'
import { RecentlyViewed } from '@/components/shop/RecentlyViewed'
import { StarRating } from '@/components/shop/StarRating'
import { bnNum, taka } from '@/lib/format'
import { EndsIn } from '@/components/shop/BnTime'

// ক্যাটাগরি টাইলে আইকন — ইমোজি থাকলে চোখে পড়ে (Daraz-স্টাইল স্ক্যানেবিল গ্রিড);
// মিল না পেলে নামের প্রথম অক্ষর (আগের আচরণ)
const CATEGORY_EMOJI: [RegExp, string][] = [
  [/electric|light|bulb|বৈদ্যুতিক|লাইট|বাল্ব|ফ্যান|fan/i, '💡'],
  [/hardware|tool|হার্ডওয়্যার|টুল|যন্ত্র/i, '🔧'],
  [/home|kitchen|হোম|কিচেন|গৃহ|সামগ্রী/i, '🏠'],
  [/grocery|food|মুদি|খাদ্য| Grocery/i, '🛒'],
  [/mobile|phone|ফোন|মোবাইল/i, '📱'],
  [/fashion|cloth|পোশাক|জামা|dress/i, '👕'],
  [/beauty|cosmetic|সৌন্দর্য|প্রসাধন/i, '💄'],
  [/toy|kids|খেলনা|শিশু/i, '🧸'],
]
function categoryEmoji(name: string, slug: string): string {
  const s = `${name} ${slug}`
  for (const [re, e] of CATEGORY_EMOJI) if (re.test(s)) return e
  return name.charAt(0)
}

// SEO স্লোগান ERP থেকে (অ্যাডমিন বদলালে এখানেও বদলায়) — রিটার্ন-দাবি বাদ (মালিকের অনুরোধে)
export async function generateMetadata() {
  const g = await getGrowth()
  return {
    title: `রিজকো — ${g.taglines.primary} | ইলেকট্রিক্যাল, হার্ডওয়্যার, গৃহস্থালি`,
    description: `${g.taglines.secondary} — ইলেকট্রিক্যাল, হার্ডওয়্যার ও গৃহস্থালি পণ্য। ক্যাশ অন ডেলিভারি, ডেলিভারিতে OTP যাচাই, প্রতিটি অর্ডারে সাশ্রয়ের হিসাব।`,
  }
}

export default async function HomePage() {
  const [data, growth] = await Promise.all([homeData(), getGrowth()])
  // কাউন্টডাউন-শেষ — অ্যাডমিন-সেট ফ্ল্যাশ-সেল সময় আগে (ERP হরমোজি-ট্যাব), নইলে অফারের endsAt
  const flashEnd = growth.flash.endsAt ?? data.offers.find((o) => o.endsAt)?.endsAt ?? null
  // টোকেন রেট — ১ টাকা = pointsPerTaka টোকেন (টোকেন-অনলি পণ্যের দাম টোকেনে দেখায়)
  const tokenRate = growth.points.pointsPerTaka
  // অ্যাডমিন-নির্মিত ডিল-ক্যাম্পেইন থাকলে হোমের ফ্ল্যাশ-সেকশনে প্রথমটাই দেখাই (flashDeals-এর বদলে)
  const firstDeal = data.dealSections[0] ?? null

  return (
    <div className="space-y-5">
      {/* ট্যাগলাইন + সোশ্যাল-প্রুফ — সত্যিকার গ্রাহক/অর্ডার সংখ্যা (storeCounts ক্যাশড) */}
      <div className="rounded-xl bg-gradient-to-r from-teal-700 via-emerald-600 to-teal-700 px-4 py-3 text-center text-white shadow-sm">
        <h1 className="text-sm font-extrabold sm:text-base">{growth.taglines.primary}</h1>
        <p className="mt-0.5 text-xs text-teal-100 sm:text-sm">{growth.taglines.secondary}</p>
        {(data.counts.customers > 0 || data.counts.orders > 0) && (
          <p className="mt-1.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] font-semibold text-teal-50/95">
            {data.counts.customers > 0 && <span>👥 {bnNum(data.counts.customers)}+ খুশি গ্রাহক</span>}
            {data.counts.orders > 0 && <span>📦 {bnNum(data.counts.orders)}+ অর্ডার ডেলিভারি</span>}
          </p>
        )}
      </div>

      {/* সার্ভিস-স্ট্রিপ — Daraz-স্টাইল ৩-আইকন বিশ্বাস-বার (হিরোর ঠিক নিচে; কনভার্সন-বিশ্বাস) */}
      <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-neutral-200 bg-white p-3 shadow-sm">
        <div className="flex items-center justify-center gap-1.5 text-center">
          <span className="text-lg" aria-hidden>🔒</span>
          <span className="text-[11px] font-bold leading-tight text-neutral-700 sm:text-xs">নিরাপদ পেমেন্ট<span className="block font-medium text-neutral-400">ক্যাশ অন ডেলিভারি</span></span>
        </div>
        <div className="flex items-center justify-center gap-1.5 text-center">
          <span className="text-lg" aria-hidden>⚡</span>
          <span className="text-[11px] font-bold leading-tight text-neutral-700 sm:text-xs">দ্রুত ডেলিভারি<span className="block font-medium text-neutral-400">সারাদেশে</span></span>
        </div>
        <div className="flex items-center justify-center gap-1.5 text-center">
          <span className="text-lg" aria-hidden>💰</span>
          <span className="text-[11px] font-bold leading-tight text-neutral-700 sm:text-xs">পাইকারি দামে<span className="block font-medium text-neutral-400">সবকিছু</span></span>
        </div>
      </div>

      {/* কুইক-চিপ — Daraz 'For You/Mega Deals'-স্টাইল সেকশন-জাম্পার (স্ক্রল-কম, খোঁজ দ্রুত) */}
      <div className="flex gap-2 overflow-x-auto pb-0.5">
        {[
          { href: '#flash', label: '🔥 ফ্ল্যাশ ডিল' },
          { href: '#coupons', label: '🎟️ কুপন' },
          { href: '#categories', label: '🛍️ শপ' },
          { href: '#token-club', label: '🎟 টোকেন ক্লাব' },
        ].map((c) => (
          <Link key={c.href} href={c.href} className="min-h-[44px] flex-none rounded-full border border-neutral-200 bg-white px-3.5 py-2.5 text-xs font-bold text-neutral-700 shadow-sm transition hover:border-teal-300 hover:text-teal-700">
            {c.label}
          </Link>
        ))}
      </div>

      {/* ব্যানার + সাইড কার্ড (ডেস্কটপ) */}
      <div className="grid gap-3 lg:grid-cols-[1fr_280px]">
        <BannerCarousel banners={data.banners} />
        <div className="hidden flex-col gap-3 lg:flex">
          <div className="flex-1 rounded-xl border border-orange-200 bg-gradient-to-br from-orange-50 to-amber-50 p-4">
            <p className="text-sm font-extrabold text-orange-600">🔥 ফ্ল্যাশ ডিল চলছে</p>
            <p className="mt-1 text-xs text-neutral-500">সীমিত সময়ের সেরা ছাড়{flashEnd ? <> — শেষ: <EndsIn iso={flashEnd} /></> : ''}</p>
            <Link href="/flash-sale" className="mt-3 inline-block rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-600">
              এখনই কিনুন →
            </Link>
          </div>
          {/* রেফারেল কার্ড — Hormozi ওয়ার্ড-অব-মাউথ লুপ (ERP থেকে টগল+টেক্সট) */}
          {growth.referral.enabled && (
            <div className="flex-1 rounded-xl border border-teal-200 bg-teal-50/60 p-4">
              <p className="text-sm font-extrabold text-teal-700">{growth.referral.homeTitle}</p>
              <p className="mt-1 text-xs text-neutral-500">{growth.referral.homeDesc}</p>
              <Link href="/account" className="mt-3 inline-block rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-700">
                রেফারেল কোড →
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* ফ্রি-ডেলিভারি স্ট্রিপ — থ্রেশহোল্ড ERP থেকে (X ৳ টাকা বা X টোকেন — যেকোনো একটা হলেই ফ্রি);
          'সেভিংস উইক' অফার-পিল স্ট্রিপ বাদ (ব্যবহারকারীর অনুরোধ) — এই স্ট্রিপ সবসময় মূল্যবোধ দেখায় */}
      {(growth.delivery.freeDeliveryMinTk > 0 || growth.delivery.freeDeliveryMinTokens > 0) && (
        <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-green-200 bg-gradient-to-r from-green-50 to-emerald-50/70 px-4 py-2.5 text-xs font-bold text-green-800">
          <span>🚚 ফ্রি ডেলিভারি অফার</span>
          {growth.delivery.freeDeliveryMinTk > 0 && (
            <span className="rounded-full bg-white/90 px-2.5 py-1 ring-1 ring-green-200">{taka(growth.delivery.freeDeliveryMinTk)}+ টাকার অর্ডারে</span>
          )}
          {growth.delivery.freeDeliveryMinTokens > 0 && (
            <span className="rounded-full bg-white/90 px-2.5 py-1 ring-1 ring-green-200">🎟 {bnNum(growth.delivery.freeDeliveryMinTokens)}+ টোকেনের অর্ডারে</span>
          )}
        </div>
      )}

      {/* ক্যাটাগরি টাইল */}
      {data.categories.length > 0 && (
        <section id="categories" className="scroll-mt-16 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold">শপ অনুযায়ী কিনুন</h2>
            <Link href="/products" className="text-xs font-semibold text-teal-700 hover:underline">সব দেখুন →</Link>
          </div>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
            {data.categories.map((c) => (
              <Link
                key={c.id}
                href={`/category/${c.slug}`}
                className="group flex flex-col items-center gap-1.5 rounded-xl border border-neutral-100 p-3 text-center transition hover:border-teal-300 hover:shadow-sm"
              >
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-teal-500 to-emerald-400 text-2xl transition group-hover:scale-105">
                  {categoryEmoji(c.name, c.slug)}
                </span>
                <span className="line-clamp-2 text-[13px] font-semibold leading-tight text-neutral-700">{c.name}</span>
                <span className="text-[11px] text-neutral-400">{bnNum(c.productCount)} পণ্য</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* 🎟️ কুপন-স্ট্রিপ — Daraz-স্টাইল 'কুপন সংগ্রহ করুন' (ট্যাপে কোড-কপি → চেকআউটে ছাড়) */}
      <div id="coupons" className="scroll-mt-16">
        <CouponStrip coupons={data.coupons} />
      </div>

      {/* ফ্ল্যাশ-ডিল — অ্যাডমিন-নির্মিত ক্যাম্পেইন থাকলে প্রথম সেকশন (বড় লাইভ কাউন্টডাউনসহ —
          মালিকের অনুরোধে ফিরে এসেছে); একাধিক ক্যাম্পেইন থাকলে Daraz-স্টাইল ট্যাব-ভিউ;
          নইলে আগের ছাড়-গ্রিড (ERP-এর flash.enabled সুইচ এখন সত্যিই কাজ করে — আগে ডেড-টগল ছিল) */}
      {growth.flash.enabled && (firstDeal ? (
        data.dealSections.length >= 2 ? (
          <div id="flash" className="scroll-mt-16">
            <DealTabs sections={data.dealSections} tokenRate={tokenRate} />
          </div>
        ) : (
        <section id="flash" className="scroll-mt-16 overflow-hidden rounded-xl border border-orange-200 shadow-sm">
          <div className="bg-gradient-to-r from-orange-600 to-red-500 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
                {/* লাইভ-ব্লিঙ্কিং ডট — চোখে পড়ার মতো আর্জেন্সি (Daraz-স্টাইল) */}
                <span className="relative flex h-2.5 w-2.5 flex-none"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white/70" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white" /></span>
                ⚡ {firstDeal.title}
              </h2>
              {/* বড় লাইভ কাউন্টডাউন — হোমে স্পষ্ট দেখা যায়; endsAt না থাকলে খালি-চিপ নয় */}
              {firstDeal.endsAt && (
                <div className="rounded-xl bg-black/25 px-3 py-1.5 ring-1 ring-white/25">
                  <Countdown endsAt={firstDeal.endsAt} size="xl" />
                </div>
              )}
            </div>
            {firstDeal.subtitle && <p className="mt-0.5 text-xs text-orange-100">{firstDeal.subtitle}</p>}
            <div className="mt-1 flex flex-wrap items-center gap-2">
              {firstDeal.freeDelivery && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-700">🚚 ফ্রি ডেলিভারি</span>
              )}
              {firstDeal.tokenOnly && (
                <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-[11px] font-bold text-teal-700">🎟 টোকেনে কেনা শুধু</span>
              )}
              {firstDeal.note && <span className="text-xs text-orange-100">📝 {firstDeal.note}</span>}
              {firstDeal.gift && <span className="text-xs font-semibold text-white">🎁 {firstDeal.gift}</span>}
              {firstDeal.message && <span className="text-xs text-orange-100">📣 {firstDeal.message}</span>}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5 bg-white p-3 sm:grid-cols-3 lg:grid-cols-6">
            {firstDeal.products.slice(0, 6).map((p) => (
              // টোকেন-ডিলের সেকশন = ক্লোন-ফর্ম (টোকেন-দাম, শুধু টোকেনে কেনা যায়)
              <ProductCard key={p.id} p={p} tokenRate={tokenRate} tokenForm={firstDeal.tokenOnly} />
            ))}
          </div>
          <div className="bg-white px-3 pb-3 text-right">
            <Link href="/flash-sale" className="text-sm font-semibold text-teal-700 hover:underline">সব দেখুন →</Link>
          </div>
        </section>
        )
      ) : data.flashDeals.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-orange-200 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-orange-600 to-red-500 px-4 py-3">
            <div className="flex items-center gap-3">
              <h2 className="text-lg font-extrabold text-white">{growth.headings.flashTitle}</h2>
              {flashEnd && (
                <div className="rounded-xl bg-black/25 px-3 py-1.5 ring-1 ring-white/25">
                  <Countdown endsAt={flashEnd} size="xl" />
                </div>
              )}
            </div>
            <Link href="/flash-sale" className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-orange-600 hover:bg-orange-50">সব দেখুন →</Link>
          </div>
          <div className="grid grid-cols-2 gap-2.5 bg-white p-3 sm:grid-cols-3 lg:grid-cols-6">
            {data.flashDeals.slice(0, 6).map((p) => (
              <ProductCard key={p.id} p={p} tokenRate={tokenRate} />
            ))}
          </div>
        </section>
      ))}

      {/* বেস্ট সেলার */}
      <ProductRow
        title={growth.headings.bestTitle}
        subtitle={growth.headings.bestSubtitle}
        items={data.bestSellers.slice(0, 12)}
        href="/products?sort=popular"
        tokenRate={tokenRate}
      />

      {/* নতুন এসেছে */}
      <ProductRow
        title={growth.headings.newTitle}
        subtitle={growth.headings.newSubtitle}
        items={data.newArrivals.slice(0, 12)}
        href="/products?sort=newest"
        accent="bg-sky-50/60"
        tokenRate={tokenRate}
      />

      {/* সম্প্রতি দেখা — রিকগনিশন-ট্রিগার (লোকাল; খালি থাকলে কিছুই দেখায় না) */}
      <RecentlyViewed tokenRate={tokenRate} />

      {/* 🎟 টোকেন ক্লাব — বাণিজ্য-সেকশনের পরে (মোবাইল-ফোল্ডে আগে বাণিজ্য, পরে লয়ালটি-শিক্ষা) */}
      <section id="token-club" className="scroll-mt-16 rounded-xl border border-teal-200 bg-gradient-to-r from-teal-50/90 to-emerald-50/70 px-4 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-teal-800">🎟 রিজকো টোকেন ক্লাব — ১৳ = {bnNum(tokenRate)} টোকেন</h2>
          <Link href="/account" className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-700">ব্যালেন্স দেখুন →</Link>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="rounded-lg bg-white/80 p-3 ring-1 ring-teal-100">
            <p className="text-xs font-bold text-teal-700">🎁 বন্ধুর কোড দিয়ে জয়েন</p>
            {/* মার্কেটিং-লেভেল কপি — টোকেনের টাকা-মূল্য স্পষ্ট ('৫০০ টোকেন = ৫০০ টাকা') */}
            <p className="mt-0.5 text-xs text-neutral-600">সাথে সাথেই 🎁 {bnNum(growth.signup.welcomeGiftPoints)} টোকেন = {bnNum(Math.round(growth.signup.welcomeGiftPoints / tokenRate))} টাকা বোনাস — রেফারারও {bnNum(growth.signup.referrerBonusPoints)} টোকেন ({bnNum(Math.round(growth.signup.referrerBonusPoints / tokenRate))} টাকা) পান</p>
          </div>
          <div className="rounded-lg bg-white/80 p-3 ring-1 ring-teal-100">
            <p className="text-xs font-bold text-teal-700">📦 প্রতি অর্ডারে টোকেন</p>
            <p className="mt-0.5 text-xs text-neutral-600">+{bnNum(growth.points.perOrderPoints)} টোকেন সাথে সাথে, প্রতি ১০০৳-এ আরও {bnNum(growth.points.per100TkPoints)} টোকেন</p>
          </div>
          <div className="rounded-lg bg-white/80 p-3 ring-1 ring-teal-100">
            <p className="text-xs font-bold text-teal-700">🛍️ টোকেনে কেনাকাটা</p>
            <p className="mt-0.5 text-xs text-neutral-600">টোকেন-ডিলের পণ্য টোকেন দিয়েই কিনুন — টাকা লাগবে না ({bnNum(growth.points.minRedeemPoints)}+ টোকেন বদলানো যায়)</p>
          </div>
        </div>
      </section>

      {/* ট্রাস্ট ব্যাজ — Hormozi রিস্ক-রিভার্সাল স্ট্রিপ (ERP থেকে টগল+আইটেম) */}
      {growth.trustBadges.enabled && (
        <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {growth.trustBadges.items.map((t, i) => (
            <div key={`${t.title}-${i}`} className={`rounded-xl border p-4 text-center shadow-sm transition hover:shadow-md ${[
              'border-teal-200 bg-teal-50/80',
              'border-amber-200 bg-amber-50/80',
              'border-sky-200 bg-sky-50/80',
              'border-rose-200 bg-rose-50/80',
            ][i % 4]}`}>
              <p className="text-2xl">{t.icon}</p>
              <p className="mt-1 text-sm font-bold text-neutral-800">{t.title}</p>
              <p className="text-xs text-neutral-500">{t.desc}</p>
            </div>
          ))}
        </section>
      )}

      {/* টেস্টিমোনিয়াল — সত্যিকার ক্রেতা-রিভিউ (সোশ্যাল-প্রুফ; বানানো নয়) */}
      {data.testimonials.length > 0 && (
        <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold">ক্রেতারা যা বলছেন</h2>
            <span className="rounded-full bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-teal-700">✔ যাচাইকৃত রিভিউ</span>
          </div>
          <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1">
            {data.testimonials.slice(0, 8).map((t) => (
              <div key={t.id} className="w-64 flex-none snap-start rounded-xl border border-neutral-100 bg-neutral-50/60 p-3.5 sm:w-72">
                <StarRating rating={t.rating} size={13} showValue />
                <p className="mt-1.5 line-clamp-4 text-sm leading-relaxed text-neutral-600">“{t.comment}”</p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <p className="text-[11px] font-bold text-neutral-700">{t.authorName}</p>
                  {t.isVerifiedPurchase && <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700">✔ ক্রেতা</span>}
                </div>
                {t.productSlug && (
                  <Link href={`/product/${t.productSlug}`} className="mt-1 line-clamp-1 text-[11px] text-teal-700 hover:underline">{t.productTitle}</Link>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ফ্ল্যাশ-বাবল — Daraz 'WINTER BEST DEALS' স্টাইল ভাসমান-পিল (মিনি কাউন্টডাউন; ট্যাপে ফ্ল্যাশ-সেল) */}
      <FlashBubble endsAt={flashEnd} />
    </div>
  )
}
