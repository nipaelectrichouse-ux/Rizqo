/**
 * রিজকো — /products — সব পণ্য (ফিল্টার/সর্ট/পেজিনেশনসহ)
 *
 * ULTRA-FAST (cacheComponents): পেজ-শেল (হেডার/ফিল্টার-ফ্রেম) এজ থেকে
 * তাত্ক্ষণিক দেখায়; রেজাল্ট-গ্রিড Suspense-এ স্ট্রিম হয় — ক্যাটালগ কুয়েরি
 * ক্যাশড ('use cache'), তাই স্ট্রিমও কয়েক মিলিসেকেন্ডেই শেষ। প্রথম বারের
 * পর Home/Categories/Products বাটনে ক্লিকে অপেক্ষা শেষ।
 */
import { Suspense } from 'react'
import { listProducts, categoryTree, type SortKey } from '@/lib/catalog'
import { ProductBrowser } from '@/components/shop/ProductBrowser'
import { BrowserSkeleton } from '@/components/shop/BrowserSkeleton'

export const metadata = {
  title: 'সব পণ্য — রিজকো',
  description: 'রিজকোর সব পণ্য — ক্যাটাগরি, ব্র্যান্ড, দাম ও রেটিং অনুযায়ী ফিল্টার করুন। পাইকারি দামে ঘরে ডেলিভারি।',
}

type SP = Record<string, string | string[] | undefined>

async function ProductsResults({ searchParamsPromise }: { searchParamsPromise: Promise<SP> }) {
  const sp = await searchParamsPromise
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

export default function ProductsPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <Suspense fallback={<BrowserSkeleton heading="সব পণ্য" />}>
      <ProductsResults searchParamsPromise={searchParams} />
    </Suspense>
  )
}
