/**
 * রিজকো — POST /api/auth/register
 *
 * ফোন + পাসওয়ার্ড রেজিস্ট্রেশন (OTP নেই — §৩.১)। এক ইন্টার‍্যাক্টিভ ট্রানজেকশনে:
 *   User + AuthIdentity(bcrypt) + WalletAccount + WELCOME_GIFT WalletTxn
 *   + (ঐচ্ছিক) Referral PENDING + Zone যাচাই
 *
 * সাড়ে চার ফিল্ড: name, phone, password, deviceId (deviceId না থাকলে সার্ভার
 * বানিয়ে দেয় — ক্লায়েন্ট সেটাই স্থায়ীভাবে রাখবে)।
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, getIp, ok, readJson, str } from '@/lib/api'
import { normalizePhone, guessPlatform } from '@/lib/phone'
import { validatePassword, hashPassword } from '@/lib/auth/password'
import { encryptSecret } from '@/lib/auth/vault'
import { createSession } from '@/lib/auth/session'
import { enforceRateLimit } from '@/lib/auth/rate-limit'
import { publicUser } from '@/lib/auth/guard'
import { audit } from '@/lib/audit'
import { newId, newReferralCode } from '@/lib/id'
import { getGrowth } from '@/lib/growth'
import type { PushPlatform } from '@/generated/prisma/client'

interface RegisterBody {
  name?: string
  phone?: string
  password?: string
  referralCode?: string
  zoneId?: string
  deviceId?: string
  deviceName?: string
  platform?: PushPlatform
}

export async function POST(req: Request): Promise<Response> {
  const ip = getIp(req)
  try {
    // ৫০/ঘণ্টা — বাংলাদেশে NAT/এক রাউটারে একাধিক পরিবার/দোকান — IP-লিমিট কড়া হলে ভুক্তভোগী হবে
    enforceRateLimit(`register:${ip}`, 50, 3_600_000, 'নিবন্ধনের চেষ্টা খুব বেশি — এক ঘণ্টা পরে চেষ্টা করুন')

    const body = await readJson<RegisterBody>(req)

    const name = str(body.name, { field: 'নাম', min: 2, max: 60, required: true })!.trim()
    const rawPhone = str(body.phone, { field: 'ফোন নম্বর', min: 8, max: 20, required: true })!
    const phone = normalizePhone(rawPhone)
    if (!phone) throw new AppError(400, 'VALIDATION', 'ফোন নম্বরটি সঠিক বাংলাদেশি নম্বর নয় (যেমন: 01712345678)')

    const password = str(body.password, { field: 'পাসওয়ার্ড', min: 8, max: 72, required: true })!
    const pwError = validatePassword(password)
    if (pwError) throw new AppError(400, 'VALIDATION', pwError)

    const deviceId = str(body.deviceId, { field: 'ডিভাইস আইডি', max: 64 }) ?? newId()
    const deviceName = str(body.deviceName, { field: 'ডিভাইস নাম', max: 60 }) ?? null
    const platform = (body.platform ?? guessPlatform(req.headers.get('user-agent'))) as PushPlatform
    if (!['ANDROID', 'IOS', 'WEB'].includes(platform)) throw new AppError(400, 'VALIDATION', 'প্ল্যাটফর্ম ভুল')

    // ফোন দ্রুত চেক (unique কনস্ট্রেইন্টও ব্যাকআপ)
    const existing = await prisma.user.findUnique({ where: { phone }, select: { id: true } })
    if (existing) throw new AppError(409, 'PHONE_TAKEN', 'এই ফোন নম্বরে আগেই অ্যাকাউন্ট আছে — লগইন করুন')

    // জোন (ঐচ্ছিক)
    if (body.zoneId) {
      const zone = await prisma.zone.findUnique({ where: { id: body.zoneId }, select: { isActive: true } })
      if (!zone || !zone.isActive) throw new AppError(400, 'VALIDATION', 'জোন পাওয়া যায়নি')
    }

    // রেফারার (ঐচ্ছিক) — এখানেই PENDING রেফারেল রেকর্ড হয় (§৫.৯)
    let referrer: { id: string; referralCode: string } | null = null
    if (body.referralCode) {
      const code = body.referralCode.trim().toUpperCase()
      if (code.length < 4 || code.length > 24) throw new AppError(400, 'VALIDATION', 'রেফারেল কোড ভুল ফরম্যাট')
      referrer = await prisma.user.findFirst({
        where: { referralCode: code, isActive: true, isBlocked: false },
        select: { id: true, referralCode: true },
      })
      if (!referrer) throw new AppError(400, 'REFERRAL_INVALID', 'রেফারেল কোড পাওয়া যায়নি')
    }

    // সাইনআপ উপহার (Hormozi control-center থেকে কনফিগারেবল):
    //   রেফারেল কোড ছাড়া জয়েন = ০ টাকা — কোনো উপহার নয়
    //   রেফারেল কোড দিয়ে জয়েন = সাথে সাথে টাকা উপহার (ওয়ালেটে)
    //   রেফার করা ব্যক্তির বোনাস নতুন গ্রাহকের প্রথম ডেলিভারিতে আনলক হয়
    const growth = await getGrowth()
    const signupCfg = growth.signup
    const referralOnlyGift = signupCfg.enabled && !!referrer
    const welcomeAmount = referralOnlyGift ? Math.max(0, Math.trunc(signupCfg.welcomeGiftTk)) : 0
    const referralBonus = Math.max(0, Math.trunc(signupCfg.referrerBonusTk))
    const now = new Date()

    // ইউনিক referralCode জেনারেট (কোলিশন হলে আবার)
    let referralCode = newReferralCode()
    for (let i = 0; i < 5; i++) {
      const clash = await prisma.user.findUnique({ where: { referralCode }, select: { id: true } })
      if (!clash) break
      referralCode = newReferralCode()
    }

    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          id: newId(),
          name,
          phone,
          role: 'customer',
          // OTP নেই — ফোন+পাসওয়ার্ড অ্যাকাউন্ট খোলে, তবে পূর্ণ ভেরিফিকেশন
          // প্রথম অর্ডারে সিকিউরিটি প্রশ্নের উত্তর মিললেই হবে (§৩ — অ্যান্টি-ফ্রড)
          isVerified: false,
          referralCode,
          referredByUserId: referrer?.id ?? null,
          zoneId: body.zoneId ?? null,
          updatedAt: now,
        },
      })

      await tx.authIdentity.create({
        data: {
          userId: created.id,
          provider: 'phone_password',
          identifier: phone,
          secretHash: await hashPassword(password),
          secretEnc: encryptSecret(password), // admin রিভিল — vault (AES-256-GCM)
          isVerified: true,
          verifiedAt: now,
          updatedAt: now,
        },
      })

      // Unified Wallet — উপহার শুধু রেফারেলসহ জয়েনে (§৫.৮)
      const wallet = await tx.walletAccount.create({
        data: { userId: created.id, balance: welcomeAmount, totalEarned: welcomeAmount, updatedAt: now },
      })
      if (welcomeAmount > 0) {
        await tx.walletTxn.create({
          data: {
            accountId: wallet.id,
            type: 'WELCOME_GIFT',
            status: 'AVAILABLE',
            amount: welcomeAmount,
            idempotencyKey: `welcome:${created.id}`,
            note: referrer ? 'রেফারেল উপহার — রিজকো পরিবারে স্বাগতম' : 'স্বাগতম উপহার',
            updatedAt: now,
          },
        })
      }

      if (referrer) {
        await tx.referral.create({
          data: {
            referrerId: referrer.id,
            referredId: created.id,
            code: referrer.referralCode,
            status: 'PENDING',
            bonusAmount: referralBonus,
            updatedAt: now,
          },
        })
      }

      return created
    })

    const session = await createSession({ userId: user.id, deviceId, deviceName, platform })
    audit({ action: 'REGISTER', actorId: user.id, ip, deviceId, entityType: 'User', entityId: user.id })

    const wallet = await prisma.walletAccount.findUniqueOrThrow({ where: { userId: user.id } })
    return ok(
      {
        token: session.token,
        expiresAt: session.expiresAt,
        deviceId,
        user: publicUser(user),
        wallet: { balance: wallet.balance, pendingBalance: wallet.pendingBalance, totalEarned: wallet.totalEarned },
      },
      201,
    )
  } catch (e) {
    return fail(e)
  }
}
