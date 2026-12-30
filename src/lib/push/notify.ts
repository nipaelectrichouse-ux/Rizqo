/**
 * রিজকো — অর্ডার-ইভেন্ট পুশ নোটিফিকেশন
 *
 * ট্রানজেকশনাল পুশ (ইউজারের অর্ডার সম্পর্কিত) — মার্কেটিং বাজেটের (দিনে ২-৩টি,
 * ২২:০০-৮:০০ নীরব) বাইরে; এগুলো ইউজার নিজেই চেয়ে থাকে।
 */
import { sendFcmToUser } from './fcm'
import { prisma } from '@/lib/prisma'
import { newId } from '@/lib/id'

// রাইডার-সাইড অ্যাসাইনমেন্ট — কাস্টমারের STATUS_TEXT.ASSIGNED থেকে আলাদা
const RIDER_ASSIGNED: { title: string; body: string } = {
  title: 'নতুন অর্ডার অ্যাসাইন হয়েছে',
  body: 'আপনাকে নতুন ডেলিভারি দেওয়া হয়েছে — গ্রহণ করে রওনা দিন',
}

const STATUS_TEXT: Record<string, { title: string; body: string }> = {
  CONFIRMED: { title: 'অর্ডার নিশ্চিত ✔', body: 'আপনার অর্ডার নিশ্চিত হয়েছে — শীঘ্রই প্যাক হবে' },
  PACKING: { title: 'প্যাকিং চলছে', body: 'আপনার পণ্য সাবধানে প্যাক করা হচ্ছে' },
  READY: { title: 'প্যাক সম্পন্ন', body: 'অর্ডার ডেলিভারির জন্য প্রস্তুত' },
  ASSIGNED: { title: 'রাইডার নিয়োজিত', body: 'ডেলিভারির জন্য রাইডার নেওয়া হয়েছে' },
  PICKED_UP: { title: 'রাইডার রওনা', body: 'রাইডার আপনার অর্ডার নিয়েছে' },
  ON_THE_WAY: { title: 'রাইডার পথে!', body: 'অল্পক্ষণেই পৌঁছে যাবে — OTP প্রস্তুত রাখুন' },
  DELIVERED: { title: 'ডেলিভারি সম্পন্ন ✔', body: 'ধন্যবাদ! আজকের সাশ্রয় অ্যাপে দেখুন' },
  FAILED: { title: 'ডেলিভারি এবার হয়নি', body: 'ডেলিভারি ব্যর্থ হয়েছে — আমরা আবার চেষ্টা করব বা সাপোর্টে যোগাযোগ করুন' },
  CANCELLED: { title: 'অর্ডার বাতিল', body: 'আপনার অর্ডার বাতিল হয়েছে' },
  RETURNED: { title: 'অর্ডার রিটার্ন', body: 'অর্ডার রিটার্ন গ্রহণ করা হয়েছে' },
}

export async function notifyOrderStatus(input: {
  orderId: string
  orderNo: string
  customerId: string
  status: string
  /** ঐচ্ছিক — না দিলে ASSIGNED-এ আপডেটেড অর্ডার রো থেকে নেওয়া হয় */
  riderId?: string
}): Promise<number> {
  const text = STATUS_TEXT[input.status]
  if (!text) return 0

  // In-App Notification Center (§৫.১০) — অর্ডার-স্ট্যাটাস অ্যাপের ভেতরেও থাকবে
  // (FCM ব্যর্থ হলেও ইন-অ্যাপ এন্ট্রি দেখা যাবে)। ফায়ার-অ্যান্ড-ফরগেট নয় —
  // await করা হয় যাতে রেসপন্সের আগে লেখা নিশ্চিত হয়; ব্যর্থ হলেও পুশ আটকায় না।
  try {
    const notificationId = newId()
    const now = new Date()
    await prisma.notification.create({
      data: {
        id: notificationId,
        title: text.title,
        body: `${text.body} (${input.orderNo})`,
        deepLink: '/orders',
        targetType: 'USER',
        targetFilter: { userIds: [input.customerId] } as never,
        status: 'SENT',
        priority: input.status === 'ON_THE_WAY' ? 'HIGH' : 'NORMAL',
        sentAt: now,
        createdAt: now,
        updatedAt: now,
      },
    })
    await prisma.notificationLog.create({
      data: { id: newId(), notificationId, userId: input.customerId, status: 'SENT', deliveredAt: now, createdAt: now },
    })
  } catch (e) {
    console.error('[rizqo] in-app notification write failed:', e instanceof Error ? e.message : e)
  }

  // রাইডার নিয়োজন (ASSIGNED) — রাইডারকেও সাথে সাথে জানান, নইলে নতুন কাজ
  // টের পায় দেরিতে। riderId কলার পাঠায় না — ট্রানজেকশন কমিটের পরে এই ফাংশন
  // চলে, তাই অর্ডার রো থেকেই নতুন riderId পাওয়া যায়।
  if (input.status === 'ASSIGNED') {
    try {
      const riderId =
        input.riderId ??
        (await prisma.order.findUnique({ where: { id: input.orderId }, select: { riderId: true } }))?.riderId
      if (riderId) {
        const riderNotificationId = newId()
        const now = new Date()
        await prisma.notification.create({
          data: {
            id: riderNotificationId,
            title: RIDER_ASSIGNED.title,
            body: `${RIDER_ASSIGNED.body} (${input.orderNo})`,
            deepLink: '/rider',
            targetType: 'ORDER',
            targetFilter: { userIds: [riderId] } as never,
            status: 'SENT',
            priority: 'HIGH',
            sentAt: now,
            createdAt: now,
            updatedAt: now,
          },
        })
        await prisma.notificationLog.create({
          data: { id: newId(), notificationId: riderNotificationId, userId: riderId, status: 'SENT', deliveredAt: now, createdAt: now },
        })
        await sendFcmToUser(riderId, RIDER_ASSIGNED.title, `${RIDER_ASSIGNED.body} (${input.orderNo})`, {
          data: { type: 'ORDER_ASSIGNED', orderId: input.orderId, status: 'ASSIGNED' },
          deepLink: '/rider',
        })
      }
    } catch (e) {
      console.error('[rizqo] rider notification write failed:', e instanceof Error ? e.message : e)
    }
  }

  return sendFcmToUser(input.customerId, text.title, `${text.body} (${input.orderNo})`, {
    data: { type: 'ORDER_STATUS', orderId: input.orderId, status: input.status },
    deepLink: '/orders',
  })
}
