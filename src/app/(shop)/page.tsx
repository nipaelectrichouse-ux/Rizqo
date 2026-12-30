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
import { getGrowth, fillTemplate } from '@/lib/growth'
import { BannerCarousel } from '@/components/shop/BannerCarousel'
import { ProductCard, ProductRow } from '@/components/shop/ProductCard'
import { Countdown } from '@/components/shop/Countdown'
import { bnNum } from '@/lib/format'

export const metadata = {
  title: 'রিজকো — রিযকের ভাণ্ডার, সবকিছু কম দামে | ইলেকট্রিক্যাল, হার্ডওয়্যার, গৃহস্থালি',
  description:
    'রিজকো ভান্ডারে সবকিছু পাইকারি দামে — ইলেকট্রিক্যাল, হার্ডওয়্যার ও গৃহস্থালি পণ্য। রিযকের ভাণ্ডার, সবকিছু কম দামে। ক্যাশ অন ডেলিভারি, ৭ দিনে রিটার্ন, প্রতিটি অর্ডারে সাশ্রয়ের হিসাব।',
}

export default async function HomePage() {
  const [data, growth] = await Promise.all([homeData(), getGrowth()])
  // কাউন্টডাউন-শেষ — অ্যাডমিন-সেট ফ্ল্যাশ-সেল সময় আগে (ERP হরমোজি-ট্যাব), নইলে অফারের endsAt
  const flashEnd = growth.flash.endsAt ?? data.offers.find((o) => o.endsAt)?.endsAt ?? null
  // টোকেন রেট — ১ টাকা = pointsPerTaka টোকেন (টোকেন-অনলি পণ্যের দাম টোকেনে দেখায়)
  const tokenRate = growth.points.pointsPerTaka
  // অ্যাডমিন-নির্মিত ডিল-ক্যাম্পেইন থাকলে হোমের ফ্ল্যাশ-সেকশনে প্রথমটাই দেখাই (flashDeals-এর বদলে)
  const firstDeal = data.dealSections[0] ?? null
  const sps = growth.socialProofStrip

  return (
    <div className="space-y-5">
      {/* ট্যাগলাইন — ব্র্যান্ডের দুটি প্রধান স্লোগান (মালিক-নির্ধারিত) */}
      <div className="rounded-xl bg-gradient-to-r from-teal-700 via-emerald-600 to-teal-700 px-4 py-3 text-center text-white shadow-sm">
        <p className="text-sm font-extrabold sm:text-base">রিযকের ভাণ্ডার, সবকিছু কম দামে</p>
        <p className="mt-0.5 text-xs text-teal-100 sm:text-sm">রিজকো ভান্ডারে সবকিছু পাইকারি দামে</p>
      </div>

      {/* ব্যানার + সাইড কার্ড (ডেস্কটপ) */}
      <div className="grid gap-3 lg:grid-cols-[1fr_280px]">
        <BannerCarousel banners={data.banners} />
        <div className="hidden flex-col gap-3 lg:flex">
          <div className="flex-1 rounded-xl border border-orange-200 bg-gradient-to-br from-orange-50 to-amber-50 p-4">
            <p className="text-sm font-extrabold text-orange-600">🔥 ফ্ল্যাশ ডিল চলছে</p>
            <p className="mt-1 text-xs text-neutral-500">সীমিত সময়ের সেরা ছাড়</p>
            <div className="mt-3"><Countdown endsAt={flashEnd} size="md" /></div>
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

      {/* অফার স্ট্রিপ */}
      {data.offers.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {data.offers.map((o) => (
            <div key={o.id} className="flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3.5 py-1.5 text-xs font-semibold text-amber-800">
              <span>🎉 {o.titleBn ?? o.title}</span>
              {o.value != null && <span className="rounded-full bg-amber-500 px-2 py-0.5 text-white">{o.type === 'PERCENT' ? `${bnNum(o.value)}%` : `৳${bnNum(o.value)}`}</span>}
              {o.endsAt && <Countdown endsAt={o.endsAt} size="sm" className="text-amber-700" />}
            </div>
          ))}
        </div>
      )}

      {/* সোশ্যাল প্রুফ — সব সংখ্যা লাইভ ডাটাবেজ থেকে; লেবেল ERP থেকে কাস্টমাইজেবল */}
      {sps.enabled && (
        <section className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1.5 rounded-xl border border-teal-100 bg-gradient-to-r from-teal-50/80 to-emerald-50/60 px-4 py-3 text-center">
          <span className="text-xs font-semibold text-neutral-700">{fillTemplate(sps.productsLabel, { count: bnNum(data.counts.products) })}</span>
          <span className="text-xs font-semibold text-neutral-700">{fillTemplate(sps.customersLabel, { count: bnNum(data.counts.customers) })}</span>
          <span className="text-xs font-semibold text-neutral-700">{fillTemplate(sps.ordersLabel, { count: bnNum(data.counts.orders) })}</span>
          <span className="text-xs font-semibold text-neutral-700">{sps.guaranteeLine}</span>
        </section>
      )}

      {/* ক্যাটাগরি টাইল */}
      {data.categories.length > 0 && (
        <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold">ক্যাটাগরি অনুযায়ী কিনুন</h2>
            <Link href="/products" className="text-xs font-semibold text-teal-700 hover:underline">সব দেখুন →</Link>
          </div>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
            {data.categories.map((c) => (
              <Link
                key={c.id}
                href={`/category/${c.slug}`}
                prefetch={true}
                className="group flex flex-col items-center gap-1.5 rounded-xl border border-neutral-100 p-3 text-center transition hover:border-teal-300 hover:shadow-sm"
              >
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-teal-500 to-emerald-400 text-xl font-extrabold text-white transition group-hover:scale-105">
                  {c.name.charAt(0)}
                </span>
                <span className="text-xs font-semibold leading-tight text-neutral-700">{c.name}</span>
                <span className="text-[10px] text-neutral-400">{bnNum(c.productCount)} পণ্য</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* ফ্ল্যাশ-ডিল — অ্যাডমিন-নির্মিত ক্যাম্পেইন থাকলে প্রথম সেকশন; নইলে আগের ছাড়-গ্রিড */}
      {firstDeal ? (
        <section className="overflow-hidden rounded-xl border border-orange-200 shadow-sm">
          <div className="bg-gradient-to-r from-orange-600 to-red-500 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-extrabold text-white">⚡ {firstDeal.title}</h2>
              <Countdown endsAt={firstDeal.endsAt ?? flashEnd} size="xl" />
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
              <ProductCard key={p.id} p={p} tokenRate={tokenRate} />
            ))}
          </div>
          <div className="bg-white px-3 pb-3 text-right">
            <Link href="/flash-sale" className="text-sm font-semibold text-teal-700 hover:underline">সব দেখুন →</Link>
          </div>
        </section>
      ) : data.flashDeals.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-orange-200 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-orange-600 to-red-500 px-4 py-3">
            <div className="flex items-center gap-3">
              <h2 className="text-lg font-extrabold text-white">{growth.headings.flashTitle}</h2>
              <Countdown endsAt={flashEnd} size="xl" />
            </div>
            <Link href="/flash-sale" className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-orange-600 hover:bg-orange-50">সব দেখুন →</Link>
          </div>
          <div className="grid grid-cols-2 gap-2.5 bg-white p-3 sm:grid-cols-3 lg:grid-cols-6">
            {data.flashDeals.slice(0, 6).map((p) => (
              <ProductCard key={p.id} p={p} tokenRate={tokenRate} />
            ))}
          </div>
        </section>
      )}

      {/* বেস্ট সেলার */}
      <ProductRow
        title={growth.headings.bestTitle}
        subtitle={growth.headings.bestSubtitle}
        items={data.bestSellers.slice(0, 12)}
        href="/products?sort=popular"
      />

      {/* নতুন এসেছে */}
      <ProductRow
        title={growth.headings.newTitle}
        subtitle={growth.headings.newSubtitle}
        items={data.newArrivals.slice(0, 12)}
        href="/products?sort=newest"
        accent="bg-sky-50/60"
      />

      {/* ট্রাস্ট ব্যাজ — Hormozi রিস্ক-রিভার্সাল স্ট্রিপ (ERP থেকে টগল+আইটেম) */}
      {growth.trustBadges.enabled && (
        <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {growth.trustBadges.items.map((t) => (
            <div key={t.title} className="rounded-xl border border-neutral-200 bg-white p-4 text-center shadow-sm">
              <p className="text-2xl">{t.icon}</p>
              <p className="mt-1 text-sm font-bold text-neutral-800">{t.title}</p>
              <p className="text-xs text-neutral-500">{t.desc}</p>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
