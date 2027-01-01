/**
 * রিজকো — কাস্টম ব্যানার সেকশন (হোম বিল্ডারের 'banners' টাইপ)
 * ১-৩০ কাস্টম ব্যানার — ভ্যারিয়েন্ট:
 *  - slider: অটো-স্লাইড (সেকশনের intervalSec — BannerCarousel-এর একই IO/সুইপ-ইঞ্জিন)
 *  - grid: গ্রিড (মোবাইলে ২ কলাম, ডেস্কটপে ৩)
 *  - single: একটি বড় ব্যানার
 * ব্যানার-ইমেজ ImgBB-আপলোড (ERP বিল্ডার থেকে)।
 */
import Link from 'next/link'
import Image from 'next/image'
import { BannerCarousel } from './BannerCarousel'
import type { SectionBanner } from '@/lib/home-sections'

export function BannerSection({
  title,
  subtitle,
  layout,
  intervalSec,
  banners,
}: {
  title: string
  subtitle?: string
  layout: 'slider' | 'grid' | 'single'
  intervalSec: number
  banners: SectionBanner[]
}) {
  if (!banners.length) return null

  const mapped = banners.map((b, i) => ({ id: `bs-${i}`, title: b.title, image: b.image, deepLink: b.link || null }))

  // স্লাইডার — BannerCarousel (IO-থ্রটলড অটো-রোটেট + সুইপ)
  if (layout === 'slider') {
    return (
      <section className="overflow-hidden rounded-xl">
        {(title || subtitle) && <SectionHead title={title} subtitle={subtitle} />}
        <BannerCarousel banners={mapped} intervalMs={intervalSec * 1000} />
      </section>
    )
  }

  // সিঙ্গেল — একটি বড় ব্যানার
  if (layout === 'single') {
    const b = banners[0]!
    return (
      <section className="overflow-hidden rounded-xl">
        {(title || subtitle) && <SectionHead title={title} subtitle={subtitle} />}
        <div className="relative aspect-[2/1] overflow-hidden rounded-xl sm:aspect-[21/7]">
          <Image src={b.image} alt={b.title} fill sizes="(max-width: 640px) 100vw, 720px" className="object-cover" />
          {b.link && (
            <Link href={b.link} className="absolute bottom-3 left-4 rounded-lg bg-white/95 px-3 py-1.5 text-xs font-bold text-teal-700 shadow">
              এখনই দেখুন →
            </Link>
          )}
        </div>
      </section>
    )
  }

  // গ্রিড
  return (
    <section className="overflow-hidden rounded-xl">
      {(title || subtitle) && <SectionHead title={title} subtitle={subtitle} />}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {banners.map((b, i) => (
          <div key={i} className="relative aspect-[3/2] overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
            <Image src={b.image} alt={b.title} fill sizes="(max-width: 640px) 50vw, 33vw" className="object-cover" loading={i < 2 ? 'eager' : 'lazy'} />
            {b.link && (
              <Link href={b.link} className="absolute bottom-2 left-2 rounded-md bg-white/95 px-2 py-1 text-[10px] font-bold text-teal-700 shadow">
                দেখুন →
              </Link>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}

function SectionHead({ title, subtitle }: { title: string; subtitle?: string }) {
  if (!title && !subtitle) return null
  return (
    <div className="mb-2.5">
      {title && <h2 className="text-base font-bold text-neutral-800">{title}</h2>}
      {subtitle && <p className="text-xs text-neutral-500">{subtitle}</p>}
    </div>
  )
}
