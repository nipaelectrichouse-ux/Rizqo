/**
 * রিজকো — /api/catalog/reviews — প্রোডাক্ট রিভিউ (ছবি-সহ)
 * GET  ?productId=…&page=1 — পাবলিক: রিভিউ তালিকা + স্টার সামারি + `mine` (নিজের রিভিউ আছে কি না)
 * POST { productId, rating, title?, comment?, images? } — লগইন: রিভিউ দেওয়া/আপডেট
 *   (এক ইউজার-প্রোডাক্টে একটিই — আবার দিলে আপডেট হয়; কেনা থাকলে
 *    "ভেরিফায়েড ক্রয়" ব্যাজ সার্ভার নিজে বসায়)
 *   images: ImgBB URL array (≤৫) — ছবি প্রথমে /api/upload/review দিয়ে উঠতে হয়
 *   স্প্যাম-রোধ: নতুন রিভিউ ইউজার-প্রতি ৬০ সেকেন্ডে ১টি — এডিট লিমিটের বাইরে (দ্রুত এডিট আটকায় না)
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, readJson } from '@/lib/api'
import { withUser, getUserOptional } from '@/lib/auth/guard'
import { rateLimit } from '@/lib/auth/rate-limit'
import { revalidateCatalog } from '@/lib/revalidate-catalog'
import { productReviews, hasVerifiedPurchase, parseReviewImages } from '@/lib/catalog'

export async function GET(req: Request): Promise<Response> {
  try {
    const url = new URL(req.url)
    const productId = url.searchParams.get('productId')?.trim() ?? ''
    const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1)
    if (!productId) throw new AppError(400, 'VALIDATION', 'productId দরকার')
    // লগইন থাকলে নিজের লুকানো রিভিউও দেখা যাবে (শুধু লেখক নিজে)
    const viewer = await getUserOptional(req)
    const data = await productReviews(productId, page, 10, viewer?.id)
    // `mine` — আগে ক্লায়েন্ট authorName মিলিয়ে বোঝাত (মাস্কড/ট্রিম-নামে ব্যর্থ হত);
    // এখন সার্ভারই বলে দেয় — "আমার রিভিউ এডিট করুন" বাটন সঠিকভাবে আসে
    let mine = false
    if (viewer) {
      const myRow = await prisma.review.findUnique({
        where: { productId_userId: { productId, userId: viewer.id } },
        select: { id: true },
      })
      mine = Boolean(myRow)
    }
    return ok({ ...data, page, mine })
  } catch (e) {
    return fail(e)
  }
}

interface ReviewBody {
  productId?: string
  rating?: number
  title?: string
  comment?: string
  images?: unknown
}

export const POST = withUser(async ({ req, user }) => {
  try {
    const body = await readJson<ReviewBody>(req)
    const productId = typeof body.productId === 'string' ? body.productId.trim() : ''
    const rating = Math.trunc(Number(body.rating))
    if (!productId) throw new AppError(400, 'VALIDATION', 'productId দরকার')
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      throw new AppError(400, 'VALIDATION', 'রেটিং ১-৫ স্টার হতে হবে')
    }
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : null
    const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, 2000) : null
    // ছবি — শুধু ImgBB-হোস্টেড URL (/api/upload/review থেকে আসে), ≤৫টি
    const images = parseReviewImages(body.images)
    // ছবি-ও-কমেন্ট-দুটোই-নেই হলে আটকায় — ছবি-শুধু রিভিউ বৈধ (UI-র প্রমিসের সাথে মিল)
    if (!comment && !title && images.length === 0) throw new AppError(400, 'VALIDATION', 'অন্তত একটি মন্তব্য লিখুন বা ছবি দিন')
    if (Array.isArray(body.images) && body.images.length > 0 && images.length === 0) {
      throw new AppError(400, 'VALIDATION', 'ছবির URL অবৈধ — আবার আপলোড করুন')
    }
    const imagesJson = images.length ? (JSON.stringify(images) as never) : null

    const product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true, isActive: true } })
    if (!product || !product.isActive) throw new AppError(404, 'NOT_FOUND', 'প্রোডাক্ট পাওয়া যায়নি')

    const verified = await hasVerifiedPurchase(user.id, productId)
    const now = new Date()

    const existing = await prisma.review.findUnique({
      where: { productId_userId: { productId, userId: user.id } },
      select: { id: true },
    })

    // স্প্যাম-রোধ — ইউজার-প্রতি ৬০ সেকেন্ডে ১টি, শুধু নতুন রিভিউয়ে;
    // এডিট (existing রো থাকলে) লিমিটের বাইরে — নইলে রিভিউ দেওয়ার পরপরই এডিট করতে 429 খেতে হত
    if (!existing) {
      const rl = rateLimit(`review:${user.id}`, 1, 60_000)
      if (!rl.ok) throw new AppError(429, 'RATE_LIMIT', `একটু থামুন — ${rl.retryAfterSec} সেকেন্ড পরে আবার রিভিউ দিতে পারবেন`)
    }

    const row = existing
      ? await prisma.review.update({
          where: { id: existing.id },
          data: { rating, title, comment, imagesJson, isVerifiedPurchase: verified, updatedAt: now },
        })
      : await prisma.review.create({
          data: {
            productId,
            userId: user.id,
            rating,
            title,
            comment,
            imagesJson,
            isVerifiedPurchase: verified,
            createdAt: now,
            updatedAt: now,
          },
        })

    // ক্যাশ-ইনভ্যালিডেশন — আগে ছিল না: হোম/প্রোডাক্ট পেজের হেডার-রেটিং ৫-৩০ মিনিট
    // পুরনো থেকে যেত, "রিভিউ দিলাম কিন্তু স্টার বদলায়নি" ভুল তৈরি হত
    void revalidateCatalog()

    // রেসপন্সে ভিউয়ার-সচেতন তালিকা — নিজের লুকানো রিভিউও সাথে সাথে দেখা যাবে
    // (আগে viewerId ছাড়া আসত → লুকানো রিভিউ 'হারিয়ে গেছে' মনে হত)
    const summary = await productReviews(productId, 1, 10, user.id)
    const myRow = { id: row.id }
    return ok({ review: { id: myRow.id, rating: row.rating }, ...summary, mine: true, updated: Boolean(existing) })
  } catch (e) {
    return fail(e)
  }
})
