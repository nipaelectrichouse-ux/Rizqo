/**
 * রিজকো — sitemap.xml (প্রোডাক্ট + ক্যাটাগরি — ডায়নামিক)
 * ULTRA-FAST: 'use cache' — ক্রলার-প্রতি রিকুয়েস্টে TiDB-ঘুরপাক নয়;
 * দিনে একবার রিভ্যালিডেট (অ্যাডমিন ক্যাটাগরি/পণ্য বদলালে revalidateCatalog-এ সাথে সাথে ফ্রেশ)
 */
import type { MetadataRoute } from 'next'
import { cacheLife, cacheTag } from 'next/cache'
import { prisma } from '@/lib/prisma'

async function sitemapData(): Promise<{ products: { slug: string; updatedAt: Date }[]; categories: { slug: string; updatedAt: Date }[] }> {
  'use cache'
  cacheTag('catalog-list')
  cacheLife({ stale: 3600, revalidate: 86400, expire: 172800 })
  const [products, categories] = await Promise.all([
    prisma.product.findMany({ where: { isActive: true }, select: { slug: true, updatedAt: true }, take: 2000 }),
    prisma.category.findMany({ where: { isActive: true }, select: { slug: true, updatedAt: true } }),
  ])
  return { products, categories }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://rizqo-five.vercel.app'
  try {
    const { products, categories } = await sitemapData()
    return [
      { url: `${base}/`, changeFrequency: 'daily', priority: 1 },
      { url: `${base}/products`, changeFrequency: 'daily', priority: 0.9 },
      ...categories.map((c) => ({
        url: `${base}/category/${c.slug}`,
        lastModified: c.updatedAt,
        changeFrequency: 'weekly' as const,
        priority: 0.8,
      })),
      ...products.map((p) => ({
        url: `${base}/product/${p.slug}`,
        lastModified: p.updatedAt,
        changeFrequency: 'daily' as const,
        priority: 0.7,
      })),
      { url: `${base}/login`, changeFrequency: 'monthly' as const, priority: 0.3 },
    ]
  } catch {
    return [{ url: `${base}/`, changeFrequency: 'daily', priority: 1 }]
  }
}
