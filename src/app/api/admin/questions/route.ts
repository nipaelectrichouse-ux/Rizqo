/**
 * রিজকো — /api/admin/questions — প্রশ্ন-উত্তর মডারেশন (স্টাফ rank ≥ 50)
 * GET   ?q= — সব প্রশ্ন (উত্তরসহ, লুকানো-সতর্ক ব্যাজ)
 * PATCH { id, isActive } — প্রশ্ন লুকাও/চালু।
 *   লুকালে (isActive=false) সেই প্রশ্ন+উত্তর শুধু প্রশ্নকর্তা নিজে দেখবে —
 *   অন্য কাস্টমার ও অতিথি দেখবে না। (রিভিউ মডারেশনের সেইম নিয়ম)
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, readJson, str } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { maskPhone } from '@/lib/phone'

export const GET = withUser(async ({ req }) => {
  try {
    const q = new URL(req.url).searchParams.get('q')?.trim() ?? ''
    const rows = await prisma.productQuestion.findMany({
      where: q ? { question: { contains: q } } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true, question: true, isActive: true, createdAt: true,
        product: { select: { id: true, title: true, slug: true } },
        user: { select: { name: true, phone: true } },
        answers: {
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: {
            id: true, answer: true, createdAt: true,
            user: { select: { name: true, role: true } },
          },
        },
      },
    })
    // স্টাফ-লিস্টে ফোন মাস্কড — mask-ডিজাইনের সাথে সামঞ্জস্য
    return ok({ questions: rows.map((r) => ({ ...r, user: { ...r.user, phone: maskPhone(r.user?.phone ?? '') } })) })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

export const PATCH = withUser(async ({ req, user }) => {
  try {
    const body = await readJson<{ id?: string; isActive?: boolean }>(req)
    const id = str(body.id, { field: 'প্রশ্ন id', max: 40, required: true })!
    if (typeof body.isActive !== 'boolean') throw new AppError(400, 'VALIDATION', 'isActive true/false দিন')
    const row = await prisma.productQuestion.update({
      where: { id },
      data: { isActive: body.isActive, updatedAt: new Date() },
    })
    prisma.auditLog
      .create({
        data: {
          action: body.isActive ? 'QUESTION_UNHIDE' : 'QUESTION_HIDE',
          actorId: user.id,
          entityType: 'ProductQuestion',
          entityId: id,
          createdAt: new Date(),
        },
      })
      .catch(() => {})
    return ok({ question: { id: row.id, isActive: row.isActive } })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })
