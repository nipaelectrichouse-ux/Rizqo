'use client'

/**
 * রিজকো — ফ্ল্যাশ-বাবল (Daraz "WINTER BEST DEALS" ভাসমান-উইজেট স্টাইল)
 *
 * স্ক্রল করতে থাকলেও বাম-নিচে ভেসে থাকা ছোট ফ্ল্যাশ-সেল পিল — ট্যাপে /flash-sale।
 * মিনি কাউন্টডাউন টিকে (শেয়ার্ড টিকার — অতিরিক্ত টাইমার নয়)। বন্ধ (×) চাপলে
 * এই সেশনে আর ফেরত আসে না (sessionStorage)। একবার ১.৫s পরে আসে — হোম-লোডে বিরক্তি নেই।
 */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Countdown } from '@/components/shop/Countdown'

const DISMISS_KEY = 'rzq-flash-bubble-dismissed'

export function FlashBubble({ endsAt }: { endsAt: string | null }) {
  const [show, setShow] = useState(false)
  const [gone, setGone] = useState(true)

  useEffect(() => {
    if (!endsAt) return
    try {
      if (sessionStorage.getItem(DISMISS_KEY) === '1') return
    } catch { /* স্টোরেজ বন্ধ থাকলেও দেখাই */ }
    setGone(false)
    const t = setTimeout(() => setShow(true), 1500)
    return () => clearTimeout(t)
  }, [endsAt])

  if (!endsAt || gone) return null

  const dismiss = (): void => {
    setShow(false)
    try { sessionStorage.setItem(DISMISS_KEY, '1') } catch { /* ignore */ }
    setTimeout(() => setGone(true), 300)
  }

  return (
    <div
      className={`fixed left-2 z-30 transition-all duration-300 ${show ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'}`}
      style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 64px)' }}
    >
      {/* বৈধ HTML — বাটন লিংকের ভিতরে নয়, পাশে (interactive-in-anchor nesting বাগ) */}
      <div className="flex items-center overflow-hidden rounded-full bg-gradient-to-r from-orange-600 to-red-500 text-xs font-extrabold text-white shadow-lg ring-1 ring-white/40">
        <Link
          href="/flash-sale"
          className="flex items-center gap-1.5 py-1.5 pl-3 pr-1"
        >
          <span className="animate-pulse">🔥</span>
          <span>ফ্ল্যাশ সেল</span>
          <Countdown endsAt={endsAt} size="sm" className="text-white [&>span]:bg-black/40" />
        </Link>
        <button
          onClick={dismiss}
          aria-label="ফ্ল্যাশ-বাবল বন্ধ করুন"
          className="mr-1.5 flex h-7 w-7 flex-none items-center justify-center rounded-full bg-black/30 text-white"
        >
          ×
        </button>
      </div>
    </div>
  )
}
