'use client'

/**
 * রিজকো — ক্লায়েন্ট-সাইড আপেক্ষিক সময় (সার্ভার প্রিরেন্ডারে Date.now() অস্থির —
 * তাই সময় ব্রাউজারে রেন্ডার হয়)
 */
import { bnTime } from '@/lib/format'

export function BnTime({ iso, className = '' }: { iso: string | null | undefined; className?: string }) {
  return <span className={className}>{bnTime(iso)}</span>
}
