'use client'

/**
 * রিজকো — ফিল্টার সাইডবার (URL প্যারাম-চালিত — শেয়ারেবল)
 * ক্যাটাগরি / ব্র্যান্ড / দাম-রেঞ্জ — Daraz-স্টাইল।
 */
import { useRouter, useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { taka, bnNum } from '@/lib/format'

interface FiltersProps {
  brands: string[]
  priceBounds: { min: number; max: number }
  categories?: { id: string; name: string; slug: string; productCount: number; children: { id: string; name: string; slug: string; productCount: number }[] }[]
  activeCategory?: string | null
}

export function FilterSidebar({ brands, priceBounds, categories, activeCategory }: FiltersProps) {
  const router = useRouter()
  const params = useSearchParams()
  const [minPrice, setMinPrice] = useState(params.get('minPrice') ?? '')
  const [maxPrice, setMaxPrice] = useState(params.get('maxPrice') ?? '')
  const [mobileOpen, setMobileOpen] = useState(false)

  const setParam = (key: string, value: string | null): void => {
    const next = new URLSearchParams(params.toString())
    if (value) next.set(key, value)
    else next.delete(key)
    next.delete('page') // ফিল্টার বদলালে পেজ ১-এ
    router.push(`?${next.toString()}`)
  }

  const activeBrand = params.get('brand')
  const body = (
    <div className="space-y-5">
      {/* ক্যাটাগরি */}
      {categories && categories.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-bold text-neutral-800">ক্যাটাগরি</h3>
          <ul className="space-y-1 text-sm">
            <li>
              <button onClick={() => setParam('category', null)} className={`block w-full rounded-lg px-2 py-1.5 text-left ${!activeCategory ? 'bg-teal-50 font-semibold text-teal-700' : 'text-neutral-600 hover:bg-neutral-50'}`}>
                সব ক্যাটাগরি
              </button>
            </li>
            {categories.map((c) => (
              <li key={c.id}>
                <button
                  onClick={() => setParam('category', c.slug)}
                  className={`block w-full rounded-lg px-2 py-1.5 text-left ${activeCategory === c.slug ? 'bg-teal-50 font-semibold text-teal-700' : 'text-neutral-600 hover:bg-neutral-50'}`}
                >
                  {c.name} <span className="text-xs text-neutral-400">({bnNum(c.productCount)})</span>
                </button>
                {activeCategory === c.slug && c.children.length > 0 && (
                  <ul className="ml-3 mt-1 space-y-1 border-l-2 border-teal-100 pl-2">
                    {c.children.map((ch) => (
                      <li key={ch.id}>
                        <button
                          onClick={() => setParam('category', ch.slug)}
                          className="block w-full rounded-lg px-2 py-1 text-left text-xs text-neutral-600 hover:bg-neutral-50"
                        >
                          {ch.name} <span className="text-neutral-400">({bnNum(ch.productCount)})</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* ব্র্যান্ড */}
      {brands.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-bold text-neutral-800">ব্র্যান্ড</h3>
          <ul className="flex flex-wrap gap-1.5">
            {brands.map((b) => (
              <li key={b}>
                <button
                  onClick={() => setParam('brand', activeBrand === b ? null : b)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${activeBrand === b ? 'border-teal-600 bg-teal-600 text-white' : 'border-neutral-200 text-neutral-600 hover:border-teal-400'}`}
                >
                  {b}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* দাম-রেঞ্জ */}
      <div>
        <h3 className="mb-2 text-sm font-bold text-neutral-800">দামের রেঞ্জ</h3>
        <p className="mb-2 text-xs text-neutral-400">{taka(priceBounds.min)} — {taka(priceBounds.max)}</p>
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            value={minPrice}
            onChange={(e) => setMinPrice(e.target.value)}
            placeholder="সর্বনিম্ন"
            className="w-full rounded-lg border border-neutral-300 px-2 py-2 text-base outline-none focus:border-teal-500"
          />
          <span className="text-neutral-400">—</span>
          <input
            type="number"
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            placeholder="সর্বোচ্চ"
            className="w-full rounded-lg border border-neutral-300 px-2 py-2 text-base outline-none focus:border-teal-500"
          />
        </div>
        <button
          onClick={() => {
            const next = new URLSearchParams(params.toString())
            if (minPrice) next.set('minPrice', minPrice)
            else next.delete('minPrice')
            if (maxPrice) next.set('maxPrice', maxPrice)
            else next.delete('maxPrice')
            next.delete('page')
            router.push(`?${next.toString()}`)
          }}
          className="mt-2 w-full rounded-lg bg-teal-600 py-2 text-xs font-bold text-white hover:bg-teal-700"
        >
          প্রয়োগ করুন
        </button>
      </div>
    </div>
  )

  return (
    <>
      {/* মোবাইল টগল */}
      <button
        onClick={() => setMobileOpen((v) => !v)}
        className="mb-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-neutral-300 py-2.5 text-sm font-semibold text-neutral-700 lg:hidden"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" /></svg>
        ফিল্টার {activeBrand ? `(ব্র্যান্ড: ${activeBrand})` : ''}
      </button>

      {/* ডেস্কটপ সাইডবার */}
      <aside className="hidden rounded-xl border border-neutral-200 bg-white p-4 shadow-sm lg:block">
        {body}
      </aside>

      {/* মোবাইল বটম-শিট — আগে ইনলাইন প্যানেল পুরো গ্রিড নিচে ঠেলে দিত (ঝাঁকুনি-জাম্প);
          এখন ওভারলে-শিট — পেজ স্ক্রল নড়ে না */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" onClick={() => setMobileOpen(false)}>
          <div className="absolute inset-0 bg-black/40" />
          <div
            className="absolute inset-x-0 bottom-0 max-h-[80vh] overflow-y-auto rounded-t-2xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-neutral-800">ফিল্টার</h3>
              <button onClick={() => setMobileOpen(false)} aria-label="ফিল্টার বন্ধ" className="flex h-11 w-11 items-center justify-center rounded-full bg-neutral-100 text-neutral-500">✕</button>
            </div>
            {body}
          </div>
        </div>
      )}
    </>
  )
}

/** সর্ট বার — চিপ-স্টাইল */
export function SortBar({ current }: { current: string }) {
  const router = useRouter()
  const params = useSearchParams()

  const sorts: { key: string; label: string }[] = [
    { key: 'popular', label: 'জনপ্রিয়' },
    { key: 'newest', label: 'নতুন' },
    { key: 'discount', label: 'সেরা ছাড়' },
    { key: 'price_asc', label: 'দাম: কম → বেশি' },
    { key: 'price_desc', label: 'দাম: বেশি → কম' },
    { key: 'rating', label: 'রেটিং' },
  ]

  const setSort = (key: string): void => {
    const next = new URLSearchParams(params.toString())
    if (key === 'popular') next.delete('sort')
    else next.set('sort', key)
    next.delete('page')
    router.push(`?${next.toString()}`)
  }

  return (
    <div className="flex items-center gap-2 overflow-x-auto pb-1">
      <span className="flex-none text-xs font-semibold text-neutral-400">সাজান:</span>
      {sorts.map((s) => (
        <button
          key={s.key}
          onClick={() => setSort(s.key)}
          className={`flex-none rounded-full px-3.5 py-2.5 text-[13px] font-semibold ${current === s.key ? 'bg-teal-600 text-white' : 'border border-neutral-200 bg-white text-neutral-600 hover:border-teal-400'}`}
        >
          {s.label}
        </button>
      ))}
    </div>
  )
}