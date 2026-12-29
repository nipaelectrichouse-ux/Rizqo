'use client'

/**
 * রিজকো — কাউন্টডাউন (ফ্ল্যাশ-ডিল/অফার শেষ হওয়ার টাইমার)
 *
 * size:
 *  - 'sm' — অফার-পিলের ভেতরের কমপ্যাক্ট ঘড়ি
 *  - 'md' — সাইড-কার্ড/হেডারে মাঝারি বক্সড ঘড়ি (ডিফল্ট)
 *  - 'xl' — ফ্ল্যাশ-সেল হিরোর বড়, চোখে-পড়ার মতো ঘড়ি (ঘণ্টা/মিনিট/সেকেন্ড লেবেলসহ,
 *          সেকেন্ড-বক্স পালস অ্যানিমেশন — Daraz-স্টাইল)
 */
import { useEffect, useState, type ReactElement } from 'react'
import { bnNum } from '@/lib/format'

type Size = 'sm' | 'md' | 'xl'

export function Countdown({ endsAt, className = '', size = 'md' }: { endsAt: string | null; className?: string; size?: Size }) {
  const [now, setNow] = useState<number | null>(null)

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  if (!endsAt) return null
  const end = Date.parse(endsAt)
  if (Number.isNaN(end)) return null
  if (now != null && end <= now) {
    return (
      <span className={`inline-flex items-center gap-1 rounded-full bg-red-100 px-3 py-1 text-xs font-extrabold text-red-600 ${className}`}>
        ⏰ অফার শেষ
      </span>
    )
  }

  const left = Math.max(0, end - (now ?? end))
  const h = Math.floor(left / 3_600_000)
  const m = Math.floor((left % 3_600_000) / 60_000)
  const s = Math.floor((left % 60_000) / 1000)
  const pad = (v: number): string => bnNum(String(v)).padStart(2, '০')

  // ─── ছোট (অফার-পিল) ───
  if (size === 'sm') {
    return (
      <span className={`inline-flex items-center gap-1 font-mono text-[11px] font-bold ${className}`} suppressHydrationWarning>
        <span className="rounded bg-neutral-900/90 px-1.5 py-0.5 text-white">{pad(h)}</span>
        <span>:</span>
        <span className="rounded bg-neutral-900/90 px-1.5 py-0.5 text-white">{pad(m)}</span>
        <span>:</span>
        <span className="rounded bg-red-600 px-1.5 py-0.5 text-white">{pad(s)}</span>
      </span>
    )
  }

  // ─── বড় (ফ্ল্যাশ-সেল হিরো) — বক্সড সংখ্যা + লেবেল + সেকেন্ড-পালস ───
  if (size === 'xl') {
    const box = (v: number, label: string, pulse = false): ReactElement => (
      <span className="flex flex-col items-center gap-1">
        <span
          className={`min-w-[3.2rem] rounded-xl bg-black/35 px-2.5 py-2 text-center font-mono text-3xl font-extrabold leading-none text-white tabular-nums shadow-inner sm:min-w-[4rem] sm:text-4xl ${pulse ? 'animate-pulse' : ''}`}
        >
          {pad(v)}
        </span>
        <span className="text-[10px] font-bold uppercase tracking-wide text-white/90 sm:text-[11px]">{label}</span>
      </span>
    )
    return (
      <span className={`inline-flex items-start gap-2 sm:gap-2.5 ${className}`} suppressHydrationWarning>
        {box(h, 'ঘণ্টা')}
        <span className="pt-1.5 text-3xl font-extrabold text-white/80 sm:pt-2 sm:text-4xl">:</span>
        {box(m, 'মিনিট')}
        <span className="pt-1.5 text-3xl font-extrabold text-white/80 sm:pt-2 sm:text-4xl">:</span>
        {box(s, 'সেকেন্ড', true)}
      </span>
    )
  }

  // ─── মাঝারি (ডিফল্ট — সাইড-কার্ড/হেডার) ───
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-bold ${className}`} suppressHydrationWarning>
      <span className="text-neutral-500">শেষ হবে</span>
      <span className="rounded-md bg-neutral-900 px-2 py-1 font-mono text-white">{pad(h)}</span>
      <span className="text-neutral-400">:</span>
      <span className="rounded-md bg-neutral-900 px-2 py-1 font-mono text-white">{pad(m)}</span>
      <span className="text-neutral-400">:</span>
      <span className="rounded-md bg-red-600 px-2 py-1 font-mono text-white">{pad(s)}</span>
    </span>
  )
}
