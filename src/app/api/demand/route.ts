/**
 * রিজকো — POST /api/demand — ডিমান্ড কিউ সিগন্যাল (§৫.৭)
 * keyword+categoryId ইচ্ছাকৃত unique নয় — একত্রীকরণ এখানেই (app-layer):
 * OPEN সিগন্যাল থাকলে requestCount++/score+, না হলে নতুন।
 */
import { prisma } from '@/lib/prisma'
import { fail, ok, readJson, str } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { enforceRateLimit } from '@/lib/auth/rate-limit'

interface Body {
  keyword?: string
  categoryId?: string
}

export const POST = withUser(async ({ req, user }) => {
  try {
    enforceRateLimit(`demand:${user.id}`, 30, 3_600_000, 'অনেকবার চাহিদা জানানো হয়েছে — এক ঘণ্টা পরে চেষ্টা করুন')

    const body = await readJson<Body>(req)
    const keyword = str(body.keyword, { field: 'পণ্যের নাম', min: 2, max: 80, required: true })!.trim()
    const keywordNorm = keyword.toLowerCase().replace(/\s+/g, ' ')
    const categoryId = typeof body.categoryId === 'string' && body.categoryId.length > 3 ? body.categoryId : null

    const existing = await prisma.demandSignal.findFirst({
      where: { keywordNorm, categoryId, status: 'OPEN' },
      orderBy: { score: 'desc' },
    })

    const now = new Date()
    if (existing) {
      const sig = await prisma.demandSignal.update({
        where: { id: existing.id },
        data: { requestCount: { increment: 1 }, score: { increment: 1 }, lastSeenAt: now },
      })
      return ok({ signal: sig, aggregated: true })
    }

    const sig = await prisma.demandSignal.create({
      data: {
        id: `dmd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        keyword,
        keywordNorm,
        categoryId,
        requestCount: 1,
        score: 1,
        lastSeenAt: now,
        status: 'OPEN',
      },
    })
    return ok({ signal: sig, aggregated: false }, 201)
  } catch (e) {
    return fail(e)
  }
})
