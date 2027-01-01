/**
 * রিজকো — হোম পেজ (Daraz-স্টাইল, কনফিগ-চালিত সেকশন-ইঞ্জিন)
 *
 * সেকশন-ক্রম/অন-অফ ERP 'হোম বিল্ডার' ট্যাব থেকে (getHomeSections — ক্যাশড):
 *  - বিল্ট-ইন সেকশন (হিরো/সার্ভিস/ব্যানার/ক্যাটাগরি/ডিল-শোকেস/বেস্ট/নতুন…) টগল+রি-অর্ডারযোগ্য
 *  - আনলিমিটেড কাস্টম সেকশন: পণ্য (৮ রকম সোর্স + ৪ ভ্যারিয়েন্ট) ও ব্যানার (১-৩০ স্লাইড)
 *  - ডিল-শোকেস = /flash-sale-স্টাইল লাইভ-ডিল সেন্টার (featured/stacked/tabs ভ্যারিয়েন্ট)
 *
 * Hormozi গ্রোথ মডিউল (ট্যাগলাইন/রেফারেল/ট্রাস্ট/শিরোনাম) — 'গ্রোথ' ট্যাব থেকে।
 *
 * ULTRA-FAST: সব ডাটা 'use cache' ফাংশন থেকে — পেজ প্রিরেন্ডার হয়ে এজ থেকে
 * তাত্ক্ষণিক সার্ভ হয়। অ্যাডমিন কিছু বদলালে revalidateTag সাথে সাথে ফ্রেশ করে;
 * এর-মধ্যে stale-while-revalidate — ক্লিকে কখনো অপেক্ষা নেই।
 */
import Link from 'next/link'
import { homeData, sectionProducts } from '@/lib/catalog'
import { getGrowth } from '@/lib/growth'
import { getHomeSections } from '@/lib/home-sections-server'
import { type HomeSection } from '@/lib/home-sections'
import { BannerCarousel } from '@/components/shop/BannerCarousel'
import { ProductCard, ProductRow } from '@/components/shop/ProductCard'
import { CouponStrip } from '@/components/shop/CouponStrip'
import { DealShowcase } from '@/components/shop/DealShowcase'
import { CustomProductSection } from '@/components/shop/CustomProductSection'
import { BannerSection } from '@/components/shop/BannerSection'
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
    title: `${g.site.name} — ${g.taglines.primary} | ইলেকট্রিক্যাল, হার্ডওয়্যার, গৃহস্থালি`,
    description: `${g.taglines.secondary} — ইলেকট্রিক্যাল, হার্ডওয়্যার ও গৃহস্থালি পণ্য। ক্যাশ অন ডেলিভারি, ডেলিভারিতে OTP যাচাই, প্রতিটি অর্ডারে সাশ্রয়ের হিসাব।`,
  }
}

// কাস্টম পণ্য-সেকশনের 'সব দেখুন' লিংক — সোর্স-মোড অনুযায়ী
function productsHrefFor(s: HomeSection & { type: 'products' }): string | undefined {
  switch (s.sourceMode) {
    case 'bestSellers': return '/products?sort=popular'
    case 'newArrivals': return '/products?sort=newest'
    case 'discount': return '/products?sort=discount'
    case 'deal': return '/flash-sale'
    case 'categories': return s.categorySlugs[0] ? `/category/${s.categorySlugs[0]}` : '/products'
    default: return undefined
  }
}

