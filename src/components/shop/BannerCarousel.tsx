'use client'

/**
 * রিজকো — হোম ব্যানার ক্যারোসেল (অটো-রোটেট + ডট + তীর)
 */
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { catColorOf } from '@/lib/format'

export function BannerCarousel({ banners }: { banners: { id: string; title: string; image: string; deepLink: string | null }[] }) {
  const [idx, setIdx] = useState(0)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    if (banners.length > 1) {
      timer.current = setInterval(() => setIdx((i) => (i + 1) % banners.length), 4000)
      return () => { if (timer.current) clearInterval(timer.current) }
    }
  }, [banners.length])

  if (!banners.length) {
    return (
      <Link href="/products?sort=discount" className="block overflow-hidden rounded-xl bg-gradient-to-r from-teal-700 via-teal-600 to-emerald-500 p-6 text-white md:p-8">
        <p className="text-xl font-extrabold md:text-2xl">আজকের পাইকারি দাম — সরাসরি ঘরে!</p>
        <p className="mt-1 text-sm opacity-90">মধ্যপাড়া নয়, পাইকারি গোডাউন থেকে। প্রতিটি অর্ডারে সাশ্রয় গোনা হয়।</p>
        <span className="mt-3 inline-block rounded-lg bg-white px-4 py-2 text-sm font-bold text-teal-700">ফ্ল্যাশ ডিল দেখুন →</span>
      </Link>
    )
  }

  const next = (): void => setIdx((i) => (i + 1) % banners.length)
  const prev = (): void => setIdx((i) => (i - 1 + banners.length) % banners.length)

  return (
    <div className="relative overflow-hidden rounded-xl">
      <div className="flex aspect-[21/7] transition-transform duration-500 ease-out" style={{ transform: `translateX(-${idx * 100}%)` }}>
        {banners.map((b) => {
          const inner = b.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={b.image} alt={b.title} className="h-full w-full object-cover" />
          ) : (
            <div className={`flex h-full w-full items-center justify-center bg-gradient-to-r ${catColorOf(b.id)} text-center`}>
              <p className="px-6 text-xl font-extrabold text-white md:text-2xl">{b.title}</p>
            </div>
          )
          return b.deepLink ? (
            <Link key={b.id} href={b.deepLink} className="flex w-full flex-none">{inner}</Link>
          ) : (
            <div key={b.id} className="flex w-full flex-none">{inner}</div>
          )
        })}
      </div>

      {banners.length > 1 && (
        <>
          <button onClick={prev} aria-label="আগের ব্যানার" className="absolute left-2 top-1/2 hidden -translate-y-1/2 rounded-full bg-black/35 px-2 py-3 text-white hover:bg-black/55 md:block">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="m15 18-6-6 6-6" /></svg>
          </button>
          <button onClick={next} aria-label="পরের ব্যানার" className="absolute right-2 top-1/2 hidden -translate-y-1/2 rounded-full bg-black/35 px-2 py-3 text-white hover:bg-black/55 md:block">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="m9 6 6 6-6 6" /></svg>
          </button>
          {/* ডট — বড় ট্যাপ-টার্গেট (আগে ~৬px ছিল, আঙুলে চাপতেই পারত না) */}
          <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1">
            {banners.map((_, i) => (
              <button key={i} onClick={() => setIdx(i)} aria-label={`ব্যানার ${i + 1}`} className="flex h-6 items-center px-0.5">
                <span className={`h-2.5 rounded-full transition-all ${i === idx ? 'w-6 bg-white' : 'w-2.5 bg-white/60'}`} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
