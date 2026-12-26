/**
 * রিজকো — /api/auth/security-questions (§৩.৫ — OTP-বিহীন পাসওয়ার্ড রিসেট)
 *
 * GET  ?phone=01…  → প্রশ্নগুলোর টেক্সট (উত্তর কখনো নয়) — পাবলিক, রেট-লিমিটেড
 *                    নোট: নাম-ধারী ইউজার না থাকলেও একই শেপ ({questions: []})
 *                    দেয় — অ্যাকাউন্ট আছে কি না ফাঁস হয় না।
 * POST            → লগইন করা ইউজার প্রশ্ন সেট/বদল (১-২টি)
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, getIp, ok, readJson, str } from '@/lib/api'
import { normalizePhone } from '@/lib/phone'
import { enforceRateLimit } from '@/lib/auth/rate-limit'
import { withUser } from '@/lib/auth/guard'
import { hashAnswer } from '@/lib/auth/password'
import { audit } from '@/lib/audit'

// GET — প্রশ্ন লিস্ট (রিসেট ফর্ম রেন্ডারের জন্য)
export async function GET(req: Request): Promise<Response> {
  try {
    const ip = getIp(req)
    enforceRateLimit(`secq:${ip}`, 30, 60_000, 'অনেকবার চেষ্টা — এক মিনিট পরে চেষ্টা করুন')

    const url = new URL(req.url)
    const phone = normalizePhone(url.searchParams.get('phone') ?? '')
    if (!phone) return ok({ questions: [] })

    const user = await prisma.user.findUnique({ where: { phone }, select: { id: true } })
    if (!user) return ok({ questions: [] })

    const questions = await prisma.securityQuestion.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'asc' },
      select: { id: true, question: true },
    })
    return ok({ questions })
  } catch (e) {
    return fail(e)
  }
}

interface SecQuestionInput {
  question?: string
  answer?: string
}

// POST — প্রশ্ন সেট/বদল (লগইন প্রয়োজন)
export const POST = withUser(async ({ req, user, deviceId }) => {
  try {
    const body = await readJson<{ questions?: SecQuestionInput[] }>(req)
    const input = body.questions
    if (!Array.isArray(input) || input.length < 1 || input.length > 2) {
      throw new AppError(400, 'VALIDATION', '১ বা ২টি প্রশ্ন-উত্তর দিন')
    }

    const rows: { question: string; answerHash: string }[] = []
    for (const q of input) {
      const question = str(q.question, { field: 'প্রশ্ন', min: 3, max: 120, required: true })!.trim()
      const answer = str(q.answer, { field: 'উত্তর', min: 1, max: 120, required: true })!
      rows.push({ question, answerHash: await hashAnswer(answer) })
    }
    // দুটি প্রশ্ন একই হলে নিষিদ্ধ
    if (rows.length === 2 && rows[0].question.trim().toLowerCase() === rows[1].question.trim().toLowerCase()) {
      throw new AppError(400, 'VALIDATION', 'দুটি প্রশ্ন একই হতে পারবে না')
    }

    await prisma.securityQuestion.deleteMany({ where: { userId: user.id } })
    await prisma.securityQuestion.createMany({
      data: rows.map((r) => ({ userId: user.id, question: r.question, answerHash: r.answerHash })),
    })

    audit({ action: 'SECURITY_QUESTIONS_SET', actorId: user.id, deviceId, meta: { count: rows.length } })
    return ok({ count: rows.length })
  } catch (e) {
    return fail(e)
  }
})
