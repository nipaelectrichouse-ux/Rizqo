/**
 * রিজকো — POST /api/admin/reveal-phone (§৭ প্রাইভেসি)
 *
 * ERP লিস্টে ফোন মাস্কড (017***678)। ডেলিভারি সমস্যা ইত্যাদিতে খোলা নম্বর দরকার
 * হলে এই API — প্রতিবার কলে AuditLog('PHONE_REVEAL') হয়: কে, কার নম্বর, কবে।
 *
 * Body: { orderId } — সেই অর্ডারের কাস্টমার + receiver ফোন ফেরত দেয়।
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, readJson, str } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { enforceRateLimit } from '@/lib/auth/rate-limit'
import { audit } from '@/lib/audit'

interface Body {
  orderId?: string
}

export const POST = withUser(async ({ req, user, sessionId }) => {
  try {
    // রেট-লিমিট — কম্প্রোমাইজড স্টাফ-সেশন দিয়ে কাস্টমার-বুক ব্রুট-স্ক্রেপ বন্ধ
    enforceRateLimit(`reveal:${user.id}`, 20, 60_000, 'এত দ্রুত অনেকবার নম্বর খোলা হচ্ছে — একটু অপেক্ষা করুন')
    const body = await readJson<Body>(req)
    const orderId = str(body.orderId, { field: 'অর্ডার আইডি', min: 5, max: 64, required: true })!

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        customer: { select: { name: true, phone: true } },
        location: { select: { receiverName: true, receiverPhone: true } },
      },
    })
    if (!order) throw new AppError(404, 'NOT_FOUND', 'অর্ডার পাওয়া যায়নি')

    await audit({
      action: 'PHONE_REVEAL',
      actorId: user.id,
      entityType: 'order',
      entityId: order.id,
      meta: { orderNo: order.orderNo, sessionId },
    })

    return ok({
      orderNo: order.orderNo,
      customerPhone: order.customer.phone,
      receiverName: order.location?.receiverName ?? null,
      receiverPhone: order.location?.receiverPhone ?? null,
    })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })
