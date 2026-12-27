/**
 * রিজকো — POST /api/auth/password-reset (§৩.৫)
 *
 * সিকিউরিটি প্রশ্নের উত্তর মিলিয়ে পাসওয়ার্ড রিসেট — OTP নেই।
 * সুরক্ষা: উত্তর দুর্বল হতে পারে, তাই ব্রুটফোর্স রোধে দ্বৈত রেট-লিমিট
 * (IP ৫/ঘণ্টা + ফোন ৫/ঘণ্টা)। সফল হলে সব সেশন revoke — চুরি হওয়া ডিভাইসও
 * লগআউট হয়ে যায়।
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, getIp, ok, readJson, str } from '@/lib/api'
import { normalizePhone } from '@/lib/phone'
import { validatePassword, verifyAnswer } from '@/lib/auth/password'
import { setIdentitySecret } from '@/lib/auth/vault'
import { revokeAllSessions } from '@/lib/auth/session'
import { enforceRateLimit } from '@/lib/auth/rate-limit'
import { audit } from '@/lib/audit'

interface ResetBody {
  phone?: string
  answers?: { id?: string; answer?: string }[]
  newPassword?: string
}

export async function POST(req: Request): Promise<Response> {
  const ip = getIp(req)
  try {
    const body = await readJson<ResetBody>(req)
    const rawPhone = str(body.phone, { field: 'ফোন নম্বর', min: 8, max: 20, required: true })!
    const phone = normalizePhone(rawPhone)
    if (!phone) throw new AppError(400, 'VALIDATION', 'ফোন নম্বর সঠিক নয়')

    enforceRateLimit(`reset:${ip}`, 10, 3_600_000, 'অনেকবার চেষ্টা — এক ঘণ্টা পরে চেষ্টা করুন')
    enforceRateLimit(`resetPhone:${phone}`, 5, 3_600_000, 'এই নম্বরের জন্য অনেকবার চেষ্টা — এক ঘণ্টা পরে চেষ্টা করুন')

    const newPassword = str(body.newPassword, { field: 'নতুন পাসওয়ার্ড', min: 8, max: 72, required: true })!
    const pwError = validatePassword(newPassword)
    if (pwError) throw new AppError(400, 'VALIDATION', pwError)
    if (!Array.isArray(body.answers) || body.answers.length === 0) {
      throw new AppError(400, 'VALIDATION', 'প্রশ্নের উত্তর দিন')
    }

    const user = await prisma.user.findUnique({ where: { phone }, select: { id: true } })
    const questions = user
      ? await prisma.securityQuestion.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } })
      : []

    // নাম-ধারী ইউজার/প্রশ্ন নেই → একই জেনেরিক ভুল (ইনুমেরেশন রোধ)
    const genericFail = () =>
      new AppError(400, 'RESET_FAILED', 'উত্তর মিলেনি, অথবা এই অ্যাকাউন্টে প্রশ্ন সেট করা নেই')

    if (!user || questions.length === 0) throw genericFail()
    if (body.answers.length !== questions.length) throw genericFail()

    // উত্তর ম্যাচ: id দিয়ে, না পেলে অর্ডার অনুযায়ী
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i]
      const ans = body.answers.find((a) => a.id && a.id === q.id) ?? body.answers[i]
      const answer = str(ans?.answer, { field: 'উত্তর', min: 1, max: 120, required: true })!
      const okAns = await verifyAnswer(answer, q.answerHash)
      if (!okAns) {
        audit({ action: 'PASSWORD_RESET_FAILED', actorId: user.id, ip, meta: { questionIndex: i } })
        throw genericFail()
      }
    }

    // সফল — পাসওয়ার্ড বদল (bcrypt + vault কপি) + সব সেশন মৃত্যুদণ্ড + লক রিসেট
    const resetIdentity = await prisma.authIdentity.findUnique({
      where: { provider_identifier: { provider: 'phone_password', identifier: phone } },
      select: { id: true },
    })
    if (!resetIdentity) throw genericFail()
    await setIdentitySecret(resetIdentity.id, newPassword)
    await revokeAllSessions(user.id)
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null },
    })
    audit({ action: 'PASSWORD_RESET', actorId: user.id, ip })

    return ok({ reset: true })
  } catch (e) {
    return fail(e)
  }
}
