/**
 * রিজকো — Sync রেজিস্ট্রি (সার্ভার)
 *
 * কোন টেবিল কে পুশ/পুল করতে পারবে, কোন ফিল্ডে লিখতে পারবে — এক জায়গায়
 * হোয়াইটলিস্ট। Row sanitizer এখান থেকেই নিয়ম নেয়। নিয়ম বাইরে যা আসে —
 * নিঃশব্দে বাদ (strip)।
 *
 * Phase 2-তে পুশেবল: customer_locations, price_watches, intent_events,
 * tracking_logs। Order/WalletTxn-এর পুশ Phase 3-তে যুক্ত হবে — তখন
 * idempotencyKey + business hooks (stock, savings, referral unlock) এই
 * ইঞ্জিনের ওপরেই বসবে।
 */
import type { Role } from '@/generated/prisma/client'
import type { SyncOp, SyncMutation, SyncMutationResult, PushContext } from './types'
import { createOrderHook } from './hooks/order'

export type FieldType = 'string' | 'text' | 'int' | 'float' | 'decimal' | 'bool' | 'date' | 'json' | 'enum'

export interface FieldSpec {
  type: FieldType
  /** insert-এ বাধ্যতামূলক */
  requiredOnInsert?: boolean
  /** string/text-এর জন্য max দৈর্ঘ্য */
  maxLen?: number
  /** enum-এর অনুমোদিত মান */
  values?: readonly string[]
}

export interface OwnerVia {
  /** Prisma relation ফিল্ড নাম, যেমন order_items → 'order' */
  relation: string
  /** সেই relation-এ কার আইডি, যেমন 'customerId' */
  field: string
  /** to-many relation হলে true — scope `{ rel: { some: { field: uid } } }` হবে */
  many?: boolean
}

export interface TableRule {
  /** Prisma delegate নাম (camelCase মডেল) */
  model: string
  /** কার্সর ফিল্ড — append-only টেবিলে তার নিজস্ব টাইম ফিল্ড */
  cursorField: string
  /** পুশ নিয়ম; undefined = ক্লায়েন্ট পুশ করতে পারবে না */
  push?: {
    ops: SyncOp[]
    /** পুশের জন্য বিশেষ রোল সীমা; null = সব অথেনটিকেটেড */
    roles?: Role[] | null
  }
  /** বিজনেস হুক — থাকলে পুরো মিউটেশন এটাই হ্যান্ডল করে (যেমন orders) */
  pushHook?: (mutation: SyncMutation, ctx: PushContext) => Promise<SyncMutationResult>
  /** পুশে সার্ভার জোর করে user.id বসানোর ফিল্ড (ownership টাম্প রোধ) */
  ownerFields?: string[]
  /** পুলের সময় relation-ভিত্তিক ownership (যেমন wallet_txn → account.userId) */
  ownerVia?: OwnerVia[]
  /** পুল-স্কোপ: 'public' = সব অথেনটিকেটেড ইউজার (ক্যাটালগ) */
  pullScope?: 'public'
  /** পুল: এই র‍্যাঙ্ক বা বেশি হলে owner scope বাদ (স্টাফ সব দেখে) */
  staffBypassRank?: number
  /** পুল ফিল্ড হোয়াইটলিস্ট; null = সব scalar (Prisma ডিফল্ট) */
  pullFields?: string[] | null
  /** পুলের জন্য অতিরিক্ত where (যেমন isActive ফিল্টার) */
  pullWhere?: Record<string, unknown>
  /** idempotencyKey ফিল্ড (Phase 3: orders, wallet_txns) */
  idempotencyKeyField?: string
  /** প্রতি পুলে রো সীমা */
  pullLimit?: number
  /** ক্লায়েন্ট লেখার অনুমোদিত ফিল্ড */
  pushFields?: Record<string, FieldSpec>
  /** নির্দিষ্ট রোল থেকে পুল রেসপন্সে বাদ দেওয়া ফিল্ড (যেমন deliveryOtp রাইডার দেখবে না) */
  hiddenForRoles?: { roles: Role[]; fields: string[] }
}

// ─── ক্যাটালগ (সব অথেনটিকেটেড ইউজার পুল করবে) ───────────────────────────────
const zones: TableRule = {
  model: 'zone',
  cursorField: 'updatedAt',
  pullScope: 'public',
  pullFields: ['name', 'upazila', 'district', 'lat', 'lng', 'deliveryCharge', 'minOrder', 'freeDeliveryThreshold', 'isActive'],
  pullLimit: 100,
}

const categories: TableRule = {
  model: 'category',
  cursorField: 'updatedAt',
  pullScope: 'public',
  pullFields: ['name', 'nameBn', 'slug', 'parentId', 'deliveryGroup', 'attributeSchemaJson', 'iconUrl', 'sortOrder', 'isActive'],
  pullLimit: 200,
}

const products: TableRule = {
  model: 'product',
  cursorField: 'updatedAt',
  pullScope: 'public',
  pullFields: [
    'title', 'titleBn', 'slug', 'categoryId', 'stockMode', 'basePrice', 'floorPrice', 'ceilingPrice',
    'retailPrice', 'currentPrice', 'imagesJson', 'description', 'trustBadges', 'pairedProductIds', 'isActive',
  ],
  pullLimit: 500,
}

const productVariants: TableRule = {
  model: 'productVariant',
  cursorField: 'updatedAt',
  pullScope: 'public',
  pullFields: [
    'productId', 'sku', 'unitName', 'unitCapacity', 'attributesJson', 'price', 'isActive',
    // stockQty ইচ্ছাকৃত বাদ — স্টক সার্ভার-অথরিটেটিভ; Phase 3-এ অর্ডার-হুক যাচাই করবে
  ],
  pullLimit: 800,
}

const banners: TableRule = {
  model: 'banner',
  cursorField: 'updatedAt',
  pullScope: 'public',
  pullFields: ['title', 'image', 'deepLink', 'position', 'sortOrder', 'isActive', 'startsAt', 'endsAt'],
  pullLimit: 50,
}

const offers: TableRule = {
  model: 'offer',
  cursorField: 'updatedAt',
  pullScope: 'public',
  pullFields: ['title', 'titleBn', 'description', 'type', 'value', 'conditionsJson', 'isActive', 'startsAt', 'endsAt'],
  pullLimit: 50,
}

const priceHistory: TableRule = {
  model: 'priceHistory',
  cursorField: 'changedAt', // schema-তে PriceHistory-র টাইম ফিল্ড এটাই
  pullScope: 'public',
  pullFields: ['productId', 'previousPrice', 'price', 'reason'],
  pullLimit: 1000,
}

// ─── কাস্টমার-মালিকানাধীন টেবিল ───────────────────────────────────────────────
const customerLocations: TableRule = {
  model: 'customerLocation',
  cursorField: 'updatedAt',
  push: { ops: ['insert', 'update', 'delete'], roles: null },
  ownerFields: ['customerId'],
  pullFields: [
    'customerId', 'label', 'receiverName', 'receiverPhone', 'address', 'lat', 'lng',
    'accuracy', 'landmarkNote', 'isVerified', 'isDefault',
  ],
  pullLimit: 100,
  pushFields: {
    label: { type: 'string', requiredOnInsert: true, maxLen: 40 },
    receiverName: { type: 'string', maxLen: 60 },
    receiverPhone: { type: 'string', maxLen: 20 },
    address: { type: 'text', maxLen: 2000 },
    lat: { type: 'float', requiredOnInsert: true },
    lng: { type: 'float', requiredOnInsert: true },
    accuracy: { type: 'float' },
    landmarkNote: { type: 'text', maxLen: 500 },
    isDefault: { type: 'bool' },
  },
}

const priceWatches: TableRule = {
  model: 'priceWatch',
  cursorField: 'updatedAt',
  push: { ops: ['insert', 'update', 'delete'], roles: null },
  ownerFields: ['userId'],
  pullFields: ['userId', 'productId', 'notifyOnDrop', 'targetPrice', 'notifiedAt', 'isActive'],
  pullLimit: 200,
  pushFields: {
    productId: { type: 'string', requiredOnInsert: true, maxLen: 40 },
    notifyOnDrop: { type: 'bool' },
    targetPrice: { type: 'decimal' },
    isActive: { type: 'bool' },
  },
}

const intentEvents: TableRule = {
  model: 'intentEvent',
  cursorField: 'createdAt',
  push: { ops: ['insert'], roles: null }, // append-only — কেউ পুরনো ইভেন্ট বদলাতে পারবে না
  ownerFields: ['customerId'],
  pullFields: null, // ক্লায়েন্ট পুল করে না — সার্ভার analytics
  pullLimit: 0,
  pushFields: {
    type: {
      type: 'enum',
      requiredOnInsert: true,
      values: ['SEARCH', 'VIEW', 'ADD_TO_CART', 'REMOVE_FROM_CART', 'PURCHASE', 'REORDER', 'SHARE', 'PRICE_WATCH'],
    },
    productId: { type: 'string', maxLen: 40 },
    categoryId: { type: 'string', maxLen: 40 },
    query: { type: 'text', maxLen: 300 },
    weight: { type: 'float' },
    metaJson: { type: 'json' },
  },
}

const trackingLogs: TableRule = {
  model: 'trackingLog',
  cursorField: 'recordedAt', // schema-তে TrackingLog-র টাইম ফিল্ড এটাই
  push: { ops: ['insert'], roles: null }, // append-only GPS ব্রেডক্রাম্ব (§৫.২)
  ownerFields: ['actorId'],
  pullFields: null,
  pullLimit: 0,
  pushFields: {
    orderId: { type: 'string', maxLen: 40 },
    lat: { type: 'float', requiredOnInsert: true },
    lng: { type: 'float', requiredOnInsert: true },
    accuracy: { type: 'float' },
    speed: { type: 'float' },
    source: { type: 'enum', requiredOnInsert: true, values: ['RIDER_APP', 'CUSTOMER_APP', 'ADMIN'] },
    recordedAt: { type: 'date', requiredOnInsert: true },
  },
}

// ─── অর্ডার-সংক্রান্ত (Phase 3: কাস্টমার আউটবক্স দিয়ে অর্ডার করতে পারে) ────
const orders: TableRule = {
  model: 'order',
  cursorField: 'updatedAt',
  push: { ops: ['insert'], roles: null }, // শুধু তৈরি; স্ট্যাটাস স্টাফ API দিয়ে
  pushHook: createOrderHook, // সার্ভার-ট্রাস্টেড প্রাইসিং/স্টক/পেমেন্ট — hooks/order.ts
  idempotencyKeyField: 'idempotencyKey',
  ownerFields: ['customerId', 'riderId'], // কাস্টমার নিজের, রাইডার অ্যাসাইনড
  staffBypassRank: 80,
  pullFields: [
    'orderNo', 'customerId', 'locationId', 'zoneId', 'status', 'deliveryGroup',
    'subtotal', 'deliveryCharge', 'total', 'savingsAmount', 'paymentMethod',
    'couponCode', 'discountAmount', 'pointsEarned', 'pointsRedeemed',
    'createdOfflineAt', 'riderId', 'notes', 'deliveryOtp', 'otpVerifiedAt', 'deliveredAt',
    // ঠিকানা-স্ন্যাপশট — সেভ-করা লোকেশন মুছলেও অর্ডারের ঠিকানা দেখা যাবে
    'shippingAddress', 'shippingLat', 'shippingLng',
    'createdAt', // অর্ডার-তালিকার তারিখ/সর্ট — cursorField updatedAt হওয়ায় এটা বাদ পড়ত
  ],
  hiddenForRoles: { roles: ['rider'], fields: ['deliveryOtp'] }, // OTP রাইডার দেখবে না — যাচাই API-তে
  pullLimit: 300,
}

