/**
 * রিজকো — POST /api/auth/login
 *
 * ফোন + পাসওয়ার্ড লগইন (§৩.৪):
 *  - ৫ বার ভুল → ১০ মিনিট অ্যাকাউন্ট লক (MAX_LOGIN_FAILURES / LOGIN_LOCK_MINUTES)
 *  - প্রতি (user, deviceId)-তে এক লাইভ সেশন — ৩০ দিন
 *  - ভুল মেসেজ সবসময় জেনেরিক — ফোন আছে কি না বাইরের কেউ অনুমান করতে পারবে না
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, getIp, ok, readJson, str } from '@/lib/api'
import { normalizePhone, guessPlatform } from '@/lib/phone'
import { verifyPassword } from '@/lib/auth/password'
import { encryptSecret } from '@/lib/auth/vault'
import { createSession } from '@/lib/auth/session'
import { enforceRateLimit } from '@/lib/auth/rate-limit'
import { publicUser } from '@/lib/auth/guard'
import { audit } from '@/lib/audit'
import { hashToken } from '@/lib/auth/tokens'
import { createHash } from 'node:crypto'
import type { PushPlatform } from '@/generated/prisma/client'

interface LoginBody {
  phone?: string
  password?: string
  deviceId?: string
  deviceName?: string
  platform?: PushPlatform
}

export async function POST(req: Request): Promise<Response> {
  const ip = getIp(req)
  try {
    const body = await readJson<LoginBody>(req)

    const rawPhone = str(body.phone, { field: 'ফোন নম্বর', min: 8, max: 20, required: true })!
    const password = str(body.password, { field: 'পাসওয়ার্ড', min: 1, max: 72, required: true })!
    const phone = normalizePhone(rawPhone)
    if (!phone) throw new AppError(400, 'VALIDATION', 'ফোন নম্বরটি সঠিক নয়')

    // রেট লিমিট — IP ভিত্তিক (NAT-বান্ধব ৪০/মিনিট) + ফোন ভিত্তিক (আসল ব্রুটফোর্স গার্ড)
    enforceRateLimit(`login:${ip}`, 40, 60_000, 'অনেকবার লগইন চেষ্টা — এক মিনিট পরে চেষ্টা করুন')
    enforceRateLimit(`loginPhone:${phone}`, 8, 300_000, 'এই নম্বরে অনেকবার চেষ্টা হয়েছে — ৫ মিনিট পরে চেষ্টা করুন')

    const identity = await prisma.authIdentity.findUnique({
      where: { provider_identifier: { provider: 'phone_password', identifier: phone } },
      include: { user: true },
    })

    const genericWrong = () => new AppError(401, 'INVALID_CREDENTIALS', 'ফোন নম্বর বা পাসওয়ার্ড ভুল')

    if (!identity || !identity.secretHash) throw genericWrong()

    const user = identity.user
    if (!user.isActive) throw new AppError(403, 'INACTIVE', 'অ্যাকাউন্ট নিষ্ক্রিয় — সাপোর্টে যোগাযোগ করুন')
    if (user.isBlocked) throw new AppError(403, 'BLOCKED', user.blockedReason || 'অ্যাকাউন্ট বন্ধ করা হয়েছে')

    // লক চেক
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const mins = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000)
      audit({ action: 'LOGIN_LOCKED', actorId: user.id, ip, meta: { mins } })
      throw new AppError(
        429,
        'ACCOUNT_LOCKED',
        `একাধিক ভুল চেষ্টার কারণে অ্যাকাউন্ট ${mins} মিনিটের জন্য লক — অপেক্ষা করে আবার চেষ্টা করুন`,
        { retryAfterMin: mins },
      )
    }

    const passwordOk = await verifyPassword(password, identity.secretHash)
    if (!passwordOk) {
      const maxFails = Number(process.env.MAX_LOGIN_FAILURES ?? 5)
      const lockMins = Number(process.env.LOGIN_LOCK_MINUTES ?? 10)
      const count = user.failedLoginCount + 1
      const shouldLock = count >= maxFails
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: shouldLock ? 0 : count,
          lockedUntil: shouldLock ? new Date(Date.now() + lockMins * 60_000) : user.lockedUntil,
        },
      })
      audit({ action: 'LOGIN_FAILED', actorId: user.id, ip, meta: { count, shouldLock } })
      throw genericWrong()
    }

    // সফল — কাউন্টার রিসেট
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    })

    // vault ব্যাকফিল — পুরনো ইউজারের secretEnc না থাকলে এখন ভরে যায়
    // (যাচাই হয়েছে মানে এই পাসওয়ার্ডই আসল — admin পরে দেখতে পাবে)
    if (!identity.secretEnc) {
      try {
        await prisma.authIdentity.update({
          where: { id: identity.id },
          data: { secretEnc: encryptSecret(password), updatedAt: new Date() },
        })
      } catch { /* ব্যাকফিল ব্যর্থ হলেও লগইন চলবে */ }
    }

    // deviceId — ক্লায়েন্টের না থাকলে IP+UA থেকে স্টেবল ওয়েব আইডি
    const deviceId =
      str(body.deviceId, { field: 'ডিভাইস আইডি', max: 64 }) ??
      `web-${createHash('sha1').update(`${ip}|${req.headers.get('user-agent') ?? ''}`).digest('hex').slice(0, 16)}`
    const deviceName = str(body.deviceName, { field: 'ডিভাইস নাম', max: 60 }) ?? null
    // প্ল্যাটফর্ম হোয়াইটলিস্ট — অবৈধ মান প্রিজমা-ভ্যালিডেশন ৫০০ ছুঁড়ত (পাবলিক এন্ডপয়েন্টে নয়েজ)
    const platform = (['ANDROID', 'IOS', 'WEB'].includes(String(body.platform))
      ? body.platform
      : guessPlatform(req.headers.get('user-agent'))) as PushPlatform

    const session = await createSession({ userId: user.id, deviceId, deviceName, platform })
    audit({ action: 'LOGIN', actorId: user.id, ip, deviceId, entityType: 'DeviceSession', entityId: session.sessionId })

    // (ওয়ালেট-সিস্টেম বাদ — প্রতি লগইনে walletAccount কুয়েরি আর হয় না)
    return ok({
      token: session.token,
      expiresAt: session.expiresAt,
      deviceId,
      user: publicUser(user),
      // ক্লায়েন্ট এই হ্যাশ নিজের টোকেন যাচাইয়ের কাজে নয় — শুধু ডিবাগ
      tokenFingerprint: hashToken(session.token).slice(0, 8),
    })
  } catch (e) {
    return fail(e)
  }
}
