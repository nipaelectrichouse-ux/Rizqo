/**
 * রিজকো — robots.txt — কাস্টমার পেজ ইনডেক্স হবে, প্যানেল হবে না
 */
import type { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://rizqo-five.vercel.app'
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/products', '/category/', '/product/', '/search'],
        disallow: ['/admin', '/warehouse', '/rider', '/api/', '/account', '/checkout', '/orders'],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
  }
}
