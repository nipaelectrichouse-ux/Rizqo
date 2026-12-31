/**
 * রিজকো — POST /api/upload — ইমেজ ImgBB-তে (স্পেক §৬: ক্লায়েন্ট কম্প্রেস →
 * /api/upload → ImgBB)। শুধু স্টাফ (প্রোডাক্ট ছবি) — কাস্টমার আপলোড Phase 8।
 */
import { AppError, fail, ok, readJson, str } from '@/lib/api'
import { withUser, isStaff } from '@/lib/auth/guard'

interface Body {
  imageBase64?: string
  name?: string
}

// Vercel-এর ফাংশন-বডি লিমিট 4.5MB — 10MB ছবি প্রোডাকশনে 413 খেত (ক্লায়েন্ট কমপ্রেস করে পাঠায়)
const MAX_BYTES = 3 * 1024 * 1024 // 3MB

export const POST = withUser(async ({ req, user }) => {
  try {
    if (!isStaff(user.role)) throw new AppError(403, 'FORBIDDEN', 'ছবি আপলোড শুধু স্টাফদের জন্য')

    const body = await readJson<Body>(req)
    const imageBase64 = str(body.imageBase64, { field: 'ছবি', min: 100, max: MAX_BYTES + 2000, required: true })!
    const clean = imageBase64.replace(/^data:[^;]+;base64,/, '')
    const bytes = Buffer.from(clean, 'base64')
    if (bytes.length === 0) throw new AppError(400, 'VALIDATION', 'ছবি পড়া যায়নি')
    if (bytes.length > MAX_BYTES) throw new AppError(400, 'VALIDATION', 'ছবি খুব বড় (সর্বোচ্চ 3MB — ক্লায়েন্ট অটো-কমপ্রেস করে)')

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
      console.error('[rizqo] ImgBB upload failed:', res.status, JSON.stringify(json).slice(0, 200))
      throw new AppError(502, 'UPLOAD_FAILED', 'ছবি আপলোড ব্যর্থ — আবার চেষ্টা করুন')
    }

    return ok({ url: json.data.url, thumbUrl: json.data.thumb?.url ?? json.data.url, deleteUrl: json.data.delete_url ?? null })
  } catch (e) {
    return fail(e)
  }
})
