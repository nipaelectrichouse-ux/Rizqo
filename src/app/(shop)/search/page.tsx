/**
 * রিজকো — /search?q= — সার্চ রেজাল্ট পেজ
 *
 * ULTRA-FAST (cacheComponents): শেল তাত্ক্ষণিক, রেজাল্ট Suspense-এ স্ট্রিম —
 * সার্চ-কুয়েরি ক্যাশড (tag 'catalog-list'), তাই বারবার TiDB ঘুরে আসে না।
 */
import { Suspense } from 'react'
import { listProducts, categoryTree, type SortKey } from '@/lib/catalog'
import { ProductBrowser } from '@/components/shop/ProductBrowser'
import { BrowserSkeleton } from '@/components/shop/BrowserSkeleton'

export const metadata = { title: 'সার্চ ফলাফল — রিজকো' }

type SP = Record<string, string | string[] | undefined>

async function SearchResults({ searchParamsPromise }: { searchParamsPromise: Promise<SP> }) {
  const sp = await searchParamsPromise
  const one = (v: string | string[] | undefined): string | undefined => Array.isArray(v) ? v[0] : v

  const q = one(sp.q) ?? ''
  const params: Record<string, string | undefined> = {
    q,
    brand: one(sp.brand),
    minPrice: one(sp.minPrice),
    maxPrice: one(sp.maxPrice),
    sort: one(sp.sort),
    page: one(sp.page),
  }

  const [result, categories] = await Promise.all([
    listProducts({
      q,
      brand: params.brand,
      minPrice: params.minPrice ? Number(params.minPrice) : undefined,
      maxPrice: params.maxPrice ? Number(params.maxPrice) : undefined,
      sort: (params.sort as SortKey | undefined) ?? 'popular',
      page: params.page ? Number(params.page) : 1,
    }),
    categoryTree(),
  ])

  return (
    <ProductBrowser
      result={result}
      params={params}
      categories={categories}
      heading={q ? `"${q}" — সার্চ ফলাফল` : 'সার্চ'}
      emptyHint={q ? `"${q}" দিয়ে কিছু পাওয়া যায়নি` : 'কী খুঁজছেন?'}
    />
  )
}

export default function SearchPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <Suspense fallback={<BrowserSkeleton />}>
      <SearchResults searchParamsPromise={searchParams} />
    </Suspense>
  )
}
