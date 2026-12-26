/**
 * রিজকো — অর্ডার-ইভেন্ট পুশ নোটিফিকেশন
 *
 * ট্রানজেকশনাল পুশ (ইউজারের অর্ডার সম্পর্কিত) — মার্কেটিং বাজেটের (দিনে ২-৩টি,
 * ২২:০০-৮:০০ নীরব) বাইরে; এগুলো ইউজার নিজেই চেয়ে থাকে।
 */
import { sendFcmToUser } from './fcm'
import { prisma } from '@/lib/prisma'
import { newId } from '@/lib/id'

const STATUS_TEXT: Record<string, { title: string; body: string }> = {
  CONFIRMED: { title: 'অর্ডার নিশ্চিত ✔', body: 'আপনার অর্ডার নিশ্চিত হয়েছে — শীঘ্রই প্যাক হবে' },
  PACKING: { title: 'প্যাকিং চলছে', body: 'আপনার পণ্য সাবধানে প্যাক করা হচ্ছে' },
  READY: { title: 'প্যাক সম্পন্ন', body: 'অর্ডার ডেলিভারির জন্য প্রস্তুত' },
  ASSIGNED: { title: 'রাইডার নিয়োজিত', body: 'ডেলিভারির জন্য রাইডার নেওয়া হয়েছে' },
  PICKED_UP: { title: 'রাইডার রওনা', body: 'রাইডার আপনার অর্ডার নিয়েছে' },
  ON_THE_WAY: { title: 'রাইডার পথে!', body: 'অল্পক্ষণেই পৌঁছে যাবে — OTP প্রস্তুত রাখুন' },
  DELIVERED: { title: 'ডেলিভারি সম্পন্ন ✔', body: 'ধন্যবাদ! আজকের সাশ্রয় অ্যাপে দেখুন' },
  CANCELLED: { title: 'অর্ডার বাতিল', body: 'আপনার অর্ডার বাতিল হয়েছে' },
  RETURNED: { title: 'অর্ডার রিটার্ন', body: 'অর্ডার রিটার্ন গ্রহণ করা হয়েছে' },
}

export async function notifyOrderStatus(input: {
  orderId: string
  orderNo: string
  customerId: string
  status: string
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
        deepLink: `/orders/${input.orderId}`,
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

  return sendFcmToUser(input.customerId, text.title, `${text.body} (${input.orderNo})`, {
    data: { type: 'ORDER_STATUS', orderId: input.orderId, status: input.status },
    deepLink: `/orders/${input.orderId}`,
  })
}