const orderItems: TableRule = {
  model: 'orderItem',
  cursorField: 'createdAt',
  ownerVia: [
    { relation: 'order', field: 'customerId' },
    { relation: 'order', field: 'riderId' },
  ],
  staffBypassRank: 80,
  pullFields: ['orderId', 'productId', 'variantId', 'productNameSnapshot', 'quantity', 'unitName', 'unitPrice', 'lineTotal', 'retailPriceSnapshot', 'savingsAmount'],
  pullLimit: 1000,
}

const orderTimelines: TableRule = {
  model: 'orderTimeline',
  cursorField: 'createdAt',
  ownerVia: [
    { relation: 'order', field: 'customerId' },
    { relation: 'order', field: 'riderId' }, // রাইডারও অর্ডার-ইতিহাস/কারণ দেখবে (বাতিল ইত্যাদি)
  ],
  staffBypassRank: 80,
  pullFields: ['orderId', 'fromStatus', 'toStatus', 'actorId', 'actorRole', 'note'],
  pullLimit: 500,
}

const walletAccounts: TableRule = {
  model: 'walletAccount',
  cursorField: 'updatedAt',
  ownerFields: ['userId'],
  pullFields: ['userId', 'balance', 'pendingBalance', 'totalEarned'],
  pullLimit: 1,
}

const walletTxns: TableRule = {
  model: 'walletTxn',
  cursorField: 'updatedAt',
  ownerVia: [{ relation: 'account', field: 'userId' }],
  pullFields: ['accountId', 'type', 'status', 'amount', 'orderId', 'referralId', 'unlockAt', 'unlockedAt', 'note', 'createdAt'],
  pullLimit: 300,
}

const savingsLogs: TableRule = {
  model: 'savingsLog',
  cursorField: 'createdAt',
  ownerFields: ['userId'],
  pullFields: ['userId', 'orderId', 'amount', 'percentage'],
  pullLimit: 300,
}

/** রিজকো পয়েন্ট লেজার — EARN/REDEEM/ADJUST (Hormozi loyalty) */
const pointTxns: TableRule = {
  model: 'pointTxn',
  cursorField: 'createdAt',
  ownerFields: ['userId'],
  pullFields: ['userId', 'orderId', 'type', 'points', 'note'],
  pullLimit: 300,
}

const referrals: TableRule = {
  model: 'referral',
  cursorField: 'updatedAt',
  ownerFields: ['referrerId', 'referredId'],
  pullFields: ['referrerId', 'referredId', 'code', 'status', 'fraudFlag', 'bonusAmount', 'unlockOrderId'],
  pullLimit: 100,
}

const dueLedgers: TableRule = {
  model: 'dueLedger',
  cursorField: 'updatedAt',
  ownerFields: ['customerId'],
  pullFields: ['customerId', 'orderId', 'amount', 'paidAmount', 'status', 'dueDate', 'settledAt', 'note'],
  pullLimit: 100,
}

// ─── স্টাফ (ERP) টেবিল ────────────────────────────────────────────────────────
const ledgerMovements: TableRule = {
  model: 'ledgerMovement',
  cursorField: 'createdAt',
  staffBypassRank: 50,
  pullFields: ['type', 'productId', 'variantId', 'quantity', 'unitName', 'unitCapacity', 'referenceType', 'referenceId', 'note', 'actorId'],
  pullLimit: 500,
}

const demandSignals: TableRule = {
  model: 'demandSignal',
  cursorField: 'lastSeenAt', // DemandSignal-এ updatedAt নেই — শেষ দেখা টাইমই কার্সর
  staffBypassRank: 50,
  pullFields: ['keyword', 'keywordNorm', 'categoryId', 'productId', 'requestCount', 'score', 'lastSeenAt', 'status'],
  pullLimit: 300,
}

const rateBookEntries: TableRule = {
  model: 'rateBookEntry',
  cursorField: 'updatedAt',
  staffBypassRank: 50,
  pullFields: ['productId', 'gauge', 'unit', 'rate', 'effectiveFrom', 'isCurrent'],
  pullLimit: 500,
}

