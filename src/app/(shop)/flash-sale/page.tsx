/**
 * রিজকো — /flash-sale — ফ্ল্যাশ সেল (Daraz-স্টাইল campaign পেজ)
 * বড় কাউন্টডাউন + সবচেয়ে বেশি ছাড়ের পণ্য-গ্রিড।
 * কাউন্টডাউন-শেষ ERP 'হরমোজি গ্রোথ' ট্যাবের ফ্ল্যাশ-সেল সেটিং থেকে (getGrowth);
 * সেট না থাকলে কাউন্টডাউন দেখাবে না (গ্রিড তখনও কাজ করে)।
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
  // কাউন্টডাউন-শেষ — অ্যাডমিন-সেট flash.endsAt; null হলে Countdown নিজেই নিভে যায়
  const endsAt = growth.flash.endsAt
  const title = growth.flash.title

  return (
    <div className="space-y-5">
      {/* ক্যাম্পেইন হিরো — বড়, চোখে-পড়ার মতো কাউন্টডাউনসহ */}
      <section className="overflow-hidden rounded-2xl bg-gradient-to-r from-orange-600 via-red-500 to-orange-600 px-4 py-8 text-center text-white shadow-md">
        <p className="text-2xl font-extrabold sm:text-3xl">{title}</p>
        <p className="mt-1 text-sm text-orange-100">{growth.flash.subtitle}</p>
        <div className="mt-5 flex justify-center">
          <div className="rounded-2xl bg-black/25 px-4 py-4 sm:px-6">
            <Countdown endsAt={endsAt} size="xl" />
          </div>
        </div>
        <p className="mt-4 text-xs text-orange-100">
          🔥 এখন {bnNum(data.deals.length)}টি পণ্যে বড় ছাড় — স্টক শেষ হলে দাম বাজার রেটে ফিরে যাবে
        </p>
      </section>

      {/* ছাড়ের গ্রিড */}
      {data.deals.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-300 p-10 text-center">
          <p className="text-4xl">⏰</p>
          <p className="mt-2 text-sm font-semibold text-neutral-600">এখন কোনো ফ্ল্যাশ-ডিল চালু নেই</p>
          <Link href="/products" className="mt-4 inline-block rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-700">সব পণ্য দেখুন →</Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {data.deals.map((p) => (
            <ProductCard key={p.id} p={p} />
          ))}
        </div>
      )}

      <div className="pb-4 text-center">
        <Link href="/products?sort=discount" className="text-sm font-semibold text-teal-700 hover:underline">আরও ছাড় দেখুন →</Link>
      </div>
    </div>
  )
}
