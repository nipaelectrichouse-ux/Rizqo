'use client'

/**
 * রিজকো — কাউন্টডাউন (ফ্ল্যাশ-ডিল/অফার শেষ হওয়ার টাইমার)
 *
 * size:
 *  - 'sm' — অফার-পিলের ভেতরের কমপ্যাক্ট ঘড়ি
 *  - 'md' — সাইড-কার্ড/হেডারে মাঝারি বক্সড ঘড়ি (ডিফল্ট)
 *  - 'xl' — ফ্ল্যাশ-সেল হিরোর বড়, চোখে-পড়ার মতো ঘড়ি (ঘণ্টা/মিনিট/সেকেন্ড লেবেলসহ,
 *          সেকেন্ড-বক্স পালস অ্যানিমেশন — Daraz-স্টাইল)
 *  - 'hero' — /flash-sale হিরোর সবচেয়ে বড় ঘড়ি — ৪xl/৬xl ফন্টের বক্স, লেবেল,
 *          সাদা রিং-ফ্রেম, সেকেন্ড-বক্স লাল+পালস (ইউজার-কমপ্লেইন: ঘড়ি ছোট ছিল)
 */
import { useSyncExternalStore, type ReactElement } from 'react'
import { bnNum } from '@/lib/format'

type Size = 'sm' | 'md' | 'xl' | 'hero'

// ─── শেয়ার্ড টিকার — সব কাউন্টডাউন একটাই interval শেয়ার করে ───
// আগে প্রতিটা কাউন্টডাউন-ইনস্ট্যান্স নিজের ১s setInterval চালাত — flash-sale পেজে
// ৫+ ইনস্ট্যান্স = ৫+ টাইমার, স্ক্রলের-দূরে থাকলেও কাজ করত (ব্যাটারি/CPU খরচ)।
// এখন useSyncExternalStore — এক গ্লোবাল টিকার; সাবস্ক্রাইবার না থাকলে বন্ধ হয়ে যায়,
// ট্যাব hidden হলে টিক বন্ধ (রি-রেন্ডার শূন্য)।
let tickerListeners = new Set<() => void>()
let tickerNow = Date.now()
let tickerTimer: ReturnType<typeof setInterval> | null = null
function startTicker(): void {
  if (tickerTimer != null) return
  tickerTimer = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return // hidden ট্যাবে টিক নেই — ব্যাটারি-বান্ধব
    tickerNow = Date.now()
    for (const l of tickerListeners) l()
  }, 1000)
}
function stopTicker(): void {
  if (tickerTimer != null && tickerListeners.size === 0) {
    clearInterval(tickerTimer)
    tickerTimer = null
  }
}
function subscribeTicker(cb: () => void): () => void {
  tickerListeners.add(cb)
  startTicker()
  return () => {
    tickerListeners.delete(cb)
    stopTicker()
  }
}
const getTickerNow = (): number => tickerNow

function useSharedNow(): number {
  return useSyncExternalStore(subscribeTicker, getTickerNow, getTickerNow)
}

export function Countdown({ endsAt, className = '', size = 'md' }: { endsAt: string | null; className?: string; size?: Size }) {
  // শেয়ার্ড টিকার — মাউন্ট-সময় থেকেই সঠিক ঘড়ি (zero-flash বাগ ঠিক); SSR স্ন্যাপশটেও
  // Date.now() ফেরত হয় নইলে suppressHydrationWarning ঢেকে দেয়, প্রথম টিকেই সঠিক
  const mounted = useSyncExternalStore(
    (cb) => { cb(); return () => {} },
    () => true,
    () => false,
  )
  const tick = useSharedNow()
  const now = mounted ? tick : Date.now()
  const endMs = endsAt != null && !Number.isNaN(Date.parse(endsAt)) ? Date.parse(endsAt) : null

  if (!endsAt) return null
  const end = Date.parse(endsAt)
  if (Number.isNaN(end)) return null
  if (endMs != null && end <= now) {
    return (
      <span className={`inline-flex items-center gap-1 rounded-full bg-red-100 px-3 py-1 text-xs font-extrabold text-red-600 ${className}`}>
        ⏰ অফার শেষ
      </span>
    )
  }

  const left = Math.max(0, end - now)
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

  // ─── হিরো (flash-sale পেজ) — সবচেয়ে বড়: বক্সড সংখ্যা + লেবেল + সাদা রিং + সেকেন্ড-পালস ───
  if (size === 'hero') {
    const box = (v: number, label: string, pulse = false): ReactElement => (
      <span className="flex flex-col items-center gap-1">
        <span
          className={`min-w-[4.5rem] rounded-xl px-2 py-2 text-center text-4xl font-black leading-none text-white tabular-nums shadow-lg sm:min-w-[5.5rem] sm:text-6xl ${pulse ? 'animate-pulse bg-red-600' : 'bg-black/45'}`}
        >
          {pad(v)}
        </span>
        <span className="text-[10px] font-bold uppercase tracking-widest text-white/90 sm:text-xs">{label}</span>
      </span>
    )
    return (
      <span className={`inline-flex items-start gap-2 rounded-2xl px-3 py-2 ring-1 ring-white/30 sm:gap-2.5 sm:px-4 ${className}`} suppressHydrationWarning>
        {box(h, 'ঘণ্টা')}
        <span className="pt-3 text-3xl font-black text-white/80 sm:pt-4 sm:text-5xl">:</span>
        {box(m, 'মিনিট')}
        <span className="pt-3 text-3xl font-black text-white/80 sm:pt-4 sm:text-5xl">:</span>
        {box(s, 'সেকেন্ড', true)}
      </span>
    )
  }

  // ─── বড় (ফ্ল্যাশ-সেল হিরো) — বক্সড সংখ্যা + লেবেল + সেকেন্ড-পালস ───
  if (size === 'xl') {
    const box = (v: number, label: string, pulse = false): ReactElement => (
      <span className="flex flex-col items-center gap-1">
        <span
          // আর্জেন্সি-রঙ: ঘণ্টা/মিনিট গাঢ় বক্স, সেকেন্ড লাল+পালস — আগে গাঢ়-উপর-গাঢ় পালসে
          // আর্জেন্সি বোঝা যেত না (ইউজার-ফিডব্যাক)
          className={`min-w-[3.2rem] rounded-xl px-2.5 py-2 text-center font-mono text-3xl font-extrabold leading-none text-white tabular-nums shadow-inner ring-1 ring-white/25 sm:min-w-[4rem] sm:text-4xl ${pulse ? 'animate-pulse bg-red-600 ring-red-300' : 'bg-black/60'}`}
        >
          {pad(v)}
        </span>
        <span className="text-[11px] font-bold uppercase tracking-wide text-white/90">{label}</span>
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
