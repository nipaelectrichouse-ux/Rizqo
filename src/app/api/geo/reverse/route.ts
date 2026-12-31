/**
 * রিজকো — GET /api/geo/reverse?lat=…&lng=… — রিভার্স-জিওকোড সার্ভার-প্রক্সি
 *
 * কেন সার্ভার-প্রক্সি: সব কাস্টমার একই NAT-এর পেছনে থাকলে (দোকান/অফিস WiFi)
 * Nominatim-এর per-IP লিমিট (১ req/s) একসাথেই 403 দেয় — ক্লায়েন্ট থেকে সরাসরি
 * ডাকলে অটো-ঠিকানা চিরকাল ভেঙে যেত। সার্ভার থেকে ডাকলে (১) পুরো সাইটের জন্য
 * এক throttle, (২) সঠিক User-Agent, (৩) 60s এজ-ক্যাশ — একই পিনের ঠিকানা
 * বারবার আনতে হয় না।
 */
import { AppError, fail, ok, getIp } from '@/lib/api'
import { enforceRateLimit } from '@/lib/auth/rate-limit'

export async function GET(req: Request): Promise<Response> {
  try {
    enforceRateLimit(`geo:${getIp(req)}`, 30, 60_000, 'খুব দ্রুত ঠিকানা-সার্চ — একটু অপেক্ষা করুন')
    const url = new URL(req.url)
    const lat = Number(url.searchParams.get('lat'))
    const lng = Number(url.searchParams.get('lng'))
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new AppError(400, 'VALIDATION', 'lat/lng দরকার')
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) throw new AppError(400, 'VALIDATION', 'lat/lng অবৈধ')

    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=bn,en`,
      {
        headers: { Accept: 'application/json', 'User-Agent': 'RizqoBD/1.0 (ecommerce address picker)' },
        signal: AbortSignal.timeout(8_000),
        next: { revalidate: 60 },
      },
    )
    const j = (await res.json()) as { display_name?: string; name?: string; error?: string }
    if (!res.ok) throw new AppError(502, 'GEO_FAILED', 'ঠিকানা সার্ভিস এখন ব্যস্ত')
    return ok({ address: j.display_name ?? j.name ?? null })
  } catch (e) {
    return fail(e)
  }
}
