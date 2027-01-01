/**
 * রিজকো — /flash-sale — ফ্ল্যাশ সেল (Daraz-স্টাইল campaign পেজ)
 * হিরোতে বড় 'hero' কাউন্টডাউন; নিচে অ্যাডমিন-নির্মিত প্রতিটি ডিল-ক্যাম্পেইন
 * (FlashDealSection — টাইটেল/সাবটাইটেল/নোট/গিফট/মেসেজ + ফ্রি-ডেলিভারি/টোকেন-অনলি
 * ব্যাজ + ক্যাম্পেইনের নিজের xl কাউন্টডাউন + পণ্য-গ্রিড)।
 * ক্যাম্পেইন না থাকলে আগের মতো 'সবচেয়ে বেশি ছাড়' গ্রিড (data.deals) — ফলব্যাক।
 * কাউন্টডাউন-শেষ ERP 'হরমোজি গ্রোথ' ট্যাবের ফ্ল্যাশ-সেল সেটিং থেকে (getGrowth)।
 * ULTRA-FAST: 'use cache' ডাটা (tag home-data) — এজ থেকে তাত্ক্ষণিক সার্ভ।
 */
import Link from 'next/link'
import { flashSaleData } from '@/lib/catalog'
import { getGrowth } from '@/lib/growth'
import { ProductCard } from '@/components/shop/ProductCard'
import { Countdown } from '@/components/shop/Countdown'
import { bnNum } from '@/lib/format'

export const metadata = {
  title: '⚡ ফ্ল্যাশ সেল — সীমিত সময়ের সেরা ছাড় | রিজকো',
  description: 'রিজকো ফ্ল্যাশ সেল — সীমিত সময়ের সবচেয়ে বড় ছাড়। কাউন্টডাউন শেষ হওয়ার আগেই পাইকারি দামে কিনে ফেলুন।',
}

