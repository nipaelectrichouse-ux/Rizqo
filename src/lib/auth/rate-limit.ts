/**
 * রিজকো — ইন-মেমরি রেট লিমিটার (§৩.৪ ব্রুটফোর্স রোধ)
 *
 * সিঙ্গেল-ইনস্ট্যান্স ডেভে যথেষ্ট; Vercel-এ প্রতি লাম্বডা আলাদা মেমরি — Phase 8
 * (প্রোডাকশন হার্ডেনিং) এ Upstash Redis-এ সরানো হবে। ততদিন এটা সসীম ক্ষতি:
 * প্রতি ইনস্ট্যান্সেই লিমিট কাজ করে।
 *
 * বাকেট: "login:{ip}" | "loginPhone:{phone}" | "register:{ip}" | "reset:{ip}" …
 */
import { AppError } from '@/lib/api'

interface Bucket {
  count: number
  resetAt: number
}

const buckets = new Map<string, Bucket>()
const MAX_BUCKETS = 10_000

function prune(): void {
  const now = Date.now()
  for (const [k, v] of buckets) {
    if (v.resetAt <= now) buckets.delete(k)
  }
}

export interface RateLimitResult {
  ok: boolean
  retryAfterSec: number
  remaining: number
}

export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now()
  if (buckets.size > MAX_BUCKETS) prune()

  const b = buckets.get(key)
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return { ok: true, retryAfterSec: 0, remaining: limit - 1 }
  }
  if (b.count >= limit) {
    return { ok: false, retryAfterSec: Math.ceil((b.resetAt - now) / 1000), remaining: 0 }
  }
  b.count += 1
  return { ok: true, retryAfterSec: 0, remaining: limit - b.count }
}

/** ভুল হলে AppError(429) ছুঁড়ে দেয় */
export function enforceRateLimit(key: string, limit: number, windowMs: number, message?: string): void {
  const r = rateLimit(key, limit, windowMs)
  if (!r.ok) {
    throw new AppError(
      429,
      'RATE_LIMITED',
      message ?? `অনেকবার চেষ্টা হয়েছে — ${r.retryAfterSec >= 60 ? Math.ceil(r.retryAfterSec / 60) + ' মিনিট' : r.retryAfterSec + ' সেকেন্ড'} পরে আবার চেষ্টা করুন`,
      { retryAfterSec: r.retryAfterSec },
    )
  }
}