const notifications: TableRule = {
  model: 'notification',
  cursorField: 'updatedAt',
  ownerVia: [{ relation: 'logs', field: 'userId', many: true }], // ইউজার শুধু নিজের ডেলিভারি-লগের নোটিফিকেশন পুল করবে
  staffBypassRank: 80,
  pullFields: ['title', 'body', 'imageUrl', 'deepLink', 'targetType', 'priority', 'status', 'sentAt', 'scheduledAt', 'createdAt'],
  pullLimit: 100,
}

const auditLogs: TableRule = {
  model: 'auditLog',
  cursorField: 'createdAt',
  staffBypassRank: 80,
  pullFields: ['actorId', 'action', 'entityType', 'entityId', 'metaJson', 'ip', 'deviceId'],
  pullLimit: 300,
}

/**
 * ফুল রেজিস্ট্রি। কী = sync table নাম (snake_case) — প্রোটোকল স্থিতিশীল,
 * Prisma মডেল নাম বদলালেও ক্লায়েন্ট ভাঙবে না।
 */
export const REGISTRY: Record<string, TableRule> = {
  zones,
  categories,
  products,
  product_variants: productVariants,
  banners,
  offers,
  price_history: priceHistory,
  customer_locations: customerLocations,
  price_watches: priceWatches,
  intent_events: intentEvents,
  tracking_logs: trackingLogs,
  orders,
  order_items: orderItems,
  order_timelines: orderTimelines,
  wallet_accounts: walletAccounts,
  wallet_txns: walletTxns,
  savings_logs: savingsLogs,
  point_txns: pointTxns,
  referrals,
  due_ledgers: dueLedgers,
  ledger_movements: ledgerMovements,
  demand_signals: demandSignals,
  rate_book_entries: rateBookEntries,
  notifications,
  audit_logs: auditLogs,
}

/**
 * পুলের শব্দার্থ:
 *  - pullFields === null      → এই টেবিল কখনো পুল হয় না (push-only, যেমন intent_events)
 *  - pullFields === undefined → পুলযোগ্য, সব scalar ফিল্ড
 *  - pullFields = [...]       → পুলযোগ্য, হোয়াইটলিস্ট
 *
 * পুল-স্কোপ:
 *  - ownerFields/ownerVia থাকলে ইউজার শুধু নিজের রো দেখে
 *  - staffBypassRank ওই র‍্যাঙ্ক বা বেশি হলে আনস্কোপড (স্টাফ সব দেখে)
 *  - কোনো scope না থাকলে পুল অসম্ভব — দুনিয়াজোড়া-পাঠানোর ঝুঁকি নেই
 */

/** এই ইউজার (র‍্যাঙ্কসহ) এই টেবিল পুল করতে পারবে কি না + স্কোপড কি না */
export function pullAccess(
  rule: TableRule,
  rank: number,
): { allowed: boolean; scoped: boolean } {
  if (rule.pullFields === null) return { allowed: false, scoped: true }
  if (rule.pullScope === 'public') return { allowed: true, scoped: false }
  const hasOwnerScope = (rule.ownerFields?.length ?? 0) > 0 || (rule.ownerVia?.length ?? 0) > 0
  if (rule.staffBypassRank && rank >= rule.staffBypassRank) return { allowed: true, scoped: false }
  if (hasOwnerScope) return { allowed: true, scoped: true }
  if (rule.staffBypassRank) return { allowed: false, scoped: true } // র‍্যাঙ্ক কম — স্টাফ-ওনলি
  return { allowed: false, scoped: true } // ডিফেন্সিভ: স্কোপ ছাড়া কখনো পুল নয়
}

/** ইউজার পুশ করতে পারে এমন টেবিল লিস্ট (ক্যাপাবিলিটি এন্ডপয়েন্টের জন্য) */
export function pushableTables(): string[] {
  return Object.entries(REGISTRY)
    .filter(([, r]) => r.push)
    .map(([k]) => k)
}
