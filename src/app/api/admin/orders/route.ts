/**
 * রিজকো — GET /api/admin/orders — ERP অর্ডার লিস্ট (স্টাফ rank≥40)
 * ফিল্টার: status, riderId (আমার অ্যাসাইনড — রাইডার অ্যাপের জন্য)
 * ডেল্টা: ?since=<ISO> — updatedAt > since শুধু বদলানো অর্ডার (real-time পোলিং
 * সস্তা করতে; serverTime ফেরত, ক্লায়েন্ট পরের পোলে ওটাই পাঠাবে)।
 * প্রাইভেসি (§৭): ফোন নম্বর মাস্কড (017***678) — রিভিল POST /api/admin/reveal-phone,
 * প্রতিবার AuditLog হয়।
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, readJson, str } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { audit } from '@/lib/audit'
import { maskPhone } from '@/lib/phone'
import { newOtp } from '@/lib/id'
import type { OrderStatus } from '@/generated/prisma/client'

export const GET = withUser(async ({ req, user }) => {
  try {
    const url = new URL(req.url)
    const status = url.searchParams.get('status')
    // রাইডার সবসময় শুধু নিজের assigned অর্ডার দেখবে — mine প্যারামিটার চাপলেও
    // সব-অর্ডার লিস্ট আর পাবে না (আগে রাইডার সব অর্ডার + কাস্টমার ঠিকানা এনুমরেট করতে পারত)
    const mine = user.role === 'rider' ? true : url.searchParams.get('mine') === '1'
    // NaN-গার্ড — ?take=abc হলে Prisma ভ্যালিডেশন-এররে ৫০০ হত; এখন ডিফল্টে ফিরে যায়
    const takeRaw = Number(url.searchParams.get('take') ?? 50)
    const take = Number.isFinite(takeRaw) ? Math.min(Math.max(1, Math.trunc(takeRaw)), 200) : 50
    const sinceRaw = url.searchParams.get('since')
    let since: Date | null = null
    if (sinceRaw) {
      const t = Date.parse(sinceRaw)
      if (Number.isNaN(t)) throw new AppError(400, 'VALIDATION', 'since ভ্যালিড ISO তারিখ নয়')
      since = new Date(t)
    }

    const orders = await prisma.order.findMany({
      where: {
        ...(since ? { updatedAt: { gt: since } } : {}),
        ...(status && (['PENDING','CONFIRMED','PACKING','READY','ASSIGNED','PICKED_UP','ON_THE_WAY','DELIVERED','FAILED','CANCELLED','RETURNED'] as string[]).includes(status)
          ? { status: status as OrderStatus }
          : {}),
        ...(mine ? { riderId: user.id } : {}),
      },
      include: {
        customer: { select: { name: true, phone: true } },
        rider: { select: { name: true, phone: true } },
        location: { select: { label: true, address: true, lat: true, lng: true, receiverName: true, receiverPhone: true, landmarkNote: true } },
        items: { select: { productNameSnapshot: true, quantity: true, unitName: true, unitPrice: true, lineTotal: true } },
      },
      orderBy: { createdAt: 'desc' },
      take,
    })

    // মাস্কড ভিউ (§৭) — ERP লিস্টে মাস্কড; রাইডারের নিজের assigned অর্ডারে
    // receiver phone খোলা (ডেলিভারির জন্য বৈধ প্রয়োজন)। রিভিল আলাদা অডিটেড API।
    const masked = mine
      ? orders
      : orders.map((o) => ({
          ...o,
          customer: { ...o.customer, phone: maskPhone(o.customer.phone) },
          rider: o.rider ? { ...o.rider, phone: maskPhone(o.rider.phone) } : o.rider,
          location: o.location ? { ...o.location, receiverPhone: o.location.receiverPhone ? maskPhone(o.location.receiverPhone) : o.location.receiverPhone } : o.location,
        }))

    // ডেলিভারি OTP শুধু কাস্টমারেরই — ERP লিস্টে কাউকেই (রাইডার বা স্টাফ) যাবে না।
    // আগে শুধু role==='rider'-এ কাটা হতো — স্টাফের devtools থেকে OTP পড়া সম্ভব ছিল।
    // (otpAttempts লিস্টেই থাকে — 'OTP ভুল ×N' চিপের জন্য দরকার; লিস্ট-রিজেন
    // দরকার হলে POST regenOtp অ্যাকশন)
    const safe = masked.map((o) => {
      const copy = { ...o } as Record<string, unknown>
      delete copy.deliveryOtp
      delete copy.otpVerifiedAt
      return copy
    })

    return ok({ orders: safe, serverTime: new Date().toISOString() })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 40 })

/**
 * POST /api/admin/orders — অ্যাডমিন অ্যাকশন (rank≥80):
 *  - resetOtp: ভুল-চেষ্টা গণনা শূন্য (৫-বার-লক খোলা)
 *  - regenOtp: নতুন OTP জেনারেট (লিক/লস্ট OTP রোটেট) — কাস্টমার sync-pull-এ নতুন কোড পাবে
 * দুটোই প্রতিবার AuditLog-সহ; updatedAt বাড়ে তাই ডেল্টা-পোলিং সাথে সাথে ধরে।
 */
export const POST = withUser(async ({ req, user }) => {
  try {
    const body = await readJson<{ action?: string; orderId?: string }>(req)
    if (body.action !== 'resetOtp' && body.action !== 'regenOtp') throw new AppError(400, 'VALIDATION', 'অজানা action')
    const orderId = str(body.orderId, { field: 'অর্ডার আইডি', required: true, max: 40 })
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true, status: true, otpAttempts: true } })
    if (!order) throw new AppError(404, 'NOT_FOUND', 'অর্ডার পাওয়া যায়নি')
    if (body.action === 'resetOtp' && (order.otpAttempts ?? 0) === 0) return ok({ order, alreadyClean: true })
    const updated = await prisma.order.update({
      where: { id: orderId },
      data: {
        otpAttempts: 0,
        ...(body.action === 'regenOtp' ? { deliveryOtp: newOtp() } : {}),
        updatedAt: new Date(),
      },
      select: { id: true, otpAttempts: true, status: true },
    })
    audit({
      action: body.action === 'regenOtp' ? 'OTP_REGEN' : 'OTP_RESET',
      actorId: user.id,
      entityType: 'Order',
      entityId: orderId,
      meta: { before: order.otpAttempts ?? 0, status: order.status },
    })
    return ok({ order: updated })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 80 })
