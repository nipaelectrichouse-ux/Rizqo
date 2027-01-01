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
 *   (বাকি খাতা / DUE পেমেন্ট সিস্টেম বাদ — শুধু COD ও ওয়ালেট)
 *
 * idempotencyKey unique — অফলাইন রিট্রাই-সেফ (P2002 → duplicate + serverRow)।
 * কুপন: raw.couponCode সার্ভারে যাচাই → discountAmount + usedCount increment।
 */
import { prisma } from '@/lib/prisma'
import { AppError } from '@/lib/api'
import { newId, newOrderNo, newOtp, isValidId } from '@/lib/id'
import { clampTimestamp } from '@/lib/sync/sanitizer'
import { verifyAnswer } from '@/lib/auth/password'
import { audit } from '@/lib/audit'
import { getGrowthUncached } from '@/lib/growth'
import { matchZone } from '@/lib/geo'
import { activeDealMapsByForm } from '@/lib/deals'
import { dealUnitPrice, tokensForTk } from '@/lib/format'
import type { SyncMutation, SyncMutationResult, PushContext } from '@/lib/sync/types'
import { Prisma } from '@/generated/prisma/client'

interface RawItem {
  productId?: unknown
  variantId?: unknown
  quantity?: unknown
  /** ক্লোন-ফর্ম (রুপ ২) — true হলে এই লাইন টোকেনে কাটা হবে; যাচাই: পণ্যটি চালু
   *  টোকেন-ডিলে থাকতে হবে। false/absent = অরিজিনাল-ফর্ম (টাকায়)। */
  paidWithTokens?: unknown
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
  /** রিজকো পয়েন্ট বদলানো — কত পয়েন্ট কেটে টাকায় ছাড় হবে (সার্ভার যাচাই করে) */
  redeemPoints?: unknown
  [key: string]: unknown
}

const GROUP_PRIORITY: Record<string, number> = { FOOD: 0, HEAVY: 1, FRAGILE: 2, REGULAR: 3 }

