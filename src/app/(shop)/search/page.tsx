/**
 * রিজকো — /search?q= — সার্চ রেজাল্ট পেজ
 */
import { connection } from 'next/server'
import { listProducts, categoryTree, type SortKey } from '@/lib/catalog'
import { ProductBrowser } from '@/components/shop/ProductBrowser'

// লাইভ দাম/স্টক — ব্লকিং-ডাইনামিক (cacheComponents)
export const instant = false

export const metadata = { title: 'সার্চ ফলাফল — রিজকো' }

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection()
  const sp = await searchParams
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
