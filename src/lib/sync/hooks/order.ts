/**
 * রিজকো — অর্ডার তৈরির Sync Hook (Phase 3, §৪)
 *
 * অফলাইন কার্ট → আউটবক্স → এই হুক। স্পেকের সবচেয়ে গুরুত্বপূর্ণ নিয়ম:
 * **দাম ক্লায়েন্ট থেকে বিশ্বাস করা হয় না** — সার্ভার নিজে DB থেকে দাম/স্টক
 * পড়ে, মোট/সাশ্রয়/ডেলিভারি চার্জ হিসাব করে, এক ট্রানজেকশনে সব লেখে:
 *
 *   Order + OrderItems (দামের snapshot) + LedgerMovement(SALE) + stockQty↓
 *   + OrderTimeline(PENDING) + SavingsLog + User.totalSaved↑
 *   + WALLET → balance↓ + WalletTxn(ORDER_PAYMENT)
 *   + DUE → dueBalance↑ + DueLedger(UNPAID)  (credit limit যাচাইসহ)
 *
 * idempotencyKey unique — অফলাইন রিট্রাই-সেফ (P2002 → duplicate + serverRow)।
 * কুপন: raw.couponCode সার্ভারে যাচাই → discountAmount + usedCount increment।
 */
import { prisma } from '@/lib/prisma'
import { AppError } from '@/lib/api'
import { newId, newOrderNo, isValidId } from '@/lib/id'
import { clampTimestamp } from '@/lib/sync/sanitizer'
import { verifyAnswer } from '@/lib/auth/password'
import { audit } from '@/lib/audit'
import type { SyncMutation, SyncMutationResult, PushContext } from '@/lib/sync/types'
import { Prisma } from '@/generated/prisma/client'

interface RawItem {
  productId?: unknown
  variantId?: unknown
  quantity?: unknown
}

interface RawOrderRow {
  items?: unknown
  paymentMethod?: unknown
  locationId?: unknown
  zoneId?: unknown
  notes?: unknown
  idempotencyKey?: unknown
  /** কুপন/প্রোমো কোড (ঐচ্ছিক) — সার্ভারে যাচাই হয় */
  couponCode?: unknown
  /** প্রথম অর্ডার ভেরিফিকেশন (OTP নেই — সিকিউরিটি প্রশ্নের উত্তর) */
  securityAnswer?: unknown
  [key: string]: unknown
}

const GROUP_PRIORITY: Record<string, number> = { FOOD: 0, HEAVY: 1, FRAGILE: 2, REGULAR: 3 }

const ITEMS_SELECT = {
  id: true, productId: true, variantId: true, productNameSnapshot: true,
  quantity: true, unitName: true, unitPrice: true, lineTotal: true, savingsAmount: true,
} as const