const ITEMS_SELECT = {
  id: true, productId: true, variantId: true, productNameSnapshot: true,
  quantity: true, unitName: true, unitPrice: true, lineTotal: true, savingsAmount: true,
  paidWithTokens: true, tokensPaid: true, // টোকেন-লাইন পরিচয় — ক্লায়েন্ট পুলে দেখাবে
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
    // নিয়ম: ক্লায়েন্ট যে-কোনো ৮–১২৮ অক্ষরের কী দিলে সেটাই; না দিলে rowId থেকে
    // ডিটারমিনিস্টিক কী জেনারেট — পুরনো ভার্সনের কিউ-হওয়া অর্ডারও নিরাপদে গ্রহণ হয়
    // (পুরনো বিল্ডে কী ছিল না / ৭৯-অক্ষরের ছিল — সেগুলো এখানেই আনব্লক হয়)।
    let idempotencyKey =
      typeof raw.idempotencyKey === 'string' && raw.idempotencyKey.length >= 8 && raw.idempotencyKey.length <= 128
        ? raw.idempotencyKey
        : null
    if (!idempotencyKey) idempotencyKey = `ord-${mutation.rowId}`

    if (!Array.isArray(raw.items) || raw.items.length < 1 || raw.items.length > 50) {
      return { ...base, message: 'অর্ডারে ১-৫০টি আইটেম হতে হবে' }
    }
    // বাকি খাতা (DUE) ও ওয়ালেট-পেমেন্ট বাদ — পেমেন্ট শুধু COD
    const paymentMethod = raw.paymentMethod === 'COD' ? 'COD' : null
    if (!paymentMethod) return { ...base, message: 'পেমেন্ট মেথড COD (ক্যাশ অন ডেলিভারি) হতে হবে' }

    const user = await prisma.user.findUnique({
      where: { id: ctx.userId },
      select: { id: true, zoneId: true, isActive: true, isBlocked: true, isVerified: true, name: true, pointsBalance: true },
    })
    // findUniqueOrThrow বাদ — ইউজার ডিলিট হলে P2025 ক্র্যাশ না হয়ে পরিষ্কার রিজেক্ট
    if (!user) return { ...base, message: 'অ্যাকাউন্ট পাওয়া যায়নি — আবার লগইন করুন' }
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

    // লোকেশন (ঐচ্ছিক কিন্তু থাকলে নিজের হতে হবে) — স্ন্যাপশটের জন্য ঠিকানাও আনি
    let locationId: string | null = null
    let locationSnapshot: { address: string | null; lat: number | null; lng: number | null } | null = null
    if (typeof raw.locationId === 'string' && isValidId(raw.locationId)) {
      const loc = await prisma.customerLocation.findUnique({ where: { id: raw.locationId }, select: { id: true, customerId: true, address: true, lat: true, lng: true } })
      if (!loc || loc.customerId !== ctx.userId) return { ...base, message: 'লোকেশন পাওয়া যায়নি বা আপনার নয়' }
      locationId = loc.id
      locationSnapshot = { address: loc.address, lat: loc.lat, lng: loc.lng }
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
      tokenOnly: boolean // ক্লোন-ফর্ম লাইন — টোকেনেই কাটা হবে (টাকার বিলে আসবে না)
      freeDeliveryDeal: boolean // ডিলে ফ্রি-ডেলিভারি টগল থাকলে অর্ডারের ডেলিভারি ফ্রি
      tokensPaid: number // ক্লোন-লাইনে কাটা টোকেন (growth rate × ডিল-দাম × qty)
    }
    const resolved: Resolved[] = []
    const seen = new Set<string>()
    let subtotal = new Prisma.Decimal(0) // টাকায় পেমেন্ট হবে — ক্লোন(টোকেন)-লাইন এখানে নেই
    let savingsTotal = new Prisma.Decimal(0)
    let tokensCost = 0 // ক্লোন-লাইনে কাটা মোট টোকেন
    // চালু ফ্ল্যাশ ডিল — নির্বাচিত পণ্যেই ডিল-দাম/ফ্রি-ডেলিভারি/টোকেন-অনলি প্রযোজ্য।
    // ক্লোন-সিস্টেম: টোকেন-ডিলের পণ্যের ২টা রুপ — (১) অরিজিনাল: টাকায়, স্বাভাবিক দামে
    // (ডিল-ছাড় নেই), (২) ক্লোন: শুধু টোকেনে, ডিল-দামে। ডিল শেষ হলে ক্লোন অটো-গায়েব।
    // ফর্ম-ভিত্তিক ম্যাপ — এক পণ্য টাকা-ডিল + টোকেন-ডিল দুটোতেই থাকলে ক্লায়েন্ট যে-ফর্ম
    // চেয়েছে সে-ফর্মের ডিলই বিল হয় (স্টোরফ্রন্ট সেকশনের সাথে হুবহু মিলে)।
    const dealMaps = await activeDealMapsByForm()
    // গ্রোথ-কনফিগ আগেই আনি — টোকেন-রেট আইটেম-লুপেই লাগে (ক্লোন-লাইনের tokensPaid)
    const growthCfg = await getGrowthUncached()
    const tokenRate = Math.max(1, growthCfg.points.pointsPerTaka)

    // প্রথমে সব আইটেম ভ্যালিডেট + productId সংগ্রহ — তারপর এক কুয়েরিতে সব প্রোডাক্ট
    // (আগে প্রতি আইটেমে ১টি করে sequential কুয়েরি ছিল — ৫০ আইটেমে ৫০ রাউন্ড-ট্রিপ,
    // TiDB-তে ২-৫ সেকেন্ড লাগত — অর্ডার-সিঙ্ক ধীর হওয়ার আসল কারণগুলোর একটা)
    interface PendingItem { productId: string; variantId: string | null; qty: number; tokenForm: boolean }
    const pending: PendingItem[] = []
    for (const it of raw.items as RawItem[]) {
      const qty = Math.trunc(Number(it.quantity))
      if (!Number.isFinite(qty) || qty < 1 || qty > 999) return { ...base, message: 'পরিমাণ ১-৯৯৯ হতে হবে' }
      const productId = typeof it.productId === 'string' ? it.productId : ''
      const variantId = typeof it.variantId === 'string' && isValidId(it.variantId) ? it.variantId : null
      const tokenForm = it.paidWithTokens === true
      // একই পণ্যের অরিজিনাল(টাকা)-ফর্ম ও ক্লোন(টোকেন)-ফর্ম দুটোই এক অর্ডারে থাকতে পারে —
      // কী-তে ফর্মও ধরা হয়, নইলে দ্বিতীয় ফর্মটা 'একই আইটেম দুইবার' রিজেক্ট খায়
      const key = `${productId}:${variantId ?? '-'}:${tokenForm ? 'T' : 'K'}`
      if (seen.has(key)) return { ...base, message: 'একই আইটেম দুইবার — পরিমাণ বাড়ান' }
      seen.add(key)
      pending.push({ productId, variantId, qty, tokenForm })
    }
    const productIds = [...new Set(pending.map((p) => p.productId))]
    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      include: { category: { select: { deliveryGroup: true } }, variants: { where: { isActive: true } } },
    })
    const productMap = new Map(products.map((p) => [p.id, p]))

    for (const { productId, variantId, qty, tokenForm: wantsTokens } of pending) {
      const product = productMap.get(productId)
      if (!product || !product.isActive) return { ...base, message: 'কিছু প্রোডাক্ট এখন পাওয়া যাচ্ছে না' }
      if (product.stockMode === 'DEMAND_ONLY') {
        return { ...base, message: `${product.title} — ডিমান্ড কিউতে আছে, এখনো বিক্রি হয় না` }
      }

      // ভ্যারিয়েন্ট রেজলভ — সার্ভার-ট্রাস্টেড:
      //  - variantId দেওয়া থাকলে সেটাই
      //  - না দিলে প্রোডাক্টে ঠিক ১টি অ্যাক্টিভ ভ্যারিয়েন্ট থাকলে সেটি (স্টক-কমাও ঠিকভাবে হয়)
      const variants = variantId ? product.variants.filter((v) => v.id === variantId) : product.variants
      const variant = variantId ? (variants[0] ?? null) : (product.variants.length === 1 ? product.variants[0] : null)
      if (variantId && !variant) return { ...base, message: 'ভ্যারিয়েন্ট পাওয়া যায়নি' }
      if (variant && !variant.isActive) return { ...base, message: `${product.title} — এই প্যাক বন্ধ` }

      // দাম-নিয়ম (সার্ভার-ট্রাস্টেড):
      //  - টাকা-ডিল (tokenOnly=false) → ডিল-দামে টাকায় (আগের মতো)
      //  - টোকেন-ডিল + ক্লায়েন্ট ক্লোন-ফর্ম চেয়েছে → ডিল-দাম, লাইনটা শুধু টোকেনে কাটা হবে
      //  - টোকেন-ডিল + টাকা-ফর্ম → অরিজিনাল স্বাভাবিক দামে (ডিল-ছাড় শুধু ক্লোনে)
      //  - ডিল নেই → স্বাভাবিক দাম (product.tokenOnly লেগেসি ফ্ল্যাগ আর কিছু চালায় না)
      let unitPrice = variant ? variant.price : product.currentPrice
      const deal = wantsTokens ? dealMaps.token.get(productId) : dealMaps.money.get(productId)
      const tokenLine = (deal?.tokenOnly ?? false) && wantsTokens
      // ডিল শেষ/বন্ধ হলে স্টেল ক্লোন-লাইন চুপচাপ টাকায় বদলানো নয় — পরিষ্কার রিজেক্ট,
      // নইলে কাস্টমার টোকেন-দাম দেখে অর্ডার করে পুরো টাকার বিল পায় (ওভারচার্জ বাগ)
      if (wantsTokens && !tokenLine) {
        return { ...base, message: 'টোকেন-ডিল শেষ — এই পণ্য এখন টোকেনে কেনা যাচ্ছে না। কার্ট থেকে সরিয়ে টাকা-ফর্মে আবার যোগ করুন' }
      }
      if (deal && (!deal.tokenOnly || tokenLine)) {
        unitPrice = new Prisma.Decimal(dealUnitPrice(Number(unitPrice), deal))
      }
      const retail = product.retailPrice
      const savings = retail.gt(unitPrice) ? retail.sub(unitPrice).mul(qty) : new Prisma.Decimal(0)
      const lineTokens = tokenLine ? tokensForTk(Number(unitPrice) * qty, tokenRate) : 0
      if (tokenLine) {
        // ক্লোন-লাইন — টাকার সাবটোটালে আসবে না; শুধু টোকেনে (সিস্টেম বন্ধ থাকলে রিজেক্ট)
        if (!growthCfg.points.enabled) {
          return { ...base, message: 'টোকেন-ডিল এখন কিনা যাচ্ছে না — টোকেন সিস্টেম বন্ধ আছে' }
        }
        tokensCost += lineTokens
      } else {
        // অরিজিনাল(টাকা)-লাইন — ক্লোন-লাইন আগে এখানে যোগ হয়ে যেত, ফলে কাস্টমার
        // টোকেন + টাকা দুইবারই দিত (ক্রিটিক্যাল ওভারচার্জ)। এখন শুধু টাকা-লাইন যোগ হয়।
        subtotal = subtotal.add(unitPrice.mul(qty))
      }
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
        variantStock: variant ? variant.stockQty : (product.stockMode === 'TRACKED' ? product.stockQty : null),
        deliveryGroup: product.category.deliveryGroup,
        tokenOnly: tokenLine,
        freeDeliveryDeal: deal?.freeDelivery ?? false,
        tokensPaid: lineTokens,
      })
    }

    // ─── জোন + ডেলিভারি চার্জ (অটো-ম্যাচিং সহ) ────────────────────────────────────
    // (growthCfg উপরেই আনা হয়েছে — ক্লোন-লাইনের টোকেন-রেটের জন্য)
    const activeZones = await prisma.zone.findMany({ where: { isActive: true } })
    // প্রায়োরিটি: (১) চেকআউট থেকে বাছা জোন → (২) ঠিকানা-পিনের অটো-ম্যাচ → (৩) ইউজারের অ্যাসাইন জোন
    const rawZoneId = typeof raw.zoneId === 'string' && isValidId(raw.zoneId) ? raw.zoneId : null
    let zone: (typeof activeZones)[number] | null = rawZoneId ? (activeZones.find((z) => z.id === rawZoneId) ?? null) : null
    if (!zone && locationSnapshot?.lat != null && locationSnapshot?.lng != null) {
      // ঠিকানার পিন কোনো জোনের ব্যাসার্ধে পড়লে সেই জোনের চার্জ অটো লাগবে —
      // কাস্টমার জোন না বুঝলেও ভুল চার্জ হবে না (একই নিয়ম চেকআউট প্রিভিউতেও)
      const m = matchZone(locationSnapshot.lat, locationSnapshot.lng, activeZones)
      if (m) zone = m.zone
    }
    if (!zone && !rawZoneId && user.zoneId) {
      zone = activeZones.find((z) => z.id === user.zoneId) ?? null
    }
    // মিনিমাম-অর্ডার মাপা হয় টাকা-সাবটোটাল + ক্লোন-লাইনের টোকেনের টাকা-মান মিলিয়ে —
    // নইলে সব-টোকেন অর্ডার (subtotal=০) কোনো জোনেই কেনা যেত না
    const cashEquivalentTk = subtotal.add(new Prisma.Decimal(Math.floor(tokensCost / tokenRate)))
    let deliveryChargeBase: Prisma.Decimal
    if (zone) {
      if (cashEquivalentTk.lt(zone.minOrder)) {
        return { ...base, message: `এই জোনে সর্বনিম্ন অর্ডার ৳${zone.minOrder}` }
      }
      deliveryChargeBase =
        zone.freeDeliveryThreshold.gt(0) && subtotal.gte(zone.freeDeliveryThreshold)
          ? new Prisma.Decimal(0)
          : zone.deliveryCharge
    } else {
      // সব জোনের বাইরে — অর্ডার আর রিজেক্ট হয় না; অ্যাডমিন-সেট কাস্টম চার্জ লাগে
      // (ERP হরমোজি-ট্যাব → ডেলিভারি সেকশনে বদলানো যায়)
      const oc = growthCfg.delivery
      if (oc.outsideMinOrder > 0 && cashEquivalentTk.lt(oc.outsideMinOrder)) {
        return { ...base, message: `জোনের বাইরের ডেলিভারিতে সর্বনিম্ন অর্ডার ৳${oc.outsideMinOrder}` }
      }
      deliveryChargeBase = new Prisma.Decimal(oc.outsideCharge)
    }
    // ডিলের ফ্রি-ডেলিভারি — অর্ডারে অন্তত একটি নির্বাচিত-ডিল পণ্য থাকলে ডেলিভারি ফ্রি
    if (deliveryChargeBase.gt(0) && resolved.some((r) => r.freeDeliveryDeal)) {
      deliveryChargeBase = new Prisma.Decimal(0)
    }
    // ফ্রি-ডেলিভারি সর্বনিম্ন কামাই (ERP হরমোজি-ট্যাব → ডেলিভারি) —
    // টাকার-সাবটোটাল ≥ X ৳ অথবা ক্লোন-লাইনে কাটা টোকেন ≥ X টোকেন (টোকেন-এককেই মেপা) হলে ফ্রি
    const fdm = growthCfg.delivery
    if (
      deliveryChargeBase.gt(0)
      && ((fdm.freeDeliveryMinTk > 0 && subtotal.gte(fdm.freeDeliveryMinTk))
        || (fdm.freeDeliveryMinTokens > 0 && tokensCost >= fdm.freeDeliveryMinTokens))
    ) {
      deliveryChargeBase = new Prisma.Decimal(0)
    }

    // ─── কুপন যাচাই + ছাড় হিসাব (সার্ভার-ট্রাস্টেড) ────────────────────────────────
    let couponCode: string | null = null
    let discountAmount = new Prisma.Decimal(0)
    let deliveryCharge = deliveryChargeBase
    let couponUsageLimit: number | null = null
    let couponPerUserLimit: number | null = null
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
      if (cashEquivalentTk.lt(coupon.minOrder)) {
        return { ...base, message: `কুপন '${rawCoupon}' এর জন্য সর্বনিম্ন অর্ডার ৳${coupon.minOrder}` }
      }
      const pastUses = await prisma.order.count({
        where: { customerId: ctx.userId, couponCode: coupon.code, status: { notIn: ['CANCELLED'] } },
      })
      // perUserLimit = 0 → আনলিমিটেড (আগে ০ দিলে কুপন চিরকাল ব্যবহার-অযোগ্য হয়ে যেত)
      if (coupon.perUserLimit > 0 && pastUses >= coupon.perUserLimit) {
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
      // ট্রানজেকশনের ভেতরে guarded usedCount-বৃদ্ধির জন্য usageLimit মনে রাখা
      couponUsageLimit = coupon.usageLimit
      // প্রতি-ইউজার সীমাও ট্রানজেকশনের ভেতরে পুনঃযাচাই করা হবে (রেস-বাইপাস আটকায়)
      couponPerUserLimit = coupon.perUserLimit
    }

    // ─── (টোকেন-কস্ট আইটেম-লুপেই হিসাব হয় — tokensCost উপরে জমে) ────

    // ─── রিজকো টোকেন রিডেম্পশন (Hormozi loyalty — সার্ভার-ট্রাস্টেড) ────────────
    // ক্লায়েন্ট শুধু ইচ্ছামতো টোকেন পাঠায়; ব্যালেন্স/মিনিমাম/ক্যাপ/কনভার্সন সব
    // সার্ভার মিলিয়ে নেয় — ক্যাপ ছাড়ালে ক্যাপে রেখে বাকি টোকেন ব্যালেন্সে থাকে।
    let pointsRedeemed = 0
    let pointsDiscount = new Prisma.Decimal(0)
    if (growthCfg.points.enabled) {
      const rp = Math.trunc(Number(raw.redeemPoints ?? 0))
      if (Number.isFinite(rp) && rp > 0) {
        if (rp + tokensCost > user.pointsBalance) {
          return { ...base, message: `টোকেন ব্যালেন্স যথেষ্ট নয় — আছে ${user.pointsBalance} টোকেন${tokensCost > 0 ? ` (টোকেন-অনলি পণ্যে দরকার ${tokensCost})` : ''}` }
        }
        if (rp < growthCfg.points.minRedeemPoints) {
          return { ...base, message: `ন্যূনতম ${growthCfg.points.minRedeemPoints} টোকেন থেকে বদলানো যায়` }
        }
        const rate = Math.max(1, growthCfg.points.pointsPerTaka)
        let takaVal = Math.floor(rp / rate) // X পয়েন্ট = ১ টাকা
        const cap = Math.floor((Number(subtotal) * growthCfg.points.maxRedeemPct) / 100)
        if (takaVal > cap) takaVal = Math.max(0, cap)
        // কুপন-ছাড়ের পরে বকেয়া (সাবটোটাল + ডেলিভারি − কুপন-ছাড়) — টোকেন-ছাড় এর বেশি খেলে
        // মোট নেতিবাচক হত (আগে ক্লায়েন্ট-প্রিভিউ ৳০ দেখাত, সার্ভার বিল ঋণাত্মক COD বানাত)
        const payableCap = Math.max(0, Number(subtotal) + Number(deliveryCharge) - Number(discountAmount))
        if (takaVal > payableCap) takaVal = Math.min(takaVal, payableCap)
        if (takaVal <= 0) {
          // সব-টোকেন কার্টে টাকা-সাবটোটাল ০ → ক্যাপ ০ — আগে পুরো অর্ডার রিজেক্ট খেত;
          // এখন ছাড়টা চুপচাপ বাদ (টোকেন ব্যালেন্সেই থাকে) — অর্ডার আটকায় না
          pointsRedeemed = 0
          pointsDiscount = new Prisma.Decimal(0)
        } else {
          pointsRedeemed = takaVal * rate // ক্যাপ/রাউন্ডিং সমন্বয় — বাকি পয়েন্ট থাকে
          pointsDiscount = new Prisma.Decimal(takaVal)
        }
      }
    }

    if (tokensCost > user.pointsBalance) {
      return { ...base, message: `টোকেন-অনলি পণ্যের জন্য ব্যালেন্স যথেষ্ট নয় — দরকার ${tokensCost} টোকেন, আছে ${user.pointsBalance}` }
    }
    // নেতিবাচক-বিল বেল্ট-অ্যান্ড-ব্রেসেস — কুপন + টোকেন-ছাড় মিলে বকেয়ার চেয়ে বেশি হলে ০-তে ক্ল্যাম্প
    const total = Prisma.Decimal.max(new Prisma.Decimal(0), subtotal.add(deliveryCharge).sub(discountAmount).sub(pointsDiscount))

    // ডেলিভারি গ্রুপ — সবচেয়ে স্পেশাল গ্রুপটা জেতে (FOOD > HEAVY > FRAGILE > REGULAR)
    const deliveryGroup = resolved.reduce(
      (best, r) => ((GROUP_PRIORITY[r.deliveryGroup] ?? 9) < (GROUP_PRIORITY[best] ?? 9) ? r.deliveryGroup : best),
      'REGULAR',
    )

    // ─── স্টক যাচাই (TRACKED) — ভ্যারিয়েন্ট-লেভেল সবসময়; প্রোডাক্ট-লেভেল শুধু
    // stockQty>0 হলে (নতুন কলামের ডিফল্ট ০ — পুরনো পণ্যের অর্ডার ব্লক হওয়া আটকায়) ──
    for (const r of resolved) {
      if (r.stockMode !== 'TRACKED') continue
      if (r.variantId && (r.variantStock ?? 0) < r.quantity) {
        return { ...base, message: `${r.productName} — স্টক সীমিত (বাকি ${r.variantStock ?? 0})` }
      }
      if (!r.variantId && (r.variantStock ?? 0) > 0 && (r.variantStock ?? 0) < r.quantity) {
        return { ...base, message: `${r.productName} — স্টক সীমিত (বাকি ${r.variantStock ?? 0})` }
      }
    }

    // ─── পেমেন্ট যাচাই — শুধু COD (ওয়ালেট-পেমেন্ট সিস্টেম বাদ) ───────────────────
    // (পুরনো WALLET-অর্ডারের রিফান্ড লজিক status-route-এ রয়ে গেছে — লেগাসি সাপোর্ট)

    // ─── এক ট্রানজেকশনে সব লেখা ────────────────────────────────────────────
    const deviceTime = clampTimestamp(new Date(mutation.updatedAt), { now: ctx.now, futureSkewMs: ctx.futureSkewMs })
    const now = ctx.now
    const orderId = mutation.rowId
    // orderNo-সংঘর্ষ বিরল (~১/৮৮ কোটি/দিন) কিন্তু সংঘর্ষ হলে আগে পুরো অর্ডার
    // 'ডুপ্লিকেট' রিজেক্ট খেয়ে ক্লায়েন্টে মুছে যেত — এখন নতুন নম্বর নিয়ে সার্ভারেই রিট্রাই
    let orderNo = newOrderNo()
    const deliveryOtp = newOtp()
    const wasOffline = now.getTime() - deviceTime.getTime() > 5000

    for (let ordTry = 0; ordTry < 3; ordTry++) {
      try {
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
          pointsEarned: 0, // নিচে হিসাব হয়ে আপডেট হয় — ট্রানজেকশনেই
          pointsRedeemed: tokensCost + pointsRedeemed,
          paymentMethod: paymentMethod as never,
          idempotencyKey,
          createdOfflineAt: wasOffline ? deviceTime : null,
          notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 500) : null,
          deliveryOtp,
          // ঠিকানা-স্ন্যাপশট — সেভ-করা ঠিকানা মুছলেও পুরনো অর্ডারের ডেলিভারি তথ্য থাকবে
          shippingAddress: locationSnapshot?.address ?? null,
          shippingLat: locationSnapshot?.lat ?? null,
          shippingLng: locationSnapshot?.lng ?? null,
          createdAt: now,
          updatedAt: now,
        },
      })

      for (const r of resolved) {
        const itemRow = await tx.orderItem.create({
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
            paidWithTokens: r.tokenOnly,
            tokensPaid: r.tokensPaid,
          },
        })
        // ভ্যারিয়েন্ট-বিহীন পণ্যের বিক্রিও ওয়্যারহাউস লেজারে দৃশ্যমান হোক (variantId null)
        if (!r.variantId) {
          await tx.ledgerMovement.create({
            data: {
              id: newId(),
              type: 'SALE',
              productId: r.productId,
              variantId: null,
              quantity: r.quantity,
              unitName: r.unitName,
              referenceType: 'ORDER',
              referenceId: order.id,
              note: `অর্ডার ${orderNo}`,
              actorId: ctx.userId,
              createdAt: now,
            },
          })
        }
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
            // অ্যাটমিক ডিক্রিমেন্ট — দুটো কনকারেন্ট অর্ডারে স্টক ঋণাত্মক হতে পারে না
            const dec = await tx.productVariant.updateMany({
              where: { id: r.variantId, stockQty: { gte: r.quantity } },
              data: { stockQty: { decrement: r.quantity }, updatedAt: now },
            })
            if (dec.count === 0) {
              throw new AppError(400, 'VALIDATION', `${r.productName} — স্টক মাঝপথে শেষ হয়ে গেছে`)
            }
            // স্টক-কমা-ছাড়িত্ত্ব মার্ক — বাতিল/রিটার্নে শুধু এই লাইনের স্টকই ফেরত হবে
            await tx.orderItem.update({ where: { id: itemRow.id }, data: { stockDecremented: true } })
          }
        } else if (r.stockMode === 'TRACKED' && (r.variantStock ?? 0) > 0) {
          // ভ্যারিয়েন্ট-বিহীন TRACKED পণ্য — অ্যাডমিন স্টক সেট করলেই (stockQty>0)
          // বিক্রিতে প্রোডাক্ট-লেভেল স্টক অটো-কমবে (আগে শুধু লেজার-এন্ট্রি হতো)
          const dec = await tx.product.updateMany({
            where: { id: r.productId, stockQty: { gte: r.quantity } },
            data: { stockQty: { decrement: r.quantity }, updatedAt: now },
          })
          if (dec.count === 0) {
            throw new AppError(400, 'VALIDATION', `${r.productName} — স্টক মাঝপথে শেষ হয়ে গেছে`)
          }
          await tx.orderItem.update({ where: { id: itemRow.id }, data: { stockDecremented: true } })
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

      // সাশ্রয় = বাজার-দামের সাশ্রয় + কুপন ছাড় — order.savingsAmount-এর সাথে হুবহু মিলতে
      // হবে, নইলে বাতিলে বিয়োগ ভুল হয় (আগে totalSaved-এ কুপন-ছাড় বাদ পড়ত)
      const totalSavedAmount = savingsTotal.add(discountAmount)
      if (totalSavedAmount.gt(0)) {
        await tx.savingsLog.create({
          data: { id: newId(), userId: ctx.userId, orderId: order.id, amount: totalSavedAmount, createdAt: now },
        })
        await tx.user.update({ where: { id: ctx.userId }, data: { totalSaved: { increment: Number(totalSavedAmount) } } })
      }

      // ─── রিজকো পয়েন্ট (Hormozi loyalty): রিডেম্পশন + অর্জন — এক ট্রানজেকশনে ───
      // টোকেন-অনলি পণ্যের টোকেন কটা — আলদা idempotency-key (আজ্ঞচার REDEEM-থেকে পৃথক)
      if (tokensCost > 0) {
        await tx.pointTxn.create({
          data: {
            id: newId(), userId: ctx.userId, orderId: order.id, type: 'REDEEM',
            points: -tokensCost, idempotencyKey: `ptn-tokencost:${order.id}`,
            note: `অর্ডার ${orderNo} — টোকেন-অনলি পণ্য কেনা`, createdAt: now,
          },
        })
        const decTok = await tx.user.updateMany({
          where: { id: ctx.userId, pointsBalance: { gte: tokensCost } },
          data: { pointsBalance: { decrement: tokensCost }, updatedAt: now },
        })
        if (decTok.count === 0) throw new AppError(400, 'VALIDATION', 'টোকেন ব্যালেন্স ইতিমধে বদলে গেছে')
      }
      if (pointsRedeemed > 0) {
        await tx.pointTxn.create({
          data: {
            id: newId(), userId: ctx.userId, orderId: order.id, type: 'REDEEM',
            points: -pointsRedeemed, idempotencyKey: `ptn-redeem:${order.id}`,
            note: `অর্ডার ${orderNo} — টোকেন টাকায় বদলানো`, createdAt: now,
          },
        })
        // কনডিশনাল ডিক্রিমেন্ট — ব্যালেন্স নেমে গেলে ট্রানজেকশন রোলব্যাক
        const dec = await tx.user.updateMany({
          where: { id: ctx.userId, pointsBalance: { gte: pointsRedeemed } },
          data: { pointsBalance: { decrement: pointsRedeemed }, updatedAt: now },
        })
        if (dec.count === 0) throw new AppError(400, 'VALIDATION', 'টোকেন ব্যালেন্স ইতিমধ্যে বদলে গেছে — আবার চেষ্টা করুন')
      }
      let pointsEarned = 0
      if (growthCfg.points.enabled) {
        pointsEarned = Math.max(0, growthCfg.points.perOrderPoints + Math.floor(Number(subtotal) / 100) * growthCfg.points.per100TkPoints)
      }
      if (pointsEarned > 0) {
        await tx.pointTxn.create({
          data: {
            id: newId(), userId: ctx.userId, orderId: order.id, type: 'EARN',
            points: pointsEarned, idempotencyKey: `ptn-earn:${order.id}`,
            note: `অর্ডার ${orderNo} — টোকেন অর্জিত`, createdAt: now,
          },
        })
        await tx.user.update({ where: { id: ctx.userId }, data: { pointsBalance: { increment: pointsEarned }, updatedAt: now } })
        await tx.order.update({ where: { id: order.id }, data: { pointsEarned } })
      }

      // (ওয়ালেট-পেমেন্ট ডেবিট বাদ — নতুন অর্ডার সব COD; পুরনো WALLET-অর্ডারের রিফান্ড status-route-এ)
      // (বাকি খাতা সিস্টেম বাদ — DueLedger আর তৈরি হয় না)

      // প্রতি-ইউজার সীমা ট্রানজেকশনের ভেতরে পুনঃযাচাই — আগে কাউন্ট ট্রানজেকশনের বাইরে হত,
      // দুই ডিভাইস/ডাবল-সিঙ্ক থেকে দুটো কনকারেন্ট অর্ডার একসাথে perUserLimit বাইপাস করত।
      // নিজের এই অর্ডার বাদ (tx-এ আগেই create হয়ে গেছে)
      if (couponCode && couponPerUserLimit != null && couponPerUserLimit > 0) {
        const usesInTx = await tx.order.count({
          where: { customerId: ctx.userId, couponCode, id: { not: orderId }, status: { notIn: ['CANCELLED'] } },
        })
        if (usesInTx >= couponPerUserLimit) throw new AppError(409, 'COUPON_USER_LIMIT', `কুপন '${couponCode}' আগেই ব্যবহার করেছেন`)
      }

      // কুপন ব্যবহার-গণনা — FREE_DELIVERY-তে ছাড় ০ হলেও usedCount বাড়বে
      // (নইলে usageLimit চিরকাল বাইপাস হয়); কনকারেন্ট অর্ডারে usageLimit ওভাররান
      // আটকাতে guarded updateMany — সীমা ভরা হলে ট্রানজেকশন রোলব্যাক
      if (couponCode) {
        const cinc = await tx.coupon.updateMany({
          where: { code: couponCode, ...(couponUsageLimit != null ? { usedCount: { lt: couponUsageLimit } } : {}) },
          data: { usedCount: { increment: 1 }, updatedAt: now },
        })
        if (cinc.count === 0) throw new AppError(409, 'COUPON_LIMIT', `কুপন '${couponCode}' এর ব্যবহার সীমা শেষ হয়ে গেছে`)
      }

      void order
    }, { timeout: 30_000, maxWait: 10_000 })
      break
      } catch (e) {
        const code = (e as { code?: string }).code
        const target = String((e as { meta?: { target?: unknown } }).meta?.target ?? '')
        // orderNo-সংঘর্ষ → নতুন নম্বর নিয়ে আবার; idempotencyKey-দ্বন্দ্ব → নিচের
        // duplicate-লজিক সামলাবে (rethrow); কুপন-সীমা → রিজেক্ট মেসেজ
        if (code === 'P2002' && target.includes('orderNo') && ordTry < 2) {
          orderNo = newOrderNo()
          continue
        }
        throw e
      }
    }

    const full = await prisma.order.findUnique({
      where: { id: orderId },
      include: { items: { select: ITEMS_SELECT } },
    })
    return { id: mutation.id, status: 'applied', serverRow: full }
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code === 'P2002') {
      // idempotencyKey দ্বন্দ্ব — আগের অর্ডারই ফেরত (অফলাইন রিট্রাই-সেফ)।
      // ৩ ভাবে খোঁজা হয়: ক্লায়েন্ট-কী → ডিটারমিনিস্টিক-কী (ord-rowId) → অর্ডার-id,
      // নইলে পুরনো বিল্ডের সারি দ্বিতীয়বার পুশে 'ডুপ্লিকেট অর্ডার' রিজেক্ট খেয়ে লুপে আটকাত।
      const rawKey = (mutation.row as RawOrderRow | undefined)?.idempotencyKey
      const candidates: string[] = []
      if (typeof rawKey === 'string' && rawKey) candidates.push(rawKey)
      candidates.push(`ord-${mutation.rowId}`)
      // নিরাপত্তা: duplicate-রেসপন্সে শুধু নিজের অর্ডার ফেরত যায় — অন্য কাস্টমারের
      // idempotencyKey/rowId ব্যবহার করে তার অর্ডার (ডেলিভারি-OTP সহ) পড়া যেত না (IDOR)
      for (const key of candidates) {
        const dup = await prisma.order.findUnique({
          where: { idempotencyKey: key },
          include: { items: { select: ITEMS_SELECT } },
        })
        if (dup && dup.customerId === ctx.userId) return { id: mutation.id, status: 'duplicate', serverRow: dup, message: 'অর্ডার আগেই গ্রহণ হয়েছে' }
      }
      const dupById = await prisma.order.findUnique({
        where: { id: mutation.rowId },
        include: { items: { select: ITEMS_SELECT } },
      })
      if (dupById && dupById.customerId === ctx.userId) return { id: mutation.id, status: 'duplicate', serverRow: dupById, message: 'অর্ডার আগেই গ্রহণ হয়েছে' }
      return { id: mutation.id, status: 'rejected', message: 'ডুপ্লিকেট অর্ডার-কী — নতুন করে অর্ডার করুন' }
    }
    if (e instanceof AppError) return { ...base, message: e.message }
    console.error('[rizqo] order hook error:', e)
    // ট্রানজিয়েন্ট সার্ভার-ত্রুটি (TiDB টাইমআউট/কানেকশন-ব্লিপ) — retryable চিহ্ন;
    // আগে সাধারণ rejected হত → ৮ চক্রের ঝড়ে স্থায়ী dead-letter → '⚠ সিঙ্ক ব্যর্থ' চিরকাল আটকাত
    return { ...base, message: 'অর্ডার প্রক্রিয়াকরণে সমস্যা — আবার চেষ্টা হবে', retryable: true }
  }
}