export default async function HomePage() {
  const [data, growth, sections] = await Promise.all([homeData(), getGrowth(), getHomeSections()])
  // কাউন্টডাউন-শেষ — অ্যাডমিন-সেট ফ্ল্যাশ-সেল সময় আগে (ERP হরমোজি-ট্যাব), নইলে অফারের endsAt
  const flashEnd = growth.flash.endsAt ?? data.offers.find((o) => o.endsAt)?.endsAt ?? null
  // টোকেন রেট — ১ টাকা = pointsPerTaka টোকেন (টোকেন-অনলি পণ্যের দাম টোকেনে দেখায়)
  const tokenRate = growth.points.pointsPerTaka

  // কাস্টম পণ্য-সেকশনগুলোর পণ্য — সবগুলো সমান্তরালে (ক্যাশড)
  const productsBySection = new Map<string, Awaited<ReturnType<typeof sectionProducts>>>()
  await Promise.all(
    sections
      .filter((s): s is HomeSection & { type: 'products' } => s.enabled && s.type === 'products')
      .map(async (s) => {
        productsBySection.set(s.id, await sectionProducts(s.sourceMode, s.productIds, s.dealId, s.categorySlugs, s.limit))
      }),
  )

  const renderSection = (s: HomeSection): React.ReactNode => {
    switch (s.type) {
      case 'hero':
        return (
          <div key={s.id} className="rounded-xl bg-gradient-to-r from-teal-700 via-emerald-600 to-teal-700 px-4 py-3 text-center text-white shadow-sm">
            <h1 className="text-sm font-extrabold sm:text-base">{growth.taglines.primary}</h1>
            <p className="mt-0.5 text-xs text-teal-100 sm:text-sm">{growth.taglines.secondary}</p>
            {(data.counts.customers > 0 || data.counts.orders > 0) && (
              <p className="mt-1.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] font-semibold text-teal-50/95">
                {data.counts.customers > 0 && <span>👥 {bnNum(data.counts.customers)}+ খুশি গ্রাহক</span>}
                {data.counts.orders > 0 && <span>📦 {bnNum(data.counts.orders)}+ অর্ডার ডেলিভারি</span>}
              </p>
            )}
          </div>
        )
      case 'service-strip':
        return (
          <div key={s.id} className="grid grid-cols-3 gap-1.5 rounded-xl border border-neutral-200 bg-white p-3 shadow-sm">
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
        )
      case 'quick-links':
        return (
          <div key={s.id} className="flex gap-2 overflow-x-auto pb-0.5">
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
        )
      case 'banner-hero':
        return (
          <div key={s.id} className="grid gap-3 lg:grid-cols-[1fr_280px]">
            <BannerCarousel banners={data.banners} />
            <div className="hidden flex-col gap-3 lg:flex">
              <div className="flex-1 rounded-xl border border-orange-200 bg-gradient-to-br from-orange-50 to-amber-50 p-4">
                <p className="text-sm font-extrabold text-orange-600">🔥 ফ্ল্যাশ ডিল চলছে</p>
                <p className="mt-1 text-xs text-neutral-500">সীমিত সময়ের সেরা ছাড়{flashEnd ? <> — শেষ: <EndsIn iso={flashEnd} /></> : ''}</p>
                <Link href="/flash-sale" className="mt-3 inline-block rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-600">
                  এখনই কিনুন →
                </Link>
              </div>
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
        )
      case 'free-delivery':
        return (growth.delivery.freeDeliveryMinTk > 0 || growth.delivery.freeDeliveryMinTokens > 0) ? (
          <div key={s.id} className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-green-200 bg-gradient-to-r from-green-50 to-emerald-50/70 px-4 py-2.5 text-xs font-bold text-green-800">
            <span>🚚 ফ্রি ডেলিভারি অফার</span>
            {growth.delivery.freeDeliveryMinTk > 0 && (
              <span className="rounded-full bg-white/90 px-2.5 py-1 ring-1 ring-green-200">{taka(growth.delivery.freeDeliveryMinTk)}+ টাকার অর্ডারে</span>
            )}
            {growth.delivery.freeDeliveryMinTokens > 0 && (
              <span className="rounded-full bg-white/90 px-2.5 py-1 ring-1 ring-green-200">🎟 {bnNum(growth.delivery.freeDeliveryMinTokens)}+ টোকেনের অর্ডারে</span>
            )}
          </div>
        ) : null
      case 'deal-showcase':
        // ফ্ল্যাশ-কিল-সুইচ (ERP গ্রোথ-ট্যাব) বন্ধ থাকলে ডিল-সেকশনও অফ
        if (!growth.flash.enabled) return null
        return (
          <DealShowcase
            key={s.id}
            sections={data.dealSections}
            layout={s.layout}
            limitPerDeal={s.limitPerDeal}
            tokenRate={tokenRate}
            title={s.title}
            subtitle={s.subtitle}
            flashDeals={data.flashDeals}
            flashEnd={flashEnd}
            flashTitle={growth.headings.flashTitle}
          />
        )
      case 'categories':
        return data.categories.length > 0 ? (
          <section key={s.id} id="categories" className="scroll-mt-16 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-bold">{s.title || 'শপ অনুযায়ী কিনুন'}</h2>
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
        ) : null
      case 'coupons':
        return (
          <div key={s.id} id="coupons" className="scroll-mt-16">
            <CouponStrip coupons={data.coupons} />
          </div>
        )
      case 'best-sellers':
        return (
          <ProductRow
            key={s.id}
            title={s.title || growth.headings.bestTitle}
            subtitle={s.subtitle || growth.headings.bestSubtitle}
            items={data.bestSellers.slice(0, 12)}
            href="/products?sort=popular"
            tokenRate={tokenRate}
          />
        )
      case 'new-arrivals':
        return (
          <ProductRow
            key={s.id}
            title={s.title || growth.headings.newTitle}
            subtitle={s.subtitle || growth.headings.newSubtitle}
            items={data.newArrivals.slice(0, 12)}
            href="/products?sort=newest"
            accent="bg-sky-50/60"
            tokenRate={tokenRate}
          />
        )
      case 'recently-viewed':
        return <RecentlyViewed key={s.id} tokenRate={tokenRate} />
      case 'token-club':
        return (
          <section key={s.id} id="token-club" className="scroll-mt-16 rounded-xl border border-teal-200 bg-gradient-to-r from-teal-50/90 to-emerald-50/70 px-4 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-teal-800">🎟 {growth.site.name} টোকেন ক্লাব — ১৳ = {bnNum(tokenRate)} টোকেন</h2>
              <Link href="/account" className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-700">ব্যালেন্স দেখুন →</Link>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="rounded-lg bg-white/80 p-3 ring-1 ring-teal-100">
                <p className="text-xs font-bold text-teal-700">🎁 বন্ধুর কোড দিয়ে জয়েন</p>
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
        )
      case 'trust-badges':
        return growth.trustBadges.enabled ? (
          <section key={s.id} className="grid grid-cols-2 gap-3 md:grid-cols-4">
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
        ) : null
      case 'testimonials':
        return data.testimonials.length > 0 ? (
          <section key={s.id} className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-bold">{s.title || 'ক্রেতারা যা বলছেন'}</h2>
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
        ) : null
      case 'products': {
        const items = productsBySection.get(s.id) ?? []
        return (
          <CustomProductSection
            key={s.id}
            title={s.title || '🛍️ বাছাই করা পণ্য'}
            subtitle={s.subtitle}
            items={items}
            layout={s.layout}
            limit={s.limit}
            href={productsHrefFor(s)}
          />
        )
      }
      case 'banners':
        return (
          <BannerSection key={s.id} title={s.title} subtitle={s.subtitle} layout={s.layout} intervalSec={s.intervalSec} banners={s.banners} />
        )
      default:
        return null
    }
  }

  return (
    <div className="space-y-5">
      {sections.filter((s) => s.enabled).map(renderSection)}
      {/* ফ্ল্যাশ-বাবল — Daraz-স্টাইল ভাসমান-পিল (মিনি কাউন্টডাউন; ট্যাপে ফ্ল্যাশ-সেল) */}
      <FlashBubble endsAt={flashEnd} />
    </div>
  )
}
