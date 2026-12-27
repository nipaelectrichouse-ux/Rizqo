/**
 * রিজকো — /api/catalog/questions — Daraz-স্টাইল প্রশ্ন-উত্তর
 * GET  ?productId=… — পাবলিক: দৃশ্যমান প্রশ্ন + উত্তর। লগইন থাকলে নিজের
 *                     লুকানো প্রশ্নও দেখা যাবে (isActive=false, শুধু লেখক)।
 * POST { productId, question } — লগইন কাস্টমার প্রশ্ন করবে (স্টাফও পারবে)।
 * উত্তর /api/catalog/questions/answer-এ (স্টাফ র‍্যাঙ্ক ≥ 50)।
 * মডারেশন /api/admin/questions (PATCH isActive) — লুকালে শুধু প্রশ্নকর্তা দেখবে।
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, readJson } from '@/lib/api'
import { withUser, getUserOptional } from '@/lib/auth/guard'
import { productQuestions } from '@/lib/catalog'

export async function GET(req: Request): Promise<Response> {
  try {
    const url = new URL(req.url)
    const productId = url.searchParams.get('productId')?.trim() ?? ''
    if (!productId) throw new AppError(400, 'VALIDATION', 'productId দরকার')
    const viewer = await getUserOptional(req)
    const questions = await productQuestions(productId, viewer?.id)
    return ok({ questions, myView: viewer?.id ?? null })
  } catch (e) {
    return fail(e)
  }
}

interface QuestionBody {
  productId?: string
  question?: string
}

export const POST = withUser(async ({ req, user }) => {
  try {
    const body = await readJson<QuestionBody>(req)
    const productId = typeof body.productId === 'string' ? body.productId.trim() : ''
    const question = typeof body.question === 'string' ? body.question.trim().slice(0, 1000) : ''
    if (!productId) throw new AppError(400, 'VALIDATION', 'productId দরকার')
    if (question.length < 3) throw new AppError(400, 'VALIDATION', 'প্রশ্ন অন্তত ৩ অক্ষরের লিখুন')

    const product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true, isActive: true } })
    if (!product || !product.isActive) throw new AppError(404, 'NOT_FOUND', 'প্রোডাক্ট পাওয়া যায়নি')

    // স্প্যাম রোধ — এক ইউজার ৬০ সেকেন্ডে ১ প্রশ্ন
    const recent = await prisma.productQuestion.count({
      where: { userId: user.id, createdAt: { gte: new Date(Date.now() - 60_000) } },
    })
    if (recent >= 1) throw new AppError(429, 'RATE_LIMIT', 'একটু অপেক্ষা করুন — মুহূর্ত পরপর প্রশ্ন করা যাবে না')

    const row = await prisma.productQuestion.create({
      data: { productId, userId: user.id, question, createdAt: new Date(), updatedAt: new Date() },
    })
    const questions = await productQuestions(productId, user.id)
    return ok({ id: row.id, questions }, 201)
  } catch (e) {
    return fail(e)
  }
})
