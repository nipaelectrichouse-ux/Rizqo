'use client'

/**
 * রিজকো — ক্লায়েন্ট-সাইড আপেক্ষিক সময়। সার্ভার-প্রিরেন্ডারে Date.now() অস্থির —
 * সার্ভার (UTC, Vercel) বনাম ক্লায়েন্ট (Asia/Dhaka) ঘড়ি মিনিট/দিন-সীমায় আলাদা হলে
 * React hydration-ওয়ার্নিং হত। তাই মাউন্ট হওয়া পর্যন্ত নিরপেক্ষ placeholder।
 */
import { useEffect, useState } from 'react'
import { bnTime, bnEndsIn } from '@/lib/format'

export function BnTime({ iso, className = '' }: { iso: string | null | undefined; className?: string }) {
  const [mounted, setMounted] = useState(false)
  // deferred — সিঙ্ক্রোনাস setState-in-effect ক্যাসকেডিং রেন্ডার করে (react-hooks নিয়ম)
  useEffect(() => { const id = setTimeout(() => setMounted(true), 0); return () => clearTimeout(id) }, [])
  return <span className={className} suppressHydrationWarning>{mounted ? bnTime(iso) : '—'}</span>
}

/** ভবিষ্যতের সময় — "৩ ঘণ্টা বাকি"। সার্ভার-প্রিরেন্ডারে Date.now() নিষিদ্ধ
 *  (cacheComponents) — তাই মাউন্টের পরেই ব্রাউজারে হিসাব হয়। */
export function EndsIn({ iso, className = '' }: { iso: string | null | undefined; className?: string }) {
  const [mounted, setMounted] = useState(false)
  // deferred — সিঙ্ক্রোনাস setState-in-effect ক্যাসকেডিং রেন্ডার করে (react-hooks নিয়ম)
  useEffect(() => { const id = setTimeout(() => setMounted(true), 0); return () => clearTimeout(id) }, [])
  return <span className={className} suppressHydrationWarning>{mounted && iso ? bnEndsIn(iso) : '—'}</span>
}
