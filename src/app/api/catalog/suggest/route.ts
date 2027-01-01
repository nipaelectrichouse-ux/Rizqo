/**
 * রিজকো — /api/catalog/suggest — সার্চ অটোকমপ্লিট (পাবলিক)
 * GET ?q=… → প্রোডাক্ট সাজেশন (৮) + ক্যাটাগরি সাজেশন (৪)
 * ULTRA-SAFE: q-ক্যাপ (৪০ অক্ষর) + রেট-লিমিট (আইপি-প্রতি ৩০ সেকেন্ডে ৩০) —
 * লং-টেইল/অতিরিক্ত টার্মে TiDB-এর সস্তা LIKE-স্ক্যান ডিডিওস আটকায়
 */
import { fail, ok, AppError } from '@/lib/api'
import { searchSuggest } from '@/lib/catalog'
import { rateLimit } from '@/lib/auth/rate-limit'

export async function GET(req: Request): Promise<Response> {
  try {
    const q = new URL(req.url).searchParams.get('q') ?? ''
    if (q.trim().length < 1) throw new AppError(400, 'VALIDATION', 'খোঁজার শব্দ দিন')
    // রেট-লিমিট — বাই-আইপি (লগইন-গেস্ট সবাই); স্বাভাবিক টাইপিংয়ের চেয়ে অনেক উঁচু সীমা
    const ip = (req.headers.get('x-forwarded-for') ?? 'anon').split(',')[0]?.trim() ?? 'anon'
    const rl = rateLimit(`suggest:${ip}`, 30, 30_000)
    if (!rl.ok) throw new AppError(429, 'RATE_LIMIT', 'অনেক দ্রুত খোঁজা হচ্ছে — একটু থামুন')
    // অতি-দীর্ঘ টার্ম ক্যাপ — LIKE-স্ক্যানের বিল সীমিত রাখে (সার্চ পেজ ফুল-টার্ম নিজেই সামলায়)
    const data = await searchSuggest(q.slice(0, 40))
    return ok(data)
  } catch (e) {
    return fail(e)
  }
}
