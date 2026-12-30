/**
 * রিজকো — POST /api/coupons/validate — কুপন প্রিভিউ (কাস্টমার চেকআউট)
 *
 * বডি: { code, subtotal (সাবটোটাল ৳), deliveryCharge? }
 * রেজপন্স: { ok, valid, message, discount, freeDelivery, code }
 *
 * চেকআউটে কোড টাইপ করলেই রিয়েল-টাইম দেখায় কত ছাড় হবে।
 * চূড়ান্ত যাচাই অর্ডার তৈরির সময় আবার হয় (hook) — এটা শুধু প্রিভিউ।
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, readJson, str } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'

export const POST = withUser(async (ctx) => {
  try {
    const body = await readJson<Record<string, unknown>>(ctx.req)
    const code = str(body.code, { field: 'কুপন কোড', min: 3, max: 30, required: true })!.trim().toUpperCase()
    const subtotal = Number(body.subtotal)
    if (!Number.isFinite(subtotal) || subtotal < 0) throw new AppError(400, 'VALIDATION', 'subtotal সঠিক সংখ্যা দিন')

    const coupon = await prisma.coupon.findUnique({ where: { code } })
    const reject = (message: string) => ok({ valid: false, message, discount: 0, freeDelivery: false, code })

    if (!coupon || !coupon.isActive) return reject(`কুপন '${code}' চলছে না`)
    const t = Date.now()
    if (coupon.startsAt && coupon.startsAt.getTime() > t) return reject(`কুপন '${code}' এখনো চালু হয়নি`)
    if (coupon.endsAt && coupon.endsAt.getTime() < t) return reject(`কুপন '${code}' এর মেয়াদ শেষ`)
    if (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) return reject(`কুপন '${code}' এর ব্যবহার সীমা শেষ`)
    if (subtotal < Number(coupon.minOrder)) return reject(`এই কুপনের জন্য সর্বনিম্ন অর্ডার ৳${coupon.minOrder}`)
    const pastUses = await prisma.order.count({
      where: { customerId: ctx.user.id, couponCode: coupon.code, status: { notIn: ['CANCELLED'] } },
    })
    // perUserLimit 0 = আনলিমিটেড (order-hook-এর নিয়ম `perUserLimit > 0 &&`-এর সাথে মিলিয়ে —
    // আগে প্রিভিউ 'আগেই ব্যবহার করেছেন' বলত, অথচ অর্ডার-হুক গ্রহণ করত)
    if (coupon.perUserLimit > 0 && pastUses >= coupon.perUserLimit) return reject(`কুপন '${code}' আগেই ব্যবহার করেছেন`)

    if (coupon.type === 'FREE_DELIVERY') {
      return ok({ valid: true, message: `ডেলিভারি ফ্রি — কুপন '${code}' প্রয়োগ হবে`, discount: 0, freeDelivery: true, code })
    }
    let discount = coupon.type === 'PERCENT' ? (subtotal * Number(coupon.value)) / 100 : Number(coupon.value)
    if (coupon.maxDiscount != null) discount = Math.min(discount, Number(coupon.maxDiscount))
    discount = Math.min(Math.max(discount, 0), subtotal)
    return ok({
      valid: true,
      message: `কুপন '${code}' প্রয়োগ হবে — ছাড় ৳${discount.toFixed(0)}`,
      discount: Math.round(discount),
      freeDelivery: false,
      code,
    })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 10 })
