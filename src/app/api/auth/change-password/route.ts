/**
 * রিজকো — POST /api/auth/change-password
 * লগইন করা অবস্থায় পাসওয়ার্ড বদল — বর্তমান পাসওয়ার্ড যাচাই বাধ্যতামূলক।
 * অন্য সব ডিভাইসের সেশন revoke (বর্তমান ডিভাইস লগইন থাকে)।
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, getIp, ok, readJson, str } from '@/lib/api'
import { verifyPassword, hashPassword, validatePassword } from '@/lib/auth/password'
import { revokeAllSessions } from '@/lib/auth/session'
import { withUser } from '@/lib/auth/guard'
import { audit } from '@/lib/audit'

interface ChangeBody {
  currentPassword?: string
  newPassword?: string
}

export const POST = withUser(async ({ req, user, sessionId, deviceId }) => {
  try {
    const body = await readJson<ChangeBody>(req)
    const currentPassword = str(body.currentPassword, { field: 'বর্তমান পাসওয়ার্ড', min: 1, max: 72, required: true })!
    const newPassword = str(body.newPassword, { field: 'নতুন পাসওয়ার্ড', min: 8, max: 72, required: true })!
    const pwError = validatePassword(newPassword)
    if (pwError) throw new AppError(400, 'VALIDATION', pwError)
    if (currentPassword === newPassword) {
      throw new AppError(400, 'VALIDATION', 'নতুন পাসওয়ার্ড আগেরটার মতোই — অন্যটা দিন')
    }

    const identity = await prisma.authIdentity.findUnique({
      where: { provider_identifier: { provider: 'phone_password', identifier: user.phone } },
      select: { id: true, secretHash: true },
    })
    if (!identity?.secretHash) throw new AppError(404, 'NOT_FOUND', 'লগইন আইডেন্টিটি পাওয়া যায়নি')

    const okCurrent = await verifyPassword(currentPassword, identity.secretHash)
    if (!okCurrent) throw new AppError(401, 'WRONG_PASSWORD', 'বর্তমান পাসওয়ার্ড ভুল')

    await prisma.authIdentity.update({
      where: { id: identity.id },
      data: { secretHash: await hashPassword(newPassword), updatedAt: new Date() },
    })
    await revokeAllSessions(user.id, sessionId) // অন্য ডিভাইস লগআউট
    audit({ action: 'PASSWORD_CHANGE', actorId: user.id, ip: getIp(req), deviceId })

    return ok({ changed: true })
  } catch (e) {
    return fail(e)
  }
})
