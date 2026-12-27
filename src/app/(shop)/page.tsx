/**
 * রিজকো — হোম পেজ (Daraz-স্টাইল)
 * ব্যানার ক্যারোসেল → ক্যাটাগরি টাইল → ফ্ল্যাশ-ডিল (কাউন্টডাউনসহ) →
 * বেস্ট-সেলার → নতুন এসেছে → ট্রাস্ট ব্যাজ।
 */
import { Suspense } from 'react'
import Link from 'next/link'
import { connection } from 'next/server'
import { homeData } from '@/lib/catalog'
import { BannerCarousel } from '@/components/shop/BannerCarousel'
import { ProductCard, ProductRow } from '@/components/shop/ProductCard'
import { Countdown } from '@/components/shop/Countdown'
import { bnNum } from '@/lib/format'

export const metadata = {
  title: 'রিজকো — পাইকারি দামে ঘরে | ইলেকট্রিক্যাল, হার্ডওয়্যার, গৃহস্থালি',
  description:
    'বাংলাদেশের পাইকারি অনলাইন বাজার — ইলেকট্রিক্যাল, হার্ডওয়্যার ও গৃহস্থালি পণ্য পাইকারি দামে। ক্যাশ অন ডেলিভারি, ৭ দিনে রিটার্ন, প্রতিটি অর্ডারে সাশ্রয়ের হিসাব।',
}

export const instant = false // লাইভ ক্যাটালগ — ব্লকিং-ডাইনামিক

export default async function HomePage() {
  await connection()
  const data = await homeData()
  const flashEnd = data.offers.find((o) => o.endsAt)?.endsAt ?? null

  return (
    <div className="space-y-5">
      {/* ব্যানার + সাইড কার্ড (ডেস্কটপ) */}
      <div className="grid gap-3 lg:grid-cols-[1fr_280px]">
        <BannerCarousel banners={data.banners} />
        <div className="hidden flex-col gap-3 lg:flex">
          <div className="flex-1 rounded-xl border border-orange-200 bg-gradient-to-br from-orange-50 to-amber-50 p-4">
            <p className="text-sm font-extrabold text-orange-600">🔥 ফ্ল্যাশ ডিল চলছে</p>
            <p className="mt-1 text-xs text-neutral-500">সীমিত সময়ের সেরা ছাড়</p>
            <div className="mt-2"><Countdown endsAt={flashEnd} /></div>
            <Link href="/products?sort=discount" className="mt-3 inline-block rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-600">
              এখনই কিনুন →
            </Link>
          </div>
          <div className="flex-1 rounded-xl border border-teal-200 bg-teal-50/60 p-4">
            <p className="text-sm font-extrabold text-teal-700">🎁 রেফার করুন — দুজনেই ৳৫০</p>
            <p className="mt-1 text-xs text-neutral-500">বন্ধুকে আনলে ওয়ালেটে বোনাস, প্রথম ডেলিভারিতে আনলক</p>
            <Link href="/account" className="mt-3 inline-block rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-700">
              রেফারেল কোড →
            </Link>
          </div>
        </div>
      </div>

      {/* অফার স্ট্রিপ */}
      {data.offers.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {data.offers.map((o) => (
            <div key={o.id} className="flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3.5 py-1.5 text-xs font-semibold text-amber-800">
              <span>🎉 {o.titleBn ?? o.title}</span>
              {o.value != null && <span className="rounded-full bg-amber-500 px-2 py-0.5 text-white">{o.type === 'PERCENT' ? `${bnNum(o.value)}%` : `৳${bnNum(o.value)}`}</span>}
              {o.endsAt && <Countdown endsAt={o.endsAt} className="text-amber-700" />}
            </div>
          ))}
        </div>
      )}

      {/* সোশ্যাল প্রুফ — সব সংখ্যা লাইভ ডাটাবেজ থেকে (কোনো ভুয়া সংখ্যা নয়) */}
      <section className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1.5 rounded-xl border border-teal-100 bg-gradient-to-r from-teal-50/80 to-emerald-50/60 px-4 py-3 text-center">
        <span className="text-xs font-semibold text-neutral-700">✅ <b className="text-teal-700">{bnNum(data.counts.products)}</b>টি পণ্য স্টকে</span>
        <span className="text-xs font-semibold text-neutral-700">🛍️ <b className="text-teal-700">{bnNum(data.counts.customers)}</b> গ্রাহক বিশ্বাস করছেন</span>
        <span className="text-xs font-semibold text-neutral-700">📦 <b className="text-teal-700">{bnNum(data.counts.orders)}</b> অর্ডার সম্পন্ন/চলমান</span>
        <span className="text-xs font-semibold text-neutral-700">💯 প্রতিটি অর্ডারে সাশ্রয়ের গ্যারান্টি</span>
      </section>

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

      {/* ফ্ল্যাশ-ডিল */}
      {data.flashDeals.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-orange-200 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-orange-600 to-red-500 px-4 py-3">
            <div className="flex items-center gap-3">
              <h2 className="text-lg font-extrabold text-white">⚡ ফ্ল্যাশ ডিল</h2>
              <Countdown endsAt={flashEnd} className="text-orange-100" />
            </div>
            <Link href="/products?sort=discount" className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-orange-600 hover:bg-orange-50">সব দেখুন →</Link>
          </div>
          <div className="grid grid-cols-2 gap-2.5 bg-white p-3 sm:grid-cols-3 lg:grid-cols-6">
            {data.flashDeals.slice(0, 6).map((p) => (
              <ProductCard key={p.id} p={p} />
            ))}
          </div>
        </section>
      )}

      {/* বেস্ট সেলার */}
      <ProductRow
        title="🏆 বেস্ট সেলার"
        subtitle="যা সবচেয়ে বেশি বিক্রি হচ্ছে"
        items={data.bestSellers.slice(0, 12)}
        href="/products?sort=popular"
      />

      {/* নতুন এসেছে */}
      <ProductRow
        title="🆕 নতুন এসেছে"
        subtitle="সদ্য যোগ হওয়া পণ্য"
        items={data.newArrivals.slice(0, 12)}
        href="/products?sort=newest"
        accent="bg-sky-50/60"
      />

      {/* ট্রাস্ট ব্যাজ */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { icon: '📦', title: 'পাইকারি দাম', desc: 'গোডাউন থেকে সরাসরি' },
          { icon: '💵', title: 'ক্যাশ অন ডেলিভারি', desc: 'পণ্য হাতে পেয়ে টাকা' },
          { icon: '↩️', title: '৭ দিনে রিটার্ন', desc: 'সহজ রিটার্ন পলিসি' },
          { icon: '🔐', title: 'OTP ডেলিভারি', desc: 'নিরাপদ হ্যান্ডওভার' },
        ].map((t) => (
          <div key={t.title} className="rounded-xl border border-neutral-200 bg-white p-4 text-center shadow-sm">
            <p className="text-2xl">{t.icon}</p>
            <p className="mt-1 text-sm font-bold text-neutral-800">{t.title}</p>
            <p className="text-xs text-neutral-500">{t.desc}</p>
          </div>
        ))}
      </section>
    </div>
  )
}