/** registry.push.orders — পুরো বিজনেস লজিক এখানে */
export async function createOrderHook(mutation: SyncMutation, ctx: PushContext): Promise<SyncMutationResult> {
  const base: SyncMutationResult = { id: mutation.id, status: 'rejected' }
  try {
    if (mutation.op !== 'insert') {
      return { ...base, message: 'অর্ডার শুধু insert হয় — বদল করতে স্টাফ প্যানেল ব্যবহার করুন' }
    }
    const raw = (mutation.row ?? {}) as RawOrderRow

    // ─── ভ্যালিডেশন ────────────────────────────────────────────────────────
    const idempotencyKey =
      typeof raw.idempotencyKey === 'string' && raw.idempotencyKey.length >= 8 && raw.idempotencyKey.length <= 64
        ? raw.idempotencyKey
        : null
    if (!idempotencyKey) return { ...base, message: 'idempotencyKey প্রয়োজন (অফলাইন রিট্রাই-সেফটির জন্য)' }

    if (!Array.isArray(raw.items) || raw.items.length < 1 || raw.items.length > 50) {
      return { ...base, message: 'অর্ডারে ১-৫০টি আইটেম হতে হবে' }
    }
    const paymentMethod = raw.paymentMethod === 'COD' || raw.paymentMethod === 'DUE' || raw.paymentMethod === 'WALLET' ? raw.paymentMethod : null
    if (!paymentMethod) return { ...base, message: 'পেমেন্ট মেথড COD/DUE/WALLET হতে হবে' }

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: ctx.userId },
      select: { id: true, zoneId: true, creditLimit: true, dueBalance: true, isActive: true, isBlocked: true, isVerified: true, name: true },
    })
    if (!user.isActive || user.isBlocked) return { ...base, message: 'অ্যাকাউন্ট সক্রিয় নয়' }

    // ─── প্রথম অর্ডার ভেরিফিকেশন (§৩ — OTP নেই) ────────────────────────────
    // অযাচাইকৃত কাস্টমারের প্রথম অর্ডারে সিকিউরিটি প্রশ্নের উত্তর মিলতে হবে;
    // সঠিক হলে isVerified=true (স্থায়ী) — পরের অর্ডারে আর লাগবে না।
    if (!user.isVerified) {
      const priorOrders = await prisma.order.count({ where: { customerId: ctx.userId } })
      if (priorOrders === 0) {
        const questions = await prisma.securityQuestion.findMany({ where: { userId: ctx.userId }, select: { id: true, answerHash: true } })
        if (questions.length === 0) {
          return { ...base, message: 'প্রথম অর্ডারের আগে প্রোফাইলে সিকিউরিটি প্রশ্ন সেট করুন (পাসওয়ার্ড রিসেটের জন্যও লাগবে)' }
        }
        const answer = typeof raw.securityAnswer === 'string' ? raw.securityAnswer.trim() : ''
        if (!answer) {
          return { ...base, message: 'প্রথম অর্ডার — নিশ্চিত করতে সিকিউরিটি প্রশ্নের উত্তর দিন' }
        }
        const matched = await Promise.all(questions.map((q) => verifyAnswer(answer, q.answerHash)))
        if (!matched.some(Boolean)) {
          audit({ action: 'FIRST_ORDER_VERIFY_FAIL', actorId: ctx.userId, entityType: 'user', entityId: ctx.userId })
          return { ...base, message: 'সিকিউরিটি উত্তর মিলেনি — আবার চেষ্টা করুন' }
        }
        await prisma.user.update({ where: { id: ctx.userId }, data: { isVerified: true, verifiedAt: ctx.now } })
        audit({ action: 'CUSTOMER_VERIFIED_FIRST_ORDER', actorId: ctx.userId, entityType: 'user', entityId: ctx.userId })
      }
    }

    // লোকেশন (ঐচ্ছিক কিন্তু থাকলে নিজের হতে হবে)
    let locationId: string | null = null
    if (typeof raw.locationId === 'string' && isValidId(raw.locationId)) {
      const loc = await prisma.customerLocation.findUnique({ where: { id: raw.locationId }, select: { id: true, customerId: true } })
      if (!loc || loc.customerId !== ctx.userId) return { ...base, message: 'লোকেশন পাওয়া যায়নি বা আপনার নয়' }
      locationId = loc.id
    }

    // ─── আইটেম রেজলভ (সার্ভার-ট্রাস্টেড দাম) ────────────────────────────────
    type Resolved = {
      productId: string
      variantId: string | null
      productName: string
      quantity: number
      unitName: string
      unitPrice: Prisma.Decimal
      retail: Prisma.Decimal
      savings: Prisma.Decimal
      stockMode: string
      variantStock: number | null
      deliveryGroup: string
    }
    const resolved: Resolved[] = []
    const seen = new Set<string>()
    let subtotal = new Prisma.Decimal(0)
    let savingsTotal = new Prisma.Decimal(0)

    for (const it of raw.items as RawItem[]) {
      const qty = Math.trunc(Number(it.quantity))
      if (!Number.isFinite(qty) || qty < 1 || qty > 999) return { ...base, message: 'পরিমাণ ১-৯৯৯ হতে হবে' }
      const productId = typeof it.productId === 'string' ? it.productId : ''
      const variantId = typeof it.variantId === 'string' && isValidId(it.variantId) ? it.variantId : null
      const key = `${productId}:${variantId ?? '-'}`
      if (seen.has(key)) return { ...base, message: 'একই আইটেম দুইবার — পরিমাণ বাড়ান' }
      seen.add(key)

      const product = await prisma.product.findUnique({
        where: { id: productId },
        include: { category: { select: { deliveryGroup: true } }, variants: variantId ? { where: { id: variantId } } : undefined },
      })
      if (!product || !product.isActive) return { ...base, message: 'কিছু প্রোডাক্ট এখন পাওয়া যাচ্ছে না' }
      if (product.stockMode === 'DEMAND_ONLY') {
        return { ...base, message: `${product.title} — ডিমান্ড কিউতে আছে, এখনো বিক্রি হয় না` }
      }

      const variant = variantId && product.variants ? product.variants[0] : null
      if (variantId && !variant) return { ...base, message: 'ভ্যারিয়েন্ট পাওয়া যায়নি' }
      if (variant && !variant.isActive) return { ...base, message: `${product.title} — এই প্যাক বন্ধ` }

      const unitPrice = variant ? variant.price : product.currentPrice
      const retail = product.retailPrice
      const savings = retail.gt(unitPrice) ? retail.sub(unitPrice).mul(qty) : new Prisma.Decimal(0)
      subtotal = subtotal.add(unitPrice.mul(qty))
      savingsTotal = savingsTotal.add(savings)

      resolved.push({
        productId: product.id,
        variantId: variant?.id ?? null,
        productName: product.title,
        quantity: qty,
        unitName: variant?.unitName ?? 'পিস',
        unitPrice,
        retail,
        savings,
        stockMode: product.stockMode,
        variantStock: variant?.stockQty ?? null,
        deliveryGroup: product.category.deliveryGroup,
      })
    }

    // ─── জোন + ডেলিভারি চার্জ ──────────────────────────────────────────────
    const zoneId = typeof raw.zoneId === 'string' && isValidId(raw.zoneId) ? raw.zoneId : user.zoneId
    let zone: { id: string; deliveryCharge: Prisma.Decimal; minOrder: Prisma.Decimal; freeDeliveryThreshold: Prisma.Decimal } | null = null
    if (zoneId) zone = await prisma.zone.findFirst({ where: { id: zoneId, isActive: true } })
    if (zone && subtotal.lt(zone.minOrder)) {
      return { ...base, message: `এই জোনে সর্বনিম্ন অর্ডার ৳${zone.minOrder}` }
    }
    const deliveryChargeBase =
      zone && zone.freeDeliveryThreshold.gt(0) && subtotal.gte(zone.freeDeliveryThreshold)
        ? new Prisma.Decimal(0)
        : (zone?.deliveryCharge ?? new Prisma.Decimal(0))

    // ─── কুপন যাচাই + ছাড় হিসাব (সার্ভার-ট্রাস্টেড) ────────────────────────────────
    let couponCode: string | null = null
    let discountAmount = new Prisma.Decimal(0)
    let deliveryCharge = deliveryChargeBase
    const rawCoupon = typeof raw.couponCode === 'string' ? raw.couponCode.trim().toUpperCase() : ''
    if (rawCoupon) {
      const coupon = await prisma.coupon.findUnique({ where: { code: rawCoupon } })
      if (!coupon || !coupon.isActive) return { ...base, message: `কুপন '${rawCoupon}' চলছে না` }
      const t = ctx.now.getTime()
      if (coupon.startsAt && coupon.startsAt.getTime() > t) return { ...base, message: `কুপন '${rawCoupon}' এখনো চালু হয়নি` }
      if (coupon.endsAt && coupon.endsAt.getTime() < t) return { ...base, message: `কুপন '${rawCoupon}' এর মেয়াদ শেষ` }
      if (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) {
        return { ...base, message: `কুপন '${rawCoupon}' এর ব্যবহার সীমা শেষ` }
      }
      if (subtotal.lt(coupon.minOrder)) {
        return { ...base, message: `কুপন '${rawCoupon}' এর জন্য সর্বনিম্ন অর্ডার ৳${coupon.minOrder}` }
      }
      const pastUses = await prisma.order.count({
        where: { customerId: ctx.userId, couponCode: coupon.code, status: { notIn: ['CANCELLED'] } },
      })
      if (pastUses >= coupon.perUserLimit) {
        return { ...base, message: `কুপন '${rawCoupon}' আগেই ব্যবহার করেছেন` }
      }
      if (coupon.type === 'PERCENT') {
        let d = subtotal.mul(coupon.value).div(100)
        if (coupon.maxDiscount != null && d.gt(coupon.maxDiscount)) d = coupon.maxDiscount
        if (d.gt(subtotal)) d = subtotal
        discountAmount = d
      } else if (coupon.type === 'FLAT') {
        discountAmount = coupon.value.gt(subtotal) ? subtotal : coupon.value
      } else if (coupon.type === 'FREE_DELIVERY') {
        deliveryCharge = new Prisma.Decimal(0)
      }
      couponCode = coupon.code
    }

    const total = subtotal.add(deliveryCharge).sub(discountAmount)

    // ডেলিভারি গ্রুপ — সবচেয়ে স্পেশাল গ্রুপটা জেতে (FOOD > HEAVY > FRAGILE > REGULAR)
    const deliveryGroup = resolved.reduce(
      (best, r) => ((GROUP_PRIORITY[r.deliveryGroup] ?? 9) < (GROUP_PRIORITY[best] ?? 9) ? r.deliveryGroup : best),
      'REGULAR',
    )

    // ─── স্টক যাচাই (TRACKED) ──────────────────────────────────────────────
    for (const r of resolved) {
      if (r.stockMode === 'TRACKED' && r.variantId && (r.variantStock ?? 0) < r.quantity) {
        return { ...base, message: `${r.productName} — স্টক সীমিত (বাকি ${r.variantStock ?? 0})` }
      }
    }

    // ─── পেমেন্ট যাচাই ─────────────────────────────────────────────────────
    let wallet: { id: string; balance: Prisma.Decimal } | null = null
    if (paymentMethod === 'WALLET') {
      wallet = await prisma.walletAccount.findUnique({ where: { userId: ctx.userId } })
      if (!wallet || wallet.balance.lt(total)) {
        return { ...base, message: `ওয়ালেট ব্যালেন্স যথেষ্ট নয় (দরকার ৳${total}, আছে ৳${wallet?.balance ?? 0})` }
      }
    }
    if (paymentMethod === 'DUE') {
      if (user.creditLimit.lte(0)) return { ...base, message: 'বাকি খাতার লিমিট নেই — COD বা ওয়ালেট ব্যবহার করুন' }
      if (user.dueBalance.add(total).gt(user.creditLimit)) {
        return { ...base, message: `বাকির লিমিট ছাড়িয়ে যাচ্ছে (লিমিট ৳${user.creditLimit}, বাকি ৳${user.dueBalance})` }
      }
    }

    // ─── এক ট্রানজেকশনে সব লেখা ────────────────────────────────────────────
    const deviceTime = clampTimestamp(new Date(mutation.updatedAt), { now: ctx.now, futureSkewMs: ctx.futureSkewMs })
    const now = ctx.now
    const orderId = mutation.rowId
    const orderNo = newOrderNo()
    const deliveryOtp = String(Math.floor(100000 + Math.random() * 900000))
    const wasOffline = now.getTime() - deviceTime.getTime() > 5000

    await prisma.$transaction(async (tx) => {
      const order = await tx.order.create({
        data: {
          id: orderId,
          orderNo,
          customerId: ctx.userId,
          locationId,
          zoneId: zone?.id ?? null,
          status: 'PENDING',
          deliveryGroup: deliveryGroup as never,
          subtotal,
          deliveryCharge,
          total,
          savingsAmount: savingsTotal.add(discountAmount),
          ...(couponCode ? { couponCode } : {}),
          discountAmount,
          paymentMethod: paymentMethod as never,
          idempotencyKey,
          createdOfflineAt: wasOffline ? deviceTime : null,
          notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 500) : null,
          deliveryOtp,
          createdAt: now,
          updatedAt: now,
        },
      })

      for (const r of resolved) {
        await tx.orderItem.create({
          data: {
            id: newId(),
            orderId: order.id,
            productId: r.productId,
            variantId: r.variantId,
            productNameSnapshot: r.productName,
            quantity: r.quantity,
            unitName: r.unitName,
            unitPrice: r.unitPrice,
            lineTotal: r.unitPrice.mul(r.quantity),
            retailPriceSnapshot: r.retail,
            savingsAmount: r.savings,
          },
        })
        if (r.variantId) {
          await tx.ledgerMovement.create({
            data: {
              id: newId(),
              type: 'SALE',
              productId: r.productId,
              variantId: r.variantId,
              quantity: r.quantity,
              unitName: r.unitName,
              referenceType: 'ORDER',
              referenceId: order.id,
              note: `অর্ডার ${orderNo}`,
              actorId: ctx.userId,
              createdAt: now,
            },
          })
          if (r.stockMode === 'TRACKED') {
            await tx.productVariant.update({
              where: { id: r.variantId },
              data: { stockQty: { decrement: r.quantity }, updatedAt: now },
            })
          }
        }
        // সোশ্যাল প্রুফ — বিক্রি সংখ্যা বাড়ে (Daraz-স্টাইল "X sold")
        await tx.product.update({
          where: { id: r.productId },
          data: { soldCount: { increment: r.quantity }, updatedAt: now },
        })
      }

      await tx.orderTimeline.create({
        data: {
          id: newId(),
          orderId: order.id,
          fromStatus: null,
          toStatus: 'PENDING',
          actorId: ctx.userId,
          actorRole: 'customer',
          note: wasOffline ? 'অফলাইনে তৈরি অর্ডার সিঙ্ক হলো' : 'অর্ডার প্লেস হয়েছে',
          createdAt: now,
        },
      })

      if (savingsTotal.gt(0)) {
        await tx.savingsLog.create({
          data: { id: newId(), userId: ctx.userId, orderId: order.id, amount: savingsTotal, createdAt: now },
        })
        await tx.user.update({ where: { id: ctx.userId }, data: { totalSaved: { increment: Number(savingsTotal) } } })
      }

      if (paymentMethod === 'WALLET' && wallet) {
        await tx.walletAccount.update({
          where: { id: wallet.id },
          data: { balance: { decrement: Number(total) }, updatedAt: now },
        })
        await tx.walletTxn.create({
          data: {
            id: newId(),
            accountId: wallet.id,
            type: 'ORDER_PAYMENT',
            status: 'AVAILABLE',
            amount: total,
            orderId: order.id,
            idempotencyKey: `orderpay:${order.id}`,
            note: `অর্ডার ${orderNo} পেমেন্ট`,
            createdAt: now,
            updatedAt: now,
          },
        })
      }

      if (paymentMethod === 'DUE') {
        await tx.dueLedger.create({
          data: {
            id: newId(),
            customerId: ctx.userId,
            orderId: order.id,
            amount: total,
            status: 'UNPAID',
            createdAt: now,
            updatedAt: now,
          },
        })
        await tx.user.update({ where: { id: ctx.userId }, data: { dueBalance: { increment: Number(total) } } })
      }

      if (couponCode && discountAmount.gt(0)) {
        await tx.coupon.update({ where: { code: couponCode }, data: { usedCount: { increment: 1 }, updatedAt: now } })
      }

      void order
    }, { timeout: 30_000, maxWait: 10_000 })

    const full = await prisma.order.findUnique({
      where: { id: orderId },
      include: { items: { select: ITEMS_SELECT } },
    })
    return { id: mutation.id, status: 'applied', serverRow: full }
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code === 'P2002') {
      // idempotencyKey দ্বন্দ্ব — আগের অর্ডারই ফেরত (অফলাইন রিট্রাই-সেফ)
      const key = (mutation.row as RawOrderRow | undefined)?.idempotencyKey
      if (typeof key === 'string') {
        const dup = await prisma.order.findUnique({
          where: { idempotencyKey: key },
          include: { items: { select: ITEMS_SELECT } },
        })
        if (dup) return { id: mutation.id, status: 'duplicate', serverRow: dup, message: 'অর্ডার আগেই গ্রহণ হয়েছে' }
      }
      return { id: mutation.id, status: 'rejected', message: 'ডুপ্লিকেট অর্ডার' }
    }
    if (e instanceof AppError) return { ...base, message: e.message }
    console.error('[rizqo] order hook error:', e)
    return { ...base, message: 'অর্ডার প্রক্রিয়াকরণে সমস্যা — আবার চেষ্টা হবে' }
  }
}
