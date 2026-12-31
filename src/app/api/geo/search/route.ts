/**
 * রিজকো — GET /api/geo/search?q=… — ঠিকানা-সার্চ সার্ভার-প্রক্সি (Nominatim)
 * বাংলাদেশ-লকড viewbox + countrycodes; 60s এজ-ক্যাশ — জনপ্রিয় সার্চ দ্রুত ফেরত আসে।
 */
import { AppError, fail, ok, getIp } from '@/lib/api'
import { enforceRateLimit } from '@/lib/auth/rate-limit'

export async function GET(req: Request): Promise<Response> {
  try {
    // পাবলিক প্রক্সি — আন-লিমিটেড দিলে কেউ চাপ দিয়ে সাইটের Nominatim-আইডেন্টিটি ব্যান করাতে পারত
    enforceRateLimit(`geo:${getIp(req)}`, 30, 60_000, 'খুব দ্রুত ঠিকানা-সার্চ — একটু অপেক্ষা করুন')
    const url = new URL(req.url)
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 120)
    if (!q) throw new AppError(400, 'VALIDATION', 'q দরকার')

    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(q)}&countrycodes=bd&viewbox=88.0,26.7,92.7,20.5&limit=6&accept-language=bn,en`,
      {
        headers: { Accept: 'application/json', 'User-Agent': 'RizqoBD/1.0 (ecommerce address picker)' },
        signal: AbortSignal.timeout(8_000),
        next: { revalidate: 60 },
      },
    )
    const j = (await res.json()) as { display_name?: string; lat?: string; lon?: string }[]
    if (!res.ok || !Array.isArray(j)) throw new AppError(502, 'GEO_FAILED', 'সার্চ সার্ভিস এখন ব্যস্ত')
    return ok({ rows: j.map((r) => ({ display_name: r.display_name ?? '', lat: r.lat ?? '', lon: r.lon ?? '' })) })
  } catch (e) {
    return fail(e)
  }
}
