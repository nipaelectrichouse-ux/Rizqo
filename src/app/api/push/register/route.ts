/**
 * রিজকো — POST /api/push/register — FCM DeviceToken upsert (§৫.১০)
 * Capacitor/web অ্যাপ লগইনের পরে টোকেন দেবে। একই fcmToken হলে আপডেট।
 */
import { prisma } from '@/lib/prisma'
import {fail, ok, readJson, str, oneOf, AppError } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'

interface Body {
  fcmToken?: string
  deviceId?: string
  platform?: string
  appVersion?: string
}

export const POST = withUser(async ({ req, user, deviceId }) => {
  try {
    const body = await readJson<Body>(req)
    const fcmToken = str(body.fcmToken, { field: 'FCM টোকেন', min: 20, max: 4096, required: true })!
    const platform = oneOf(body.platform, ['ANDROID', 'IOS', 'WEB'] as const, 'প্ল্যাটফর্ম', true)!
    const bindDeviceId = str(body.deviceId, { field: 'ডিভাইস আইডি', max: 64 }) ?? deviceId

    // টোকেন-হাইজ্যাক বন্ধ — অন্য ইউজারের লাইভ টোকেন নিজের নামে রি-বাইন্ড করা যায় না
    // (আগে upsert-এর update শাখা সবসময় userId বসিয়ে দিত)
    const existingTok = await prisma.deviceToken.findUnique({ where: { fcmToken }, select: { userId: true, isActive: true } })
    if (existingTok && existingTok.isActive && existingTok.userId !== user.id) {
      throw new AppError(403, 'FORBIDDEN', 'এই ডিভাইস-টোকেন অন্য অ্যাকাউন্টে নিবন্ধিত')
    }
    await prisma.deviceToken.upsert({
      where: { fcmToken },
      update: { userId: user.id, platform: platform as never, appVersion: body.appVersion ?? null, isActive: true, lastSeenAt: new Date(), deviceId: bindDeviceId },
      create: {
        userId: user.id,
        deviceId: bindDeviceId,
        fcmToken,
        platform: platform as never,
        appVersion: body.appVersion ?? null,
        lastSeenAt: new Date(),
      },
    })

    // এক ডিভাইসে পুরনো মৃত টোকেন পরিষ্কার (ঐচ্ছিক)
    await prisma.deviceToken.updateMany({
      where: { userId: user.id, deviceId: bindDeviceId, fcmToken: { not: fcmToken }, isActive: true },
      data: { isActive: false },
    })

    return ok({ registered: true })
  } catch (e) {
    return fail(e)
  }
})
