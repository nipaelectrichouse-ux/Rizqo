'use client'

/**
 * রিজকো — ক্যাটাগরি মেগা-নেভ (হেডারের নিচে)
 * ডেস্কটপে হোভার ড্রপডাউন, মোবাইলে অনুভূমিক স্ক্রল।
 */
import Link from 'next/link'
import { useState } from 'react'
import type { CategoryNode } from '@/lib/catalog'

export function CategoryMegaNav({ categories }: { categories: CategoryNode[] }) {
  const [openSlug, setOpenSlug] = useState<string | null>(null)

  return (
    <nav className="w-full border-b border-neutral-200 bg-white" aria-label="শপ মেনু">
      {/* ডেস্কটপ */}
      <div className="mx-auto hidden max-w-7xl gap-1 px-4 md:flex">
        <Link
          href="/products"
          className="flex items-center gap-2 rounded-t-lg bg-teal-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-teal-800"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 6h18M3 12h18M3 18h12" /></svg>
          সব ক্যাটাগরি
        </Link>
        {categories.map((c) => (
          <div
            key={c.id}
            className="relative"
            onMouseEnter={() => setOpenSlug(c.slug)}
            onMouseLeave={() => setOpenSlug(null)}
          >
            <Link
              href={`/category/${c.slug}`}
              className={`flex items-center gap-1 px-4 py-2.5 text-sm font-medium transition hover:text-teal-700 ${openSlug === c.slug ? 'text-teal-700' : 'text-neutral-700'}`}
            >
              {c.name}
              {c.children.length > 0 && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="m6 9 6 6 6-6" /></svg>}
            </Link>
            {openSlug === c.slug && c.children.length > 0 && (
              <div className="absolute left-0 top-full z-40 w-56 overflow-hidden rounded-b-xl border border-neutral-200 bg-white shadow-xl">
                {c.children.map((ch) => (
                  <Link key={ch.id} href={`/category/${ch.slug}`} className="block px-4 py-2.5 text-sm text-neutral-700 hover:bg-teal-50 hover:text-teal-700">
                    {ch.name} <span className="text-xs text-neutral-400">({ch.productCount.toLocaleString('bn-BD')})</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        ))}
        <div className="ml-auto flex items-center">
          <Link href="/products?sort=newest" className="px-4 py-2.5 text-sm font-medium text-rose-600 hover:text-rose-700">নতুন এসেছে</Link>
          <Link href="/flash-sale" className="px-4 py-2.5 text-sm font-medium text-orange-600 hover:text-orange-700">ফ্ল্যাশ ডিল</Link>
        </div>
      </div>

      {/* মোবাইল — অনুভূমিক চিপ (min-h ৪৪px টাচ-টার্গেট — আগে py-2.5 ≈ ৩৯px ছিল) */}
      <div className="flex gap-2 overflow-x-auto px-3 py-2 md:hidden">
        <Link href="/products" className="flex-none rounded-full bg-teal-600 px-4 py-3 text-[13px] font-semibold text-white">সব</Link>
        {categories.map((c) => (
          <Link key={c.id} href={`/category/${c.slug}`} className="flex-none rounded-full border border-neutral-200 bg-white px-4 py-3 text-[13px] font-semibold text-neutral-600">
            {c.name}
          </Link>
        ))}
      </div>
    </nav>
  )
}
