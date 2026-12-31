/**
 * রিজকো — /api/admin/reviews (স্টাফ rank≥50) — রিভিউ মডারেশন
 * GET   ?q= — সব রিভিউ (প্রোডাক্ট + ইউজারসহ)
 * PATCH { id, isActive } — রিভিউ চালু/বন্ধ (মডারেশন)
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, readJson, str } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { revalidateCatalog } from '@/lib/revalidate-catalog'
import { maskPhone } from '@/lib/phone'

export const GET = withUser(async ({ req }) => {
  try {
    const q = new URL(req.url).searchParams.get('q')?.trim() ?? ''
    const rows = await prisma.review.findMany({
      where: q ? { product: { title: { contains: q } } } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true, rating: true, title: true, comment: true, imagesJson: true, isVerifiedPurchase: true,
        isActive: true, createdAt: true,
        product: { select: { id: true, title: true, slug: true } },
        user: { select: { name: true, phone: true } },
      },
    })
    // স্টাফ-লিস্টে ফোন মাস্কড — mask-ডিজাইনের সাথে সামঞ্জস্য (আগে পূর্ণ নম্বর চলে যেত)
    return ok({ reviews: rows.map((r) => ({ ...r, user: { ...r.user, phone: maskPhone(r.user?.phone ?? '') } })) })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

export const PATCH = withUser(async ({ req, user }) => {
  try {
    const body = await readJson<{ id?: string; isActive?: boolean }>(req)
    const id = str(body.id, { field: 'রিভিউ id', max: 40, required: true })!
    if (typeof body.isActive !== 'boolean') throw new AppError(400, 'VALIDATION', 'isActive true/false দিন')
    const row = await prisma.review.update({
      where: { id },
      data: { isActive: body.isActive, updatedAt: new Date() },
    })
    prisma.auditLog
      .create({ data: { action: body.isActive ? 'REVIEW_APPROVE' : 'REVIEW_HIDE', actorId: user.id, entityType: 'Review', entityId: id, createdAt: new Date() } })
      .catch(() => {})
    revalidateCatalog() // রেটিং-সামারি ক্যাশ ফ্রেশ
    return ok({ review: { id: row.id, isActive: row.isActive } })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })
