/**
 * রিজকো — POST /api/upload/review — ছবি-সহ রিভিউর ছবি ImgBB-তে
 * কাস্টমার-সেফ ভ্যারিয়েন্ট (/api/upload শুধু স্টাফদের):
 *  - যেকোনো লগইন ইউজার ৫MB-পর্যন্ত ছবি দিতে পারবে (ক্লায়েন্ট ১৬০০px কমপ্রেস করে)
 *  - ইউজার-প্রতি ৩০ সেকেন্ডে ৩টি আপলোড (স্প্যাম/খরচ-রোধ)
 *  - রিভিউতে সংযুক্ত হবে শুধু এখান থেকে আসা ImgBB URL — reviews POST এটাই যাচায়
 */
import { AppError, fail, ok, readJson, str } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { rateLimit } from '@/lib/auth/rate-limit'

interface Body {
  imageBase64?: string
  name?: string
}

const MAX_BYTES = 3 * 1024 * 1024 // 3MB — Vercel 4.5MB বডি-লিমিটের নিচে (ক্লায়েন্টে কমপ্রেস হয়)

export const POST = withUser(async ({ req, user }) => {
  try {
    const rl = rateLimit(`review-upload:${user.id}`, 3, 30_000)
    if (!rl.ok) throw new AppError(429, 'RATE_LIMIT', `অনেকগুলো ছবি একসাথে — ${rl.retryAfterSec} সেকেন্ড পরে চেষ্টা করুন`)

    const body = await readJson<Body>(req)
    const imageBase64 = str(body.imageBase64, { field: 'ছবি', min: 100, max: MAX_BYTES + 2000, required: true })!
    const clean = imageBase64.replace(/^data:[^;]+;base64,/, '')
    const bytes = Buffer.from(clean, 'base64')
    if (bytes.length === 0) throw new AppError(400, 'VALIDATION', 'ছবি পড়া যায়নি')
    if (bytes.length > MAX_BYTES) throw new AppError(400, 'VALIDATION', 'ছবি খুব বড় (সর্বোচ্চ 3MB)')

    const key = process.env.IMGBB_API_KEY
    if (!key) throw new AppError(500, 'CONFIG', 'IMGBB_API_KEY সেট নেই')

    const form = new FormData()
    form.append('image', bytes.toString('base64'))
    if (body.name) form.append('name', body.name.slice(0, 60))

    const res = await fetch(`https://api.imgbb.com/1/upload?key=${key}`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(30_000),
    })
    const json = (await res.json()) as { success?: boolean; data?: { url?: string; delete_url?: string; thumb?: { url?: string } } }
    if (!res.ok || !json.success || !json.data?.url) {
      console.error('[rizqo] review ImgBB upload failed:', res.status, JSON.stringify(json).slice(0, 200))
      throw new AppError(502, 'UPLOAD_FAILED', 'ছবি আপলোড ব্যর্থ — আবার চেষ্টা করুন')
    }

    return ok({ url: json.data.url, thumbUrl: json.data.thumb?.url ?? json.data.url, deleteUrl: json.data.delete_url ?? null })
  } catch (e) {
    return fail(e)
  }
})
