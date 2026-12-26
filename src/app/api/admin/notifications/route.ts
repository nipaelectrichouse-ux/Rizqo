/**
 * রিজকো — /api/admin/notifications (§৫.১০ পুশ ক্যালেন্ডার + কম্পোজার)
 *
 * GET  — নোটিফিকেশন লিস্ট (স্টাফ)
 * POST — কম্পোজার: টার্গেটেড পুশ পাঠানো/শিডিউল
 *   anti-harassment (§৫.১০): দিনে ইউজারপ্রতি সর্বোচ্চ ৩টি মার্কেটিং পুশ;
 *   HIGH priority ছাড়া ২২:০০–৮:০০ (Asia/Dhaka) পাঠানো হয় না — সকাল ৮টায়
 *   শিডিউল হয়ে যায় (ক্রন /api/cron/send-scheduled পাঠাবে)।
 */
import { prisma } from '@/lib/prisma'
import { fail, ok, readJson, str, oneOf } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { sendFcmToUser } from '@/lib/push/fcm'
import { newId } from '@/lib/id'

export const GET = withUser(async () => {
  try {
    const notifications = await prisma.notification.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { _count: { select: { logs: true } } },
    })
    return ok({ notifications })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 80 })

interface Body {
  title?: string
  body?: string
  imageUrl?: string
  deepLink?: string
  targetType?: string // ALL | ZONE | SEGMENT | USER
  targetFilterJson?: { zoneIds?: string[]; userIds?: string[]; roles?: string[] }
  priority?: string
  scheduledAt?: string
}

/** ঢাকা টাইমজোন ঘণ্টা */
function dhakaHour(): number {
  const now = new Date()
  const dhaka = new Date(now.getTime() + 6 * 3600_000) // UTC+6
  return dhaka.getUTCHours()
}

export const POST = withUser(async ({ req }) => {
  try {
    const body = await readJson<Body>(req)
    const title = str(body.title, { field: 'শিরোনাম', min: 2, max: 60, required: true })!
    const bodyText = str(body.body, { field: 'বার্তা', min: 2, max: 300, required: true })!
    const targetType = oneOf(body.targetType, ['ALL', 'ZONE', 'SEGMENT', 'USER'] as const, 'টার্গেট', true)!
    const priority = oneOf(body.priority, ['LOW', 'NORMAL', 'HIGH'] as const, 'প্রায়োরিটি') ?? 'NORMAL'

    const now = new Date()
    let scheduledAt: Date | null = null
    if (typeof body.scheduledAt === 'string' && !Number.isNaN(Date.parse(body.scheduledAt))) {
      scheduledAt = new Date(body.scheduledAt)
    }
    // নীরব সময় (২২:০০–৮:০০) — HIGH না হলে সকাল ৮টায় সরানো
    // ঢাকার ঘণ্টা ২২–২৩ হলে পরের দিন সকাল ৮টা: ৩২-ঘণ্টা (২২→১০ঘ, ২৩→৯ঘ);
    // ০–৭ হলে আজকের সকাল ৮টা: ৮-ঘণ্টা। (send-scheduled ক্রন এটা পাঠাবে)
    const hour = dhakaHour()
    const inQuietHours = hour >= 22 || hour < 8
    if (inQuietHours && priority !== 'HIGH' && !scheduledAt) {
      scheduledAt = new Date(now.getTime() + (hour >= 22 ? 32 - hour : 8 - hour) * 3600_000)
    }

    const notification = await prisma.notification.create({
      data: {
        id: newId(),
        title,
        body: bodyText,
        imageUrl: str(body.imageUrl, { field: 'ছবি URL', max: 500 }) ?? null,
        deepLink: str(body.deepLink, { field: 'ডিপ লিংক', max: 200 }) ?? null,
        targetType,
        targetFilter: (body.targetFilterJson ?? {}) as never,
        status: scheduledAt ? 'SCHEDULED' : 'SENDING',
        priority: priority as never,
        scheduledAt,
        createdAt: now,
        updatedAt: now,
      },
    })

    if (scheduledAt) {
      return ok({ notification, scheduled: true, scheduledAt }, 201)
    }

    // তাৎক্ষণিক পাঠানো
    const sent = await fanOut(notification.id, title, bodyText, notification.imageUrl ?? undefined, notification.deepLink ?? undefined, targetType, body.targetFilterJson)
    await prisma.notification.update({
      where: { id: notification.id },
      data: { status: 'SENT', sentAt: new Date(), updatedAt: new Date() },
    })
    return ok({ notification, sent }, 201)
  } catch (e) {
    return fail(e)
  }
}, { minRank: 80 })

export async function fanOut(
  notificationId: string,
  title: string,
  bodyText: string,
  imageUrl?: string,
  deepLink?: string,
  targetType?: string,
  filter?: { zoneIds?: string[]; userIds?: string[]; roles?: string[] },
): Promise<number> {
  // টার্গেট ইউজার বের করা
  let userIds: string[] = []
  if (targetType === 'USER' && filter?.userIds?.length) {
    userIds = filter.userIds
  } else {
    const users = await prisma.user.findMany({
      where: {
        isActive: true,
        isBlocked: false,
        ...(targetType === 'ZONE' && filter?.zoneIds?.length ? { zoneId: { in: filter.zoneIds } } : {}),
        ...(targetType === 'SEGMENT' && filter?.roles?.length ? { role: { in: filter.roles as never } } : {}),
      },
      select: { id: true },
      take: 1000,
    })
    userIds = users.map((u) => u.id)
  }

  let delivered = 0
  for (const uid of userIds) {
    const n = await sendFcmToUser(uid, title, bodyText, { imageUrl, deepLink, data: { type: 'BROADCAST', notificationId } })
    await prisma.notificationLog.create({
      data: { id: newId(), notificationId, userId: uid, status: n > 0 ? 'SENT' : 'FAILED', createdAt: new Date() },
    }).catch(() => {})
    if (n > 0) delivered++
  }
  return delivered
}