export default async function FlashSalePage() {
  const [data, growth] = await Promise.all([flashSaleData(), getGrowth()])
  // টোকেন রেট — ১ টাকা = pointsPerTaka টোকেন (ERP হরমোজি-ট্যাব; টোকেন-অনলি পণ্যের দাম টোকেনে দেখায়)
  const tokenRate = growth.points.pointsPerTaka
  // হিরো — প্রথম ক্যাম্পেইনের টাইটেল/সাবটাইটেল/সময়; না থাকলে growth ফ্ল্যাশ-সেটিং
  const primary = data.sections[0] ?? null
  const heroTitle = primary?.title ?? growth.flash.title
  const heroSubtitle = primary?.subtitle ?? growth.flash.subtitle
  // ক্যাম্পেইনের নিজের endsAt → ERP ফ্ল্যাশ-টাইম — নইলে হিরো-ঘড়ি চুপচাপ গায়েব হত
  const primaryEndsAt = primary?.endsAt ?? growth.flash.endsAt ?? null
  const heroCount = primary ? primary.products.length : data.deals.length

  // অ্যাডমিন ফ্ল্যাশ-ক্যাম্পেইন বন্ধ করলে খালি হিরো+পেজ নয় — স্পষ্ট empty-state
  if (!growth.flash.enabled) {
    return (
      <div className="rounded-xl border border-dashed border-neutral-300 p-12 text-center">
        <p className="text-4xl">⚡</p>
        <p className="mt-2 text-sm font-semibold text-neutral-600">এখন কোনো ফ্ল্যাশ-ডিল চালু নেই</p>
        <p className="mt-1 text-xs text-neutral-400">নতুন ক্যাম্পেইন চালু হলে এখানে দেখা যাবে — আর সব পণ্য সবসময় পাইকারি দামেই পাওয়া যায়</p>
        <Link href="/products" className="mt-4 inline-block rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-700">সব পণ্য দেখুন →</Link>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* ক্যাম্পেইন হিরো — সবচেয়ে বড় 'hero' কাউন্টডাউনসহ */}
      <section className="overflow-hidden rounded-2xl bg-gradient-to-r from-orange-600 via-red-500 to-orange-600 px-4 py-8 text-center text-white shadow-md">
        <h1 className="text-2xl font-extrabold sm:text-3xl">{heroTitle}</h1>
        <p className="mt-1 text-sm text-orange-100">{heroSubtitle}</p>
        {primaryEndsAt && (
          <div className="mt-6 flex justify-center">
            <Countdown endsAt={primaryEndsAt} size="hero" />
          </div>
        )}
        <p className="mt-4 text-xs text-orange-100">
          🔥 এখন {bnNum(heroCount)}টি পণ্যে বড় ছাড় — স্টক শেষ হলে দাম বাজার রেটে ফিরে যাবে
        </p>
      </section>

      {data.sections.length > 0 ? (
        /* অ্যাডমিন-নির্মিত ডিল-ক্যাম্পেইন — প্রতিটার নিজের অফার/ব্যাজ/ঘড়ি + পণ্য-গ্রিড */
        data.sections.map((s) => (
          <section key={s.id} className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
            <div className="border-b border-orange-100 bg-gradient-to-r from-orange-50/80 to-amber-50/60 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-neutral-800">⚡ {s.title}</h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  {s.freeDelivery && (
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-700">🚚 ফ্রি ডেলিভারি</span>
                  )}
                  {s.tokenOnly && (
                    <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-[11px] font-bold text-teal-700">🎟 টোকেনে কেনা শুধু</span>
                  )}
                </div>
              </div>
              {s.subtitle && <p className="mt-0.5 text-xs text-neutral-500">{s.subtitle}</p>}
              {s.note && <p className="mt-1 text-xs text-neutral-600">📝 {s.note}</p>}
              {s.gift && <p className="mt-0.5 text-xs font-semibold text-orange-600">🎁 {s.gift}</p>}
              {s.message && <p className="mt-0.5 text-xs text-neutral-700">📣 {s.message}</p>}
              {/* ক্যাম্পেইনের নিজের ঘড়ি — endsAt না থাকলে খালি-চিপ নয়, 'চলমান' ব্যাজ */}
              {s.endsAt ? (
                <div className="mt-2.5 inline-block rounded-xl bg-gradient-to-r from-orange-600 to-red-500 px-3 py-2">
                  <Countdown endsAt={s.endsAt} size="xl" />
                </div>
              ) : (
                <span className="mt-2.5 inline-block rounded-xl bg-teal-600 px-3 py-2 text-xs font-bold text-white">এখন চলছে — মেয়াদ-শেষ ঘোষণা নেই</span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2.5 p-3 sm:grid-cols-3 lg:grid-cols-6">
              {s.products.map((p) => (
                // টোকেন-ডিলের সেকশনে ক্লোন-ফর্ম (টোকেন-দাম, শুধু টোকেনে) — অরিজিনাল স্বাভাবিক লিস্টিংয়েই থাকে
                <ProductCard key={p.id} p={p} tokenRate={tokenRate} tokenForm={s.tokenOnly} />
              ))}
            </div>
          </section>
        ))
      ) : data.deals.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-300 p-10 text-center">
          <p className="text-4xl">⏰</p>
          <p className="mt-2 text-sm font-semibold text-neutral-600">এখন কোনো ফ্ল্যাশ-ডিল চালু নেই</p>
          <Link href="/products" className="mt-4 inline-block rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-700">সব পণ্য দেখুন →</Link>
        </div>
      ) : (
        /* ফলব্যাক — ক্যাম্পেইন নেই: 'সবচেয়ে বেশি ছাড়' গ্রিড */
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {data.deals.map((p) => (
            <ProductCard key={p.id} p={p} tokenRate={tokenRate} />
          ))}
        </div>
      )}

      <div className="pb-4 text-center">
        <Link href="/products?sort=discount" className="text-sm font-semibold text-teal-700 hover:underline">আরও ছাড় দেখুন →</Link>
      </div>
    </div>
  )
}
