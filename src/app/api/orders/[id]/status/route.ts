/**
 * রিজকো — POST /api/orders/[id]/status (§৪.৩ স্টেট মেশিন)
 *
 *   PENDING → CONFIRMED → PACKING → READY → ASSIGNED → PICKED_UP → ON_THE_WAY
 *   → DELIVERED (OTP প্রুফ)
 *   CANCELLED: PENDING/CONFIRMED-এ কাস্টমার/স্টাফ — স্টক ফেরত + রিফান্ড
 *   RETURNED: DELIVERED-এর পরে স্টাফ — স্টক ফেরত
 *
 * DELIVERED-এ: রেফারেল আনলক (দ্বিতীয়ার্থ ৳৫০ দুই পক্ষকে — §৫.৯)
 * প্রতি ট্রানজিশনে OrderTimeline (append-only) + FCM পুশ (Phase 6)
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, readJson, str } from '@/lib/api'
import { withUser, ROLE_RANK, isStaff } from '@/lib/auth/guard'
import { audit } from '@/lib/audit'
import { newId } from '@/lib/id'
import { notifyOrderStatus } from '@/lib/push/notify'
import { timingSafeEqual } from 'node:crypto'
import type { OrderStatus, Role } from '@/generated/prisma/client'

const STAFF_RANK = 50
const MAX_OTP_ATTEMPTS = 5

/** টাইমিং-সেফ স্ট্রিং তুলনা (OTP ব্রুট-ফোর্সে সময়-লিক বন্ধ) */
function otpMatches(input: string, stored: string | null): boolean {
  if (!stored || input.length !== stored.length) return false
  try { return timingSafeEqual(Buffer.from(input), Buffer.from(stored)) } catch { return false }
}

const VALID: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PACKING', 'CANCELLED'],
  PACKING: ['READY', 'CANCELLED'],
  READY: ['ASSIGNED', 'CANCELLED'],
  ASSIGNED: ['PICKED_UP', 'CANCELLED'],
  PICKED_UP: ['ON_THE_WAY'],
  ON_THE_WAY: ['DELIVERED', 'CANCELLED'],
  DELIVERED: ['RETURNED'],
  CANCELLED: [],
  RETURNED: [],
}

/** কে এই ট্রানজিশন করতে পারবে */
function canTransition(
  from: OrderStatus,
  to: OrderStatus,
  role: Role,
  isAssignedRider: boolean,
  isOwnCustomer: boolean,
): boolean {
  if (!VALID[from].includes(to)) return false
  if (to === 'CANCELLED') return isOwnCustomer && (from === 'PENDING' || from === 'CONFIRMED') ? true : isStaff(role)
  if (to === 'CONFIRMED' || to === 'PACKING' || to === 'READY') return ROLE_RANK[role] >= STAFF_RANK
  if (to === 'ASSIGNED') return ROLE_RANK[role] >= STAFF_RANK
  if (to === 'PICKED_UP' || to === 'ON_THE_WAY') return isAssignedRider || ROLE_RANK[role] >= STAFF_RANK
  if (to === 'DELIVERED') return isAssignedRider || ROLE_RANK[role] >= STAFF_RANK
  if (to === 'RETURNED') return ROLE_RANK[role] >= STAFF_RANK
  return false
}

interface StatusBody {
  status?: string
  otp?: string
  riderId?: string
  note?: string
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await ctx.params
  return withUser(async ({ user, deviceId }) => {
    try {
      const body = await readJson<StatusBody>(req)
      const to = str(body.status, { field: 'স্ট্যাটাস', max: 20, required: true }) as OrderStatus
      if (!(Object.keys(VALID) as string[]).includes(to)) {
        throw new AppError(400, 'VALIDATION', 'অবৈধ স্ট্যাটাস')
      }

      const order = await prisma.order.findUnique({
        where: { id },
        include: {
          items: {
            include: {
              variant: { select: { id: true, stockQty: true } },
              product: { select: { id: true, stockMode: true, stockQty: true } },
            },
          },
        },
      })
      if (!order) throw new AppError(404, 'NOT_FOUND', 'অর্ডার পাওয়া যায়নি')

      const isOwnCustomer = order.customerId === user.id
      const isAssignedRider = order.riderId === user.id
      if (!canTransition(order.status, to, user.role, isAssignedRider, isOwnCustomer)) {
        throw new AppError(403, 'FORBIDDEN', `${order.status} → ${to} এই রোলে সম্ভব নয়`)
      }

      const now = new Date()
      const data: Record<string, unknown> = { status: to, updatedAt: now }

      // ─── ASSIGNED: রাইডার নিশ্চিত ───────────────────────────────────────────
      if (to === 'ASSIGNED') {
        if (typeof body.riderId !== 'string' || !body.riderId) {
          throw new AppError(400, 'VALIDATION', 'রাইডার নির্বাচন করুন')
        }
        const rider = await prisma.user.findUnique({ where: { id: body.riderId }, select: { role: true, isActive: true, isBlocked: true } })
        if (!rider || rider.role !== 'rider' || !rider.isActive || rider.isBlocked) {
          throw new AppError(400, 'VALIDATION', 'রাইডার অবৈধ')
        }
        data.riderId = body.riderId
      }

      // ─── DELIVERED: OTP প্রুফ + রেফারেল আনলক ───────────────────────────────
      if (to === 'DELIVERED') {
        const otp = str(body.otp, { field: 'ডেলিভারি OTP', min: 6, max: 6 })
        // ব্রুট-ফোর্স বন্ধ — ভুল ৫ বারের পরে অ্যাডমিন ছাড়া আর মেলানো যাবে না
        if ((order.otpAttempts ?? 0) >= MAX_OTP_ATTEMPTS) {
          throw new AppError(429, 'OTP_LOCKED', 'ভুল OTP অনেকবার — অ্যাডমিন প্যানেলে যোগাযোগ করুন')
        }
        if (!otp || !otpMatches(otp, order.deliveryOtp)) {
          await prisma.order.update({
            where: { id },
            data: { otpAttempts: { increment: 1 } },
          })
          audit({ action: 'OTP_VERIFY_FAIL', actorId: user.id, entityType: 'Order', entityId: id, meta: { attempt: (order.otpAttempts ?? 0) + 1 } })
          throw new AppError(400, 'OTP_MISMATCH', 'ভুল OTP — কাস্টমারকে জিজ্ঞেস করুন')
        }
        data.otpVerifiedAt = now
        data.deliveredAt = now
      }

      // ─── CANCELLED/RETURNED: স্টক ফেরত + রিফান্ড ───────────────────────────
      if (to === 'CANCELLED' || to === 'RETURNED') {
        for (const item of order.items) {
          const tracked = item.product?.stockMode === 'TRACKED'
          if (item.variantId && tracked) {
            data.stockRestock = true
            await prisma.$transaction(async (tx) => {
              await tx.ledgerMovement.create({
                data: {
                  id: newId(),
                  type: 'RETURN',
                  productId: item.productId,
                  variantId: item.variantId,
                  quantity: item.quantity,
                  unitName: item.unitName,
                  referenceType: 'ORDER',
                  referenceId: order.id,
                  note: to === 'CANCELLED' ? 'অর্ডার বাতিল — স্টক ফেরত' : 'অর্ডার রিটার্ন — স্টক ফেরত',
                  actorId: user.id,
                  createdAt: now,
                },
              })
              await tx.productVariant.update({
                where: { id: item.variantId! },
                data: { stockQty: { increment: item.quantity }, updatedAt: now },
              })
            }, { timeout: 30_000, maxWait: 10_000 })
          } else if (!item.variantId && tracked && (item.product.stockQty ?? 0) > 0) {
            // ভ্যারিয়েন্ট-বিহীন TRACKED পণ্য — প্রোডাক্ট-লেভেল স্টক ফেরত
            // (stockQty>0 = পণ্যটি স্টক-ম্যানেজড — সেল-টাইমে কমানো হয়েছিল)
            await prisma.$transaction(async (tx) => {
              await tx.ledgerMovement.create({
                data: {
                  id: newId(),
                  type: 'RETURN',
                  productId: item.productId,
                  variantId: null,
                  quantity: item.quantity,
                  unitName: item.unitName,
                  referenceType: 'ORDER',
                  referenceId: order.id,
                  note: to === 'CANCELLED' ? 'অর্ডার বাতিল — স্টক ফেরত' : 'অর্ডার রিটার্ন — স্টক ফেরত',
                  actorId: user.id,
                  createdAt: now,
                },
              })
              await tx.product.update({
                where: { id: item.productId },
                data: { stockQty: { increment: item.quantity }, updatedAt: now },
              })
            }, { timeout: 30_000, maxWait: 10_000 })
          }
          // 'X sold' সোশ্যাল প্রুফ বাতিলে ঠিক থাকবে — মিথ্যা সংখ্যা নয়
          await prisma.product.updateMany({
            where: { id: item.productId, soldCount: { gte: item.quantity } },
            data: { soldCount: { decrement: item.quantity }, updatedAt: now },
          })
        }
        // বাতিল অর্ডারে কুপন আবার চালু হবে (usageLimit নষ্ট হবে না)
        if (order.couponCode) {
          await prisma.coupon.updateMany({
            where: { code: order.couponCode, usedCount: { gte: 1 } },
            data: { usedCount: { decrement: 1 }, updatedAt: now },
          })
        }
        if (order.paymentMethod === 'WALLET') {
          const wallet = await prisma.walletAccount.findUnique({ where: { userId: order.customerId } })
          if (wallet) {
            await prisma.$transaction(async (tx) => {
              await tx.walletAccount.update({
                where: { id: wallet.id },
                data: { balance: { increment: Number(order.total) }, updatedAt: now },
              })
              await tx.walletTxn.create({
                data: {
                  id: newId(),
                  accountId: wallet.id,
                  type: 'REFUND',
                  status: 'AVAILABLE',
                  amount: order.total,
                  orderId: order.id,
                  idempotencyKey: `refund:${order.id}:${to}`,
                  note: to === 'CANCELLED' ? 'বাতিল অর্ডারের রিফান্ড' : 'রিটার্ন রিফান্ড',
                  createdAt: now,
                  updatedAt: now,
                },
              })
            }, { timeout: 30_000, maxWait: 10_000 })
          }
        }
        // বাতিল/রিটার্নে বাজার-সাশ্রয় ব্যালেন্স ফেরত — মিথ্যা 'সাশ্রয়' জমা থাকবে না
        const saved = Number(order.savingsAmount ?? 0)
        if (saved > 0) {
          await prisma.user.updateMany({
            where: { id: order.customerId, totalSaved: { gte: saved } },
            data: { totalSaved: { decrement: saved }, updatedAt: now },
          })
          await prisma.savingsLog.deleteMany({ where: { orderId: order.id } })
        }
        // বাতিল/রিটার্নে কাটা পয়েন্ট ফেরত — কাস্টমারের পয়েন্ট আর হারাবে না
        const redeemed = Math.trunc(Number(order.pointsRedeemed ?? 0))
        if (redeemed > 0) {
          await prisma.$transaction(async (tx) => {
            await tx.pointTxn.create({
              data: {
                id: newId(),
                userId: order.customerId,
                orderId: order.id,
                type: 'ADJUST',
                points: redeemed,
                idempotencyKey: `ptn-refund:${order.id}`,
                note: to === 'CANCELLED' ? 'বাতিল অর্ডারের পয়েন্ট ফেরত' : 'রিটার্ন অর্ডারের পয়েন্ট ফেরত',
                createdAt: now,
              },
            })
            await tx.user.update({
              where: { id: order.customerId },
              data: { pointsBalance: { increment: redeemed }, updatedAt: now },
            })
          }, { timeout: 30_000, maxWait: 10_000 })
        }
        // অর্জিত পয়েন্টও ফেরত — নইলে 'অর্ডার করে পয়েন্ট নিয়ে বাতিল' লুটের ফাঁক থাকত
        const earned = Math.trunc(Number(order.pointsEarned ?? 0))
        if (earned > 0) {
          await prisma.$transaction(async (tx) => {
            await tx.pointTxn.create({
              data: {
                id: newId(),
                userId: order.customerId,
                orderId: order.id,
                type: 'ADJUST',
                points: -earned,
                idempotencyKey: `ptn-reverse:${order.id}`,
                note: to === 'CANCELLED' ? 'বাতিল অর্ডারের পয়েন্ট কাটা' : 'রিটার্ন অর্ডারের পয়েন্ট কাটা',
                createdAt: now,
              },
            })
            await tx.user.updateMany({
              where: { id: order.customerId, pointsBalance: { gte: earned } },
              data: { pointsBalance: { decrement: earned }, updatedAt: now },
            })
          }, { timeout: 30_000, maxWait: 10_000 })
        }
        // বাকি খাতা (DUE) সিস্টেম বাদ — পেমেন্ট এখন শুধু COD/WALLET।
        // পুরনো DUE অর্ডার থাকলেও নতুন কোনো বাকি-হিসাব তৈরি হয় না।
      }

      // ─── আপডেট + টাইমলাইন ──────────────────────────────────────────────────
      delete data.stockRestock
      const updated = await prisma.$transaction(async (tx) => {
        const o = await tx.order.update({ where: { id }, data: data as never })
        await tx.orderTimeline.create({
          data: {
            id: newId(),
            orderId: id,
            fromStatus: order.status,
            toStatus: to,
            actorId: user.id,
            actorRole: user.role,
            note: typeof body.note === 'string' ? body.note.slice(0, 300) : null,
            createdAt: now,
          },
        })
        return o
      }, { timeout: 30_000, maxWait: 10_000 })

      // DELIVERED → রেফারেল আনলক (দ্বিতীয়ার্থ বোনাস — §৫.৯)
      if (to === 'DELIVERED') {
        const pendings = await prisma.referral.findMany({
          where: { referredId: order.customerId, status: 'PENDING', fraudFlag: 'NONE' },
        })
        for (const ref of pendings) {
          await prisma.$transaction(async (tx) => {
            await tx.referral.update({
              where: { id: ref.id },
              data: { status: 'UNLOCKED', unlockOrderId: order.id, updatedAt: now },
            })
            // রেফারার বোনাস — ওয়ালেট না থাকলে তৈরি করে বোনাস দেওয়া হয়
            // (আগে ওয়ালেট না থাকলে বোনাস চুপচাপ হারিয়ে যেত)
            let referrerWallet = await tx.walletAccount.findUnique({ where: { userId: ref.referrerId } })
            if (!referrerWallet) {
              referrerWallet = await tx.walletAccount.create({
                data: { id: newId(), userId: ref.referrerId, balance: 0, updatedAt: now },
              })
            }
            if (referrerWallet) {
              await tx.walletTxn.create({
                data: {
                  id: newId(),
                  accountId: referrerWallet.id,
                  type: 'REFERRAL_BONUS',
                  status: 'AVAILABLE',
                  amount: ref.bonusAmount,
                  orderId: order.id,
                  referralId: ref.id,
                  idempotencyKey: `refbonus:${ref.id}:referrer`,
                  note: 'রেফারেল বোনাস আনলক',
                  createdAt: now,
                  updatedAt: now,
                },
              })
              await tx.walletAccount.update({
                where: { id: referrerWallet.id },
                data: { balance: { increment: Number(ref.bonusAmount) }, totalEarned: { increment: Number(ref.bonusAmount) }, updatedAt: now },
              })
            }
            // রেফারড (নতুন ইউজার) বোনাস — দ্বিতীয়ার্থ
            const referredWallet = await tx.walletAccount.findUnique({ where: { userId: ref.referredId } })
            if (referredWallet) {
              await tx.walletTxn.create({
                data: {
                  id: newId(),
                  accountId: referredWallet.id,
                  type: 'REFERRAL_BONUS',
                  status: 'AVAILABLE',
                  amount: ref.bonusAmount,
                  orderId: order.id,
                  referralId: ref.id,
                  idempotencyKey: `refbonus:${ref.id}:referred`,
                  note: 'প্রথম ডেলিভারির বোনাস',
                  createdAt: now,
                  updatedAt: now,
                },
              })
              await tx.walletAccount.update({
                where: { id: referredWallet.id },
                data: { balance: { increment: Number(ref.bonusAmount) }, totalEarned: { increment: Number(ref.bonusAmount) }, updatedAt: now },
              })
            }
          }, { timeout: 30_000, maxWait: 10_000 })
        }
      }

      audit({
        action: 'ORDER_STATUS_CHANGE',
        actorId: user.id,
        entityType: 'Order',
        entityId: id,
        meta: { from: order.status, to, otp: to === 'DELIVERED' },
        deviceId,
      })

      // FCM পুশ (ফায়ার-অ্যান্ড-ফরগেট — Phase 6)
      notifyOrderStatus({ orderId: id, orderNo: order.orderNo, customerId: order.customerId, status: to }).catch(() => {})

      return ok({ order: updated })
    } catch (e) {
      return fail(e)
    }
  })(req)
}
