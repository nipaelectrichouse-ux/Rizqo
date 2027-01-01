'use client'

/**
 * রিজকো — ডিল-ট্যাবস (Daraz "THE #1 SALE"-স্টাইল মাল্টি-ক্যাম্পেইন ট্যাব)
 *
 * একাধিক অ্যাডমিন-নির্মিত ফ্ল্যাশ-ডিল চালু থাকলে ট্যাবে বসিয়ে দেখায় — প্রতিটা
 * ট্যাবে নিজের কাউন্টডাউন + ব্যাজ + পণ্য-গ্রিড। টোকেন-ডিলের সেকশনে ক্লোন-ফর্ম
 * কার্ড (টোকেন-দাম)। একটাই ডিল থাকলে হোম নিজের ইনলাইন রেন্ডারই ব্যবহার করে।
 */
import { useState } from 'react'
import Link from 'next/link'
import { ProductCard } from '@/components/shop/ProductCard'
import { Countdown } from '@/components/shop/Countdown'
import type { FlashDealSection } from '@/lib/catalog'

export function DealTabs({ sections, tokenRate }: { sections: FlashDealSection[]; tokenRate: number }) {
  const [active, setActive] = useState(0)
  if (sections.length < 2) return null
  const s = sections[Math.min(active, sections.length - 1)]

  return (
    <section className="overflow-hidden rounded-xl border border-orange-200 shadow-sm">
      {/* ট্যাব-বার — চালু ক্যাম্পেইনগুলো এক নজরে; ট্যাপে সাথে সাথে সেকশন বদলায় */}
      <div className="flex gap-1.5 overflow-x-auto bg-gradient-to-r from-orange-600 to-red-500 px-3 pt-2.5">
        {sections.map((sec, i) => (
          <button
            key={sec.id}
            onClick={() => setActive(i)}
            className={`min-h-[44px] flex-none truncate rounded-t-xl px-3.5 py-2 text-xs font-bold transition ${i === active ? 'bg-white text-orange-600 shadow-sm' : 'bg-black/20 text-white/90 hover:bg-black/30'}`}
          >
            {i === active ? '⚡ ' : ''}{sec.title}
          </button>
        ))}
      </div>
      {/* সক্রিয় ক্যাম্পেইন — বড় লাইভ কাউন্টডাউন (মালিকের চাওয়া ফিচার) + ব্যাজ */}
      <div className="bg-gradient-to-r from-orange-600 to-red-500 px-4 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
            <span className="relative flex h-2.5 w-2.5 flex-none">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white/70" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white" />
            </span>
            {s.title}
          </h2>
          {s.endsAt && (
            <div className="rounded-xl bg-black/25 px-3 py-1.5 ring-1 ring-white/25">
              <Countdown endsAt={s.endsAt} size="xl" />
            </div>
          )}
        </div>
        {s.subtitle && <p className="mt-0.5 text-xs text-orange-100">{s.subtitle}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {s.freeDelivery && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-700">🚚 ফ্রি ডেলিভারি</span>}
          {s.tokenOnly && <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-[11px] font-bold text-teal-700">🎟 টোকেনে কেনা শুধু</span>}
          {s.note && <span className="text-xs text-orange-100">📝 {s.note}</span>}
          {s.gift && <span className="text-xs font-semibold text-white">🎁 {s.gift}</span>}
          {s.message && <span className="text-xs text-orange-100">📣 {s.message}</span>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5 bg-white p-3 sm:grid-cols-3 lg:grid-cols-6">
        {s.products.slice(0, 6).map((p) => (
          // টোকেন-ডিলের সেকশন = ক্লোন-ফর্ম (টোকেন-দাম, শুধু টোকেনে কেনা যায়)
          <ProductCard key={p.id} p={p} tokenRate={tokenRate} tokenForm={s.tokenOnly} />
        ))}
      </div>
      <div className="bg-white px-3 pb-3 text-right">
        <Link href="/flash-sale" className="text-sm font-semibold text-teal-700 hover:underline">সব দেখুন →</Link>
      </div>
    </section>
  )
}
