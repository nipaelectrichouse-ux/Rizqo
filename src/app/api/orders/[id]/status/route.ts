/**
 * রিজকো — POST /api/orders/[id]/status (§৪.৩ স্টেট মেশিন)
 *
 *   PENDING → CONFIRMED → PACKING → READY → ASSIGNED → PICKED_UP → ON_THE_WAY
 *   → DELIVERED (OTP প্রুফ)
 *   ON_THE_WAY → FAILED (রাইডার/স্টাফ — ডেলিভারি ব্যর্থ, কারণসহ) →
 *     ASSIGNED (রি-ট্রাই, নতুন রাইডার) | CANCELLED (বাতিল + স্টক/রিফান্ড) | RETURNED (স্টক ফেরত)
 *   CANCELLED: PENDING/CONFIRMED-এ কাস্টমার/স্টাফ — স্টক ফেরত + রিফান্ড
 *   RETURNED: DELIVERED/FAILED-এর পরে স্টাফ — স্টক ফেরত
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
  // ASSIGNED→ASSIGNED = রাইডার রি-অ্যাসাইন (ভুল রাইডার ধরলে আর বাতিল+পুনঃঅর্ডার লাগবে না)
  ASSIGNED: ['PICKED_UP', 'ASSIGNED', 'CANCELLED'],
  // PICKED_UP→CANCELLED = স্টাফ-ক্যান্সেল (ON_THE_WAY-তে যেমন ছিল; পিকআপের পরেও বাতিল লাগতে পারে)
  PICKED_UP: ['ON_THE_WAY', 'CANCELLED'],
  ON_THE_WAY: ['DELIVERED', 'FAILED', 'CANCELLED'],
  FAILED: ['ASSIGNED', 'CANCELLED', 'RETURNED'],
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
  if (to === 'ASSIGNED') return ROLE_RANK[role] >= STAFF_RANK // FAILED → রি-ট্রাইও শুধু স্টাফ
  if (to === 'PICKED_UP' || to === 'ON_THE_WAY') return isAssignedRider || ROLE_RANK[role] >= STAFF_RANK
  if (to === 'DELIVERED') return isAssignedRider || ROLE_RANK[role] >= STAFF_RANK
  if (to === 'FAILED') return isAssignedRider || ROLE_RANK[role] >= STAFF_RANK // রাইডার নিজে 'ব্যর্থ' মার্ক করতে পারবে
  // RETURNED — স্টাফ সবসময়; নির্ধারিত রাইডারও FAILED-এর পরে পারবে ('ফেরত নিয়েছি'
  // — পার্সেল হাতে ফিরে এলে রাইডার নিজেই রিটার্ন মার্ক করে জমা দেবে)
  if (to === 'RETURNED') return ROLE_RANK[role] >= STAFF_RANK || (isAssignedRider && from === 'FAILED')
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
        // B3-ফিক্স — ভুল-দৈর্ঘ্য OTP-ও 'ভুল OTP' গণনায় পড়বে (আগে str() ৬-অক্ষর
        // না-মিললে VALIDATION ছুঁড়ত — attempt না-বাড়ত, লকআউট বাইপাস হত)
        const otp = typeof body.otp === 'string' ? body.otp.trim() : ''
        // ব্রুট-ফোর্স বন্ধ — ভুল ৫ বারের পরে অ্যাডমিন ছাড়া আর মেলানো যাবে না
        if ((order.otpAttempts ?? 0) >= MAX_OTP_ATTEMPTS) {
          throw new AppError(429, 'OTP_LOCKED', 'ভুল OTP অনেকবার — অ্যাডমিন প্যানেলে যোগাযোগ করুন')
        }
        if (!otp || !otpMatches(otp, order.deliveryOtp)) {
          // অ্যাটমিক লকআউট — আগে read-তারপর-write ছিল; কনকারেন্ট OTP-গেস সবাই check-পাস
          // করে ফেলত (রেস বাইপাস)। এখন guarded updateMany — count=0 মানে লক আগেই ভরে গেছে
          const bump = await prisma.order.updateMany({
            where: { id, otpAttempts: { lt: MAX_OTP_ATTEMPTS } },
            // updatedAt-ও বাড়াতে হয় — sync-pull ও অ্যাডমিন-ডেল্টা উভয়েই updatedAt-কার্সরে
            // চলে; না-বাড়ালে 'OTP ভুল ×N — রিসেট' চিপ অ্যাডমিনের চোখেই পড়ে না
            data: { otpAttempts: { increment: 1 }, updatedAt: new Date() },
          })
          const attemptNo = (order.otpAttempts ?? 0) + 1
          audit({ action: 'OTP_VERIFY_FAIL', actorId: user.id, entityType: 'Order', entityId: id, meta: { attempt: attemptNo } })
          if (bump.count === 0 || attemptNo > MAX_OTP_ATTEMPTS) {
            throw new AppError(429, 'OTP_LOCKED', 'ভুল OTP অনেকবার — অ্যাডমিন প্যানেলে যোগাযোগ করুন')
          }
          throw new AppError(400, 'OTP_MISMATCH', 'ভুল OTP — কাস্টমারকে জিজ্ঞেস করুন')
        }
        data.otpVerifiedAt = now
        data.deliveredAt = now
      }

      // FAILED/RETURNED-এ কারণ দৃশ্যমান রাখা — অ্যাডমিন রি-ট্রাই/রিটার্ন সিদ্ধান্তে প্রথম চোখেই দেখবে
      if (to === 'FAILED' || to === 'RETURNED') {
        data.statusNote = (typeof body.note === 'string' && body.note.trim()
          ? body.note.trim()
          : to === 'FAILED' ? 'কাস্টমার পাওয়া যাচ্ছেন না' : 'স্টকে ফেরত আনা হয়েছে').slice(0, 300)
      }

      // ─── CANCELLED/RETURNED: স্টক ফেরত + রিফান্ড ───────────────────────────
      // রি-ট্রাই-সেফ: প্রতিটি আইটেমের RETURN-লেজার আগেই থাকলে দ্বিতীয়বার স্টক-ফেরত হয় না
      // (আগে: স্টেটাস-আপডেট ফেল হলে স্টক বাড়ে, রিট্রাইতে আবার বাড়ে — ডাবল-রেস্টক)
      const needsRestock = to === 'CANCELLED' || to === 'RETURNED'
      let restockItems: typeof order.items = []
      if (needsRestock) {
        const doneMovements = await prisma.ledgerMovement.findMany({
          where: { referenceId: order.id, type: 'RETURN' },
          select: { productId: true, variantId: true },
        })
        const doneKeys = new Set(doneMovements.map((m) => `${m.productId}:${m.variantId ?? '-'}`))
        restockItems = order.items.filter((item) => {
          const tracked = item.product?.stockMode === 'TRACKED'
          if (!tracked) return false
          // ফ্যান্টম-স্টক ফিক্স: বিক্রির সময় স্টক সত্যিই কমেছিল (stockDecremented=true)
          // শুধু তখনই ফেরত হবে — স্টক-০ লেগাসি পণ্য বিক্রি হয়েছিল কমা ছাড়াই,
          // বাতিল করলে আগে বাতাস থেকে স্টক তৈরি হতো
          if (item.stockDecremented !== true) return false
          return !doneKeys.has(`${item.productId}:${item.variantId ?? '-'}`)
        })
      }

      // ─── CANCELLED/RETURNED-এর সহায়ক বিপরীত-লেনদেন (রি-ট্রাই-সেফ — নিজস্ব idempotency-key) ──
      if (needsRestock) {
        // বাতিল অর্ডারে কুপন আবার চালু হবে (usageLimit নষ্ট হবে না)
        if (order.couponCode) {
          await prisma.coupon.updateMany({
            where: { code: order.couponCode, usedCount: { gte: 1 } },
            data: { usedCount: { decrement: 1 }, updatedAt: now },
          })
        }
        // (পুরনো WALLET-অর্ডারের লেগেসি রিফান্ড — নতুন অর্ডার সব COD)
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
                note: to === 'CANCELLED' ? 'বাতিল অর্ডারের টোকেন ফেরত' : 'রিটার্ন অর্ডারের টোকেন ফেরত',
                createdAt: now,
              },
            })
            await tx.user.update({
              where: { id: order.customerId },
              data: { pointsBalance: { increment: redeemed }, updatedAt: now },
            })
          }, { timeout: 30_000, maxWait: 10_000 })
        }
        const earned = Math.trunc(Number(order.pointsEarned ?? 0))
        if (earned > 0) {
          await prisma.$transaction(async (tx) => {
            // লেজার-মিল — আগে PointTxn শর্তহীন লেখা হত কিন্তু decrement শর্তসাপেক্ষ ছিল:
            // ব্যালেন্স কম থাকলে decrement চুপচাপ no-op হত, লেজারে ভুয়া −earned থেকে যেত।
            // এখন আগে guarded decrement — সত্যিই কাটা গেলে তবেই লেজার-এন্ট্রি
            const cut = await tx.user.updateMany({
              where: { id: order.customerId, pointsBalance: { gte: earned } },
              data: { pointsBalance: { decrement: earned }, updatedAt: now },
            })
            if (cut.count > 0) {
              await tx.pointTxn.create({
                data: {
                  id: newId(),
                  userId: order.customerId,
                  orderId: order.id,
                  type: 'ADJUST',
                  points: -earned,
                  idempotencyKey: `ptn-reverse:${order.id}`,
                  note: to === 'CANCELLED' ? 'বাতিল অর্ডারের টোকেন কাটা' : 'রিটার্ন অর্ডারের টোকেন কাটা',
                  createdAt: now,
                },
              })
            }
          }, { timeout: 30_000, maxWait: 10_000 })
        }
      }

      // ─── আপডেট + টাইমলাইন + স্টক-ফেরত — এক ট্রানজেকশনে (আগে স্টক আগে বাড়ত,
      // পরের ধাপ ফেল হলে স্টেটাস অপরিবর্তিত — রিট্রাইতে আবার স্টক বাড়ত) ──
      delete data.stockRestock
      const updated = await prisma.$transaction(async (tx) => {
        for (const item of restockItems) {
          // স্টক-ফেরত — শূন্য-স্টক হোল ফিক্সড (আগে stockQty>0 ছাড়া ফেরত হতো না —
          // শেষ-ইউনিট বিক্রি বাতিল হলে স্টক চিরকাল হারাত); RETURN-লেজারও লেখা হয়
          const note = to === 'CANCELLED' ? 'অর্ডার বাতিল — স্টক ফেরত' : 'অর্ডার রিটার্ন — স্টক ফেরত'
          if (item.variantId) {
            await tx.ledgerMovement.create({
              data: { id: newId(), type: 'RETURN', productId: item.productId, variantId: item.variantId, quantity: item.quantity, unitName: item.unitName, referenceType: 'ORDER', referenceId: order.id, note, actorId: user.id, createdAt: now },
            })
            await tx.productVariant.update({
              where: { id: item.variantId },
              data: { stockQty: { increment: item.quantity }, updatedAt: now },
            })
          } else {
            await tx.ledgerMovement.create({
              data: { id: newId(), type: 'RETURN', productId: item.productId, variantId: null, quantity: item.quantity, unitName: item.unitName, referenceType: 'ORDER', referenceId: order.id, note, actorId: user.id, createdAt: now },
            })
            await tx.product.update({
              where: { id: item.productId },
              data: { stockQty: { increment: item.quantity }, updatedAt: now },
            })
          }
          // 'X sold' সোশ্যাল প্রুফ বাতিলে ঠিক থাকবে — মিথ্যা সংখ্যা নয়
          await tx.product.updateMany({
            where: { id: item.productId, soldCount: { gte: item.quantity } },
            data: { soldCount: { decrement: item.quantity }, updatedAt: now },
          })
        }
        const o = await tx.order.update({
          where: { id },
          data: data as never,
          // নিরাপত্তা: deliveryOtp/otpAttempts রেসপন্সে যাবে না — রাইডার/স্টাফের
          // transition-কলের devtools-এও কাস্টমারের OTP পড়া যেত না
          select: { id: true, orderNo: true, status: true, statusNote: true, riderId: true, updatedAt: true },
        })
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

      // RETURNED (DELIVERED-এর পরে) → রেফারেল বোনাস ক্ল-ব্যাক — 'ডেলিভার করে ফেরত নিলে'
      // দুই-পক্ষের বোনাস ধরে রাখা হতো না; এখন বিপরীত PointTxn (রি-ট্রাই-সেফ কী) +
      // রেফারেল আবার PENDING — পরের সত্যি ডেলিভারিতে আবার আনলক হবে
      if (to === 'RETURNED' && order.status === 'DELIVERED') {
        const unlocked = await prisma.referral.findMany({ where: { unlockOrderId: order.id, status: 'UNLOCKED' } })
        for (const ref of unlocked) {
          const bonus = Math.max(0, Math.trunc(Number(ref.bonusAmount ?? 0)))
          if (bonus <= 0) continue
          await prisma.$transaction(async (tx) => {
            await tx.referral.update({ where: { id: ref.id }, data: { status: 'PENDING', unlockOrderId: null, updatedAt: now } })
            for (const who of ['referrer', 'referred'] as const) {
              // লেজার-মিল — ব্যালেন্স আসলেই কাটা গেলে তবেই −bonus লেজার-এন্ট্রি (আগে
              // ভুয়া −bonus লেজার থেকে যেত যখন ব্যালেন্স ইতিমধ্যে খরচ হয়ে গেছিল)
              const cut = await tx.user.updateMany({
                where: { id: who === 'referrer' ? ref.referrerId : ref.referredId, pointsBalance: { gte: bonus } },
                data: { pointsBalance: { decrement: bonus }, updatedAt: now },
              })
              if (cut.count > 0) {
                await tx.pointTxn.create({
                  data: {
                    id: newId(),
                    userId: who === 'referrer' ? ref.referrerId : ref.referredId,
                    orderId: order.id,
                    type: 'ADJUST',
                    points: -bonus,
                    idempotencyKey: `refbonus-reverse:${ref.id}:${who}`,
                    note: 'রিটার্ন অর্ডারে রেফারেল বোনাস ফেরত',
                    createdAt: now,
                  },
                })
              }
            }
          }, { timeout: 30_000, maxWait: 10_000 }).catch(() => {}) // ক্ল-ব্যাক ব্যর্থ হলেও রিটার্ন আটকায় না
        }
      }

      // DELIVERED → রেফারেল আনলক (দ্বিতীয়ার্থ বোনাস — §৫.৯) — টোকেন-ভিত্তিক (ওয়ালেট বাদ)
      if (to === 'DELIVERED') {
        const pendings = await prisma.referral.findMany({
          where: { referredId: order.customerId, status: 'PENDING', fraudFlag: 'NONE' },
        })
        for (const ref of pendings) {
          const bonus = Math.max(0, Math.trunc(Number(ref.bonusAmount ?? 0)))
          await prisma.$transaction(async (tx) => {
            await tx.referral.update({
              where: { id: ref.id },
              data: { status: 'UNLOCKED', unlockOrderId: order.id, updatedAt: now },
            })
            if (bonus > 0) {
              // রেফারার বোনাস — সরাসরি টোকেনে (PointTxn EARN; idempotencyKey unique — দ্বিতীয়বার লেখা হয় না)
              await tx.pointTxn.create({
                data: {
                  id: newId(),
                  userId: ref.referrerId,
                  orderId: order.id,
                  type: 'EARN',
                  points: bonus,
                  idempotencyKey: `refbonus:${ref.id}:referrer`,
                  note: 'রেফারেল বোনাস আনলক — রিজকো টোকেন',
                  createdAt: now,
                },
              })
              await tx.user.update({
                where: { id: ref.referrerId },
                data: { pointsBalance: { increment: bonus }, updatedAt: now },
              })
              // রেফারড (নতুন ইউজার) বোনাস — দ্বিতীয়ার্থ
              await tx.pointTxn.create({
                data: {
                  id: newId(),
                  userId: ref.referredId,
                  orderId: order.id,
                  type: 'EARN',
                  points: bonus,
                  idempotencyKey: `refbonus:${ref.id}:referred`,
                  note: 'প্রথম ডেলিভারির বোনাস — রিজকো টোকেন',
                  createdAt: now,
                },
              })
              await tx.user.update({
                where: { id: ref.referredId },
                data: { pointsBalance: { increment: bonus }, updatedAt: now },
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
