/**
 * রিজকো — /products — সব পণ্য (ফিল্টার/সর্ট/পেজিনেশনসহ)
 */
import { connection } from 'next/server'
import { listProducts, categoryTree, type SortKey } from '@/lib/catalog'
import { ProductBrowser } from '@/components/shop/ProductBrowser'

// লাইভ দাম/স্টক — ব্লকিং-ডাইনামিক (cacheComponents)
export const instant = false

export const metadata = {
  title: 'সব পণ্য — রিজকো',
  description: 'রিজকোর সব পণ্য — ক্যাটাগরি, ব্র্যান্ড, দাম ও রেটিং অনুযায়ী ফিল্টার করুন। পাইকারি দামে ঘরে ডেলিভারি।',
}

export default async function ProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection()
  const sp = await searchParams
  const one = (v: string | string[] | undefined): string | undefined => Array.isArray(v) ? v[0] : v

  const params: Record<string, string | undefined> = {
    q: one(sp.q),
    category: one(sp.category),
    brand: one(sp.brand),
    minPrice: one(sp.minPrice),
    maxPrice: one(sp.maxPrice),
    sort: one(sp.sort),
    page: one(sp.page),
  }

  const [result, categories] = await Promise.all([
    listProducts({
      q: params.q,
      categorySlug: params.category,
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
      activeCategory={params.category ?? null}
      heading="সব পণ্য"
    />
  )
}
