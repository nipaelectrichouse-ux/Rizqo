'use client'

/**
 * রিজকো — হোম ব্যানার ক্যারোসেল (অটো-রোটেট + ডট + তীর)
 * ULTRA-FAST: IntersectionObserver — ভিউপোর্টের বাইরে গেলে অটো-রোটেট থেমে যায়
 * (আগে পেজের যেকোনো জায়গায় স্ক্রল করলেও ৪s-টাইমার চলত → রি-রেন্ডার খরচ)।
 */
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { catColorOf } from '@/lib/format'

export function BannerCarousel({ banners, intervalMs = 4000 }: { banners: { id: string; title: string; image: string; deepLink: string | null }[]; intervalMs?: number }) {
  const [idx, setIdx] = useState(0)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const hidden = useRef(false)
  const offscreen = useRef(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  // টাচ-স্বাইপ — মোবাইলে তীর নেই, আঙুলে টেনেই স্লাইড বদলানো যায় (আগে শুধু ডটে চাপা লাগত)
  const touch = useRef<{ x: number; y: number } | null>(null)

  // ট্যাব লুকালে অটো-রোটেট থামে — পাঠকের সাথে স্লাইড লড়াই করে না
  useEffect(() => {
    const onVis = (): void => { hidden.current = document.visibilityState === 'hidden' }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  // স্ক্রলে ভিউপোর্টের বাইরে গেলে টাইমার বন্ধ — অদৃশ্য ক্যারোসেল আর রি-রেন্ডার করে না
  useEffect(() => {
    const el = rootRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => { offscreen.current = !entries[0]?.isIntersecting },
      { threshold: 0.15 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  const restartTimer = (): void => {
    if (timer.current) clearInterval(timer.current)
    timer.current = setInterval(() => {
      if (!hidden.current && !offscreen.current) setIdx((i) => (i + 1) % banners.length)
    }, Math.max(2000, intervalMs))
  }

  useEffect(() => {
    if (banners.length > 1) {
      restartTimer()
      return () => { if (timer.current) clearInterval(timer.current) }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  // ম্যানুয়াল নেভিগেশনে টাইমার রিসেট — সাথে সাথেই অটো-জাম্প হয়ে যেত
  const next = (): void => { setIdx((i) => (i + 1) % banners.length); restartTimer() }
  const prev = (): void => { setIdx((i) => (i - 1 + banners.length) % banners.length); restartTimer() }

  return (
    <div
      ref={rootRef}
      className="relative overflow-hidden rounded-xl"
      onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
      onTouchEnd={(e) => {
        if (!touch.current || banners.length < 2) return
        const dx = e.changedTouches[0].clientX - touch.current.x
        const dy = e.changedTouches[0].clientY - touch.current.y
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
          if (dx < 0) next()
          else prev()
        }
        touch.current = null
      }}
    >
      {/* মোবাইলে ২:১ (Daraz-স্টাইল — ৩:১ ব্যানার ফোনে মাত্র ~১২৫px হয়ে ছোট লাগত), ডেস্কটপে ৩:১ */}
      <div className="flex aspect-[2/1] transition-transform duration-500 ease-out sm:aspect-[21/7]" style={{ transform: `translateX(-${idx * 100}%)` }}>
        {banners.map((b, i) => {
          const inner = b.image ? (
            // ULTRA-FAST: next/image — ডিভাইস-সাইজ WebP/AVIF; প্রথম ব্যানার priority (LCP)
            <Image src={b.image} alt={b.title} fill priority={i === 0} sizes="(max-width: 640px) 100vw, (max-width: 1024px) 100vw, 720px" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none' }} />
          ) : (
            <div className={`flex h-full w-full items-center justify-center bg-gradient-to-r ${catColorOf(b.id)} text-center`}>
              <p className="px-6 text-xl font-extrabold text-white md:text-2xl">{b.title}</p>
            </div>
          )
          return b.deepLink ? (
            <Link key={b.id} href={b.deepLink} className="relative flex w-full flex-none">
              {inner}
              {/* স্লাইডে CTA — ছবি-ব্যানারে কল-টু-অ্যাকশন না থাকলে কেউ চাপত না */}
              <span className="absolute bottom-10 left-4 rounded-lg bg-white/95 px-3 py-1.5 text-xs font-bold text-teal-700 shadow">এখনই কিনুন →</span>
            </Link>
          ) : (
            <div key={b.id} className="relative flex w-full flex-none">{inner}</div>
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
              <button key={i} onClick={() => { setIdx(i); restartTimer() }} aria-label={`ব্যানার ${i + 1}`} className="flex h-6 items-center px-0.5">
                <span className={`h-2.5 rounded-full transition-all ${i === idx ? 'w-6 bg-white' : 'w-2.5 bg-white/60'}`} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
