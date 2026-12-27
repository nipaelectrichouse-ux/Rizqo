/**
 * রিজকো — /category/[slug] — ক্যাটাগরি-ভিত্তিক লিস্টিং
 */
import { connection } from 'next/server'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { listProducts, categoryTree, type SortKey } from '@/lib/catalog'
import { ProductBrowser } from '@/components/shop/ProductBrowser'

// লাইভ দাম/স্টক — ব্লকিং-ডাইনামিক (cacheComponents)
export const instant = false

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  'use cache' // মেটাডেটা ক্যাশ — cacheComponents-এ প্রিরেন্ডার-সেফ
  const { slug } = await params
  const cat = await prisma.category.findUnique({ where: { slug }, select: { name: true, nameBn: true } })
  if (!cat) return { title: 'ক্যাটাগরি — রিজকো' }
  const name = cat.nameBn ?? cat.name
  return {
    title: `${name} — রিজকোতে পাইকারি দামে`,
    description: `${name} ক্যাটাগরির সব পণ্য — রিজকোতে পাইকারি দামে, ক্যাশ অন ডেলিভারিতে ঘরে ডেলিভারি।`,
  }
}

export default async function CategoryPage({ params, searchParams }: {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await connection()
  const { slug } = await params
  const sp = await searchParams
  const one = (v: string | string[] | undefined): string | undefined => Array.isArray(v) ? v[0] : v

  const cat = await prisma.category.findUnique({
    where: { slug },
    select: { id: true, name: true, nameBn: true, isActive: true },
  })
  if (!cat || !cat.isActive) notFound()

  const listParams: Record<string, string | undefined> = {
    brand: one(sp.brand),
    minPrice: one(sp.minPrice),
    maxPrice: one(sp.maxPrice),
    sort: one(sp.sort),
    page: one(sp.page),
  }

  const [result, categories] = await Promise.all([
    listProducts({
      categorySlug: slug,
      brand: listParams.brand,
      minPrice: listParams.minPrice ? Number(listParams.minPrice) : undefined,
      maxPrice: listParams.maxPrice ? Number(listParams.maxPrice) : undefined,
      sort: (listParams.sort as SortKey | undefined) ?? 'popular',
      page: listParams.page ? Number(listParams.page) : 1,
    }),
    categoryTree(),
  ])

  return (
    <ProductBrowser
      result={result}
      params={listParams}
      categories={categories}
      activeCategory={slug}
      heading={cat.nameBn ?? cat.name}
      emptyHint="এই ক্যাটাগরিতে এখনো পণ্য যোগ হয়নি"
    />
  )
}
