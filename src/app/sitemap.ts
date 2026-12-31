/**
 * রিজকো — sitemap.xml (প্রোডাক্ট + ক্যাটাগরি — ডায়নামিক)
 */
import type { MetadataRoute } from 'next'
import { prisma } from '@/lib/prisma'

// cacheComponents চালু — route config নেই; প্রতি ডিপ্লয়ে ভার্সেল নিজেই রিবিল্ড করে
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://rizqo-five.vercel.app'
  try {
    const [products, categories] = await Promise.all([
      prisma.product.findMany({ where: { isActive: true }, select: { slug: true, updatedAt: true }, take: 2000 }),
      prisma.category.findMany({ where: { isActive: true }, select: { slug: true, updatedAt: true } }),
    ])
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
