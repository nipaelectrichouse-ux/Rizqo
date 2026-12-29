/**
 * রিজকো — /api/catalog/questions/answer — স্টাফ/অ্যাডমিনের উত্তর (rank ≥ 50)
 * POST { questionId, answer } — প্রশ্নে উত্তর যোগ হয়; কাস্টমার পেজে তাৎক্ষণিক দেখে।
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, readJson } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'

interface AnswerBody {
  questionId?: string
  answer?: string
}

export const POST = withUser(async ({ req, user }) => {
  try {
    const body = await readJson<AnswerBody>(req)
    const questionId = typeof body.questionId === 'string' ? body.questionId.trim() : ''
    const answer = typeof body.answer === 'string' ? body.answer.trim().slice(0, 2000) : ''
    if (!questionId) throw new AppError(400, 'VALIDATION', 'questionId দরকার')
    if (answer.length < 1) throw new AppError(400, 'VALIDATION', 'উত্তর লিখুন')

    const q = await prisma.productQuestion.findUnique({
      where: { id: questionId },
      select: { id: true, isActive: true, productId: true, userId: true, product: { select: { slug: true } } },
    })
    if (!q) throw new AppError(404, 'NOT_FOUND', 'প্রশ্নটি পাওয়া যায়নি')

    const row = await prisma.productAnswer.create({
      data: { questionId, userId: user.id, answer, createdAt: new Date() },
    })

    // প্রশ্নকর্তাকে পুশ নোটিফিকেশন (থাকলে) — "আপনার প্রশ্নের উত্তর এসেছে"
    // deepLink সরাসরি পণ্য-পেজের Q&A তে (আগে /orders যেত — উত্তর খুঁজতে ঘুরতে হত)
    if (q.userId !== user.id) {
      try {
        const { sendFcmToUser } = await import('@/lib/push/fcm')
        const link = q.product?.slug ? `/product/${q.product.slug}#questions` : '/orders'
        void sendFcmToUser(q.userId, 'আপনার প্রশ্নের উত্তর এসেছে ✔', answer.slice(0, 120), { deepLink: link })
      } catch { /* পুশ ঐচ্ছিক */ }
    }

    return ok({ id: row.id }, 201)
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })
