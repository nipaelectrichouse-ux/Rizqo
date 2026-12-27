'use client'

/**
 * রিজকো — কাউন্টডাউন (ফ্ল্যাশ-ডিল/অফার শেষ হওয়ার টাইমার)
 */
import { useEffect, useState } from 'react'
import { bnNum } from '@/lib/format'

export function Countdown({ endsAt, className = '' }: { endsAt: string | null; className?: string }) {
  const [now, setNow] = useState<number | null>(null)

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  if (!endsAt) return null
  const end = Date.parse(endsAt)
  if (Number.isNaN(end)) return null
  if (now != null && end <= now) return <span className={`text-xs font-semibold text-red-600 ${className}`}>অফার শেষ</span>

  const left = Math.max(0, end - (now ?? end))
  const h = Math.floor(left / 3_600_000)
  const m = Math.floor((left % 3_600_000) / 60_000)
  const s = Math.floor((left % 60_000) / 1000)

  return (
    <span className={`inline-flex items-center gap-1 text-xs font-bold ${className}`} suppressHydrationWarning>
      <span className="text-neutral-500">শেষ হবে</span>
      <span className="rounded bg-neutral-900 px-1.5 py-0.5 font-mono text-white">{bnNum(String(h)).padStart(2, '০')}</span>
      <span>:</span>
      <span className="rounded bg-neutral-900 px-1.5 py-0.5 font-mono text-white">{bnNum(String(m)).padStart(2, '০')}</span>
      <span>:</span>
      <span className="rounded bg-neutral-900 px-1.5 py-0.5 font-mono text-white">{bnNum(String(s)).padStart(2, '০')}</span>
    </span>
  )
}
