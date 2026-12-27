/**
 * রিজকো — /api/catalog/reviews — প্রোডাক্ট রিভিউ
 * GET  ?productId=…&page=1 — পাবলিক: রিভিউ তালিকা + স্টার সামারি
 * POST { productId, rating, title?, comment? } — লগইন: রিভিউ দেওয়া/আপডেট
 *   (এক ইউজার-প্রোডাক্টে একটিই — আবার দিলে আপডেট হয়; কেনা থাকলে
 *    "ভেরিফায়েড ক্রয়" ব্যাজ সার্ভার নিজে বসায়)
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, readJson } from '@/lib/api'
import { withUser, getUserOptional } from '@/lib/auth/guard'
import { productReviews, hasVerifiedPurchase } from '@/lib/catalog'

export async function GET(req: Request): Promise<Response> {
  try {
    const url = new URL(req.url)
    const productId = url.searchParams.get('productId')?.trim() ?? ''
    const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1)
    if (!productId) throw new AppError(400, 'VALIDATION', 'productId দরকার')
    // লগইন থাকলে নিজের লুকানো রিভিউও দেখা যাবে (শুধু লেখক নিজে)
    const viewer = await getUserOptional(req)
    const data = await productReviews(productId, page, 10, viewer?.id)
    return ok({ ...data, page })
  } catch (e) {
    return fail(e)
  }
}

interface ReviewBody {
  productId?: string
  rating?: number
  title?: string
  comment?: string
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
    if (!comment && !title) throw new AppError(400, 'VALIDATION', 'অন্তত একটি মন্তব্য লিখুন')

    const product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true, isActive: true } })
    if (!product || !product.isActive) throw new AppError(404, 'NOT_FOUND', 'প্রোডাক্ট পাওয়া যায়নি')

    const verified = await hasVerifiedPurchase(user.id, productId)
    const now = new Date()

    const existing = await prisma.review.findUnique({
      where: { productId_userId: { productId, userId: user.id } },
      select: { id: true },
    })

    const row = existing
      ? await prisma.review.update({
          where: { id: existing.id },
          data: { rating, title, comment, isVerifiedPurchase: verified, updatedAt: now },
        })
      : await prisma.review.create({
          data: {
            productId,
            userId: user.id,
            rating,
            title,
            comment,
            isVerifiedPurchase: verified,
            createdAt: now,
            updatedAt: now,
          },
        })

    const summary = await productReviews(productId)
    return ok({ review: { id: row.id, rating: row.rating }, ...summary, updated: Boolean(existing) })
  } catch (e) {
    return fail(e)
  }
})
