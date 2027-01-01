/**
 * রিজকো — প্রোডাক্ট লিস্টিং ব্রাউজার (সার্ভার কম্পোনেন্ট)
 * /products, /category/[slug], /search — তিনটাই এটা ব্যবহার করে।
 */
import { Suspense } from 'react'
import Link from 'next/link'
import { ProductCard } from '@/components/shop/ProductCard'
import { FilterSidebar, SortBar } from '@/components/shop/Filters'
import { Pagination } from '@/components/shop/Pagination'
import type { ListResult } from '@/lib/catalog'
import { bnNum } from '@/lib/format'
import { getGrowth } from '@/lib/growth'

export async function ProductBrowser({ result, params, categories, activeCategory, heading, emptyHint }: {
  result: ListResult
  params: Record<string, string | undefined>
  categories?: { id: string; name: string; slug: string; productCount: number; children: { id: string; name: string; slug: string; productCount: number }[] }[]
  activeCategory?: string | null
  heading?: string
  emptyHint?: string
}) {
  const sort = params.sort ?? 'popular'
  // টোকেন-অনলি পণ্য থাকলে সঠিক টোকেন-দাম দেখাতে কনভার্সন রেট (ক্যাশড — প্রায় ফ্রি)
  const growth = await getGrowth()
  const tokenRate = Math.max(1, growth.points.pointsPerTaka)

  // Daraz-স্টাইল সাব-ক্যাটাগরি চিপ-রো — সক্রিয় ক্যাটাগরির ভাইবোন + নিজের সন্তানরা
  // মোবাইলে সোজা দেখা যায় (আগে শুধু ফিল্টার-শিটের ভেতরে ছিল)
  const chipRow: { name: string; slug: string; count: number; active: boolean }[] = []
  if (categories && activeCategory) {
    const parent = categories.find((c) => c.slug === activeCategory)
      ?? categories.find((c) => c.children.some((ch) => ch.slug === activeCategory))
    if (parent) {
      const all = [parent, ...parent.children]
      for (const c of all) chipRow.push({ name: c.name, slug: c.slug, count: c.productCount, active: c.slug === activeCategory })
    }
  }

  return (
    <div className="space-y-3">
      {/* ব্রেডক্রাম্ব + হেডিং */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          {heading && <h1 className="text-lg font-extrabold text-neutral-800 md:text-xl">{heading}</h1>}
          <p className="text-xs text-neutral-500">
            {bnNum(result.total)} টি পণ্য পাওয়া গেছে
            {result.total > 0 && ` (পৃষ্ঠা ${bnNum(result.page)}/${bnNum(result.pages)})`}
          </p>
        </div>
        <Suspense fallback={null}>
          <SortBar current={sort} />
        </Suspense>
      </div>

      {/* সাব-ক্যাটাগরি চিপ-রো — মোবাইল-প্রথম নেভিগেশন (Daraz-স্টাইল); একটাই চিপ হলে দেখায় না */}
      {chipRow.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-0.5">
          {chipRow.map((c) => (
            <Link
              key={c.slug}
              href={`/category/${c.slug}`}
              className={`min-h-[44px] flex-none rounded-full border px-3.5 py-2.5 text-xs font-bold transition ${
                c.active
                  ? 'border-teal-600 bg-teal-600 text-white shadow-sm'
                  : 'border-neutral-200 bg-white text-neutral-700 hover:border-teal-300 hover:text-teal-700'
              }`}
            >
              {c.name}{c.count > 0 && <span className={c.active ? ' text-teal-100' : ' text-neutral-400'}> ({bnNum(c.count)})</span>}
            </Link>
          ))}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
        {/* ফিল্টার */}
        <div>
          <Suspense fallback={<div className="h-40 rounded-xl border border-neutral-200 bg-white" />}>
            <FilterSidebar brands={result.brands} priceBounds={result.priceBounds} categories={categories} activeCategory={activeCategory} />
          </Suspense>
        </div>

        {/* গ্রিড */}
        <div>
          {result.items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-neutral-300 p-10 text-center">
              <p className="text-3xl">🔍</p>
              <p className="mt-2 text-sm font-semibold text-neutral-600">{emptyHint ?? 'এই খোঁজে কিছু পাওয়া যায়নি'}</p>
              <p className="mt-1 text-xs text-neutral-400">ফিল্টার বদলান বা অন্য কিছু খুঁজুন</p>
              <Link href="/products" className="mt-3 inline-block rounded-lg bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-700">
                সব পণ্য দেখুন
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
              {result.items.map((p) => (
                <ProductCard key={p.id} p={p} tokenRate={tokenRate} />
              ))}
            </div>
          )}
          <Pagination page={result.page} pages={result.pages} params={params} />
        </div>
      </div>
    </div>
  )
}
