/**
 * রিজকো — Dexie (IndexedDB) লোকাল ডাটাবেস
 *
 * অফলাইন-ফার্স্টের মেরুদণ্ড (§২):
 *  - সব রিড লোকাল থেকে (UI কখনো নেটওয়ার্কের অপেক্ষায় বসে না)
 *  - সব রাইট লোকাল + আউটবক্স → নেট এলে sync engine সার্ভারে পুশ করে
 *  - ক্যাটালগ (product/variant/…) পুল দিয়ে আসে; পার্সোনাল টেবিল LWW-তে মেশে
 *  - cart ও meta পুরোপুরি লোকাল-ওনলি
 *
 * সার্ভার রো-এর সাথে ফিল্ড 1:1 — লুজ টাইপ (সার্ভার যা পুলে দেয় তা-ই জমে)।
 */
import Dexie, { type Table } from 'dexie'
import { newId } from '@/lib/id'

/** সার্ভার-সিঙ্কড রো — id বাধ্যতামূলক, বাকি ফিল্ড প্রোটোকল অনুযায়ী */
export interface SyncRow {
  id: string
  updatedAt?: string
  createdAt?: string
  [key: string]: unknown
}

export interface OutboxEntry {
  /** মিউটেশন আইডি (uuid) */
  id: string
  table: string
  op: 'insert' | 'update' | 'delete'
  rowId: string
  row?: Record<string, unknown>
  /** পরিবর্তনের ডিভাইস-টাইম (ISO) — LWW সত্য */
  updatedAt: string
  /** আউটবক্সে ঢোকার সময় (epoch ms) — FIFO অর্ডারিং */
  createdAt: number
  attempts: number
  lastError?: string
  /** মিউটেশন তৈরির সময়কার অ্যাকাউন্ট — লগআউটের পর অন্য অ্যাকাউন্টে ফ্লাশ রোধ (A10) */
  ownerUserId?: string
  /** স্থায়ীভাবে ব্যর্থ (attempts ≥ MAX) — dead letter; retryOutbox() দিয়ে পুনরুদ্ধার */
  deadAt?: number
  /** শেষ ব্যর্থতার ধরন — 'network' = নেট/সার্ভার-লেভেল, 'rejected' = সার্ভার ব্যবসায়িকভাবে বাতিল */
  errKind?: 'network' | 'rejected'
}

export interface MetaRow {
  key: string
  value: unknown
}

/** লোকাল-ওনলি কার্ট রো */
export interface CartRow {
  id: string
  productId: string
  variantId: string
  productTitle: string
  unitName: string
  unitPrice: number
  retailPrice: number
  quantity: number
  addedAt?: number
  /** ক্লোন(টোকেন)-ফর্ম লাইন — টোকেনেই কাটা হবে */
  tokenOnly?: boolean
  /** ডিলে ফ্রি-ডেলিভারি টগল ছিল — চেকআউট প্রিভিউতে ডেলিভারি-চার্জ ০ */
  dealFreeDelivery?: boolean
}

class RizqoDb extends Dexie {
  outbox!: Table<OutboxEntry, string>
  meta!: Table<MetaRow, string>
  cart!: Table<CartRow, string>

  // সার্ভার-সিঙ্কড
  zones!: Table<SyncRow, string>
  categories!: Table<SyncRow, string>
  products!: Table<SyncRow, string>
  product_variants!: Table<SyncRow, string>
  banners!: Table<SyncRow, string>
  offers!: Table<SyncRow, string>
  price_history!: Table<SyncRow, string>
  customer_locations!: Table<SyncRow, string>
  price_watches!: Table<SyncRow, string>
  orders!: Table<SyncRow, string>
  order_items!: Table<SyncRow, string>
  order_timelines!: Table<SyncRow, string>
  savings_logs!: Table<SyncRow, string>
  point_txns!: Table<SyncRow, string>
  referrals!: Table<SyncRow, string>
  notifications!: Table<SyncRow, string>

  constructor() {
    super('rizqo')
    this.version(1).stores({
      outbox: 'id, createdAt, table, attempts',
      meta: 'key',
      cart: 'id, productId, variantId, addedAt',
      zones: 'id, updatedAt',
      categories: 'id, slug, parentId, updatedAt',
      products: 'id, slug, categoryId, updatedAt',
      product_variants: 'id, sku, productId, updatedAt',
      banners: 'id, position, updatedAt',
      offers: 'id, updatedAt',
      price_history: 'id, productId, createdAt',
      customer_locations: 'id, customerId, isDefault, updatedAt',
      price_watches: 'id, userId, productId, updatedAt',
      orders: 'id, orderNo, customerId, riderId, status, updatedAt',
      order_items: 'id, orderId, productId',
      order_timelines: 'id, orderId, createdAt',
      wallet_accounts: 'id, userId, updatedAt',
      wallet_txns: 'id, accountId, orderId, updatedAt',
      savings_logs: 'id, userId, createdAt',
      referrals: 'id, referrerId, referredId, status',
      due_ledgers: 'id, customerId, updatedAt',
    })
    // v2 — In-App Notification Center (§৫.১০): পুরনো ইনস্টলে ইনক্রিমেন্টাল আপগ্রেড
    this.version(2).stores({
      notifications: 'id, updatedAt',
    })
    // v3 — রিজকো পয়েন্ট লেজার (Hormozi loyalty): EARN/REDEEM ইতিহাস
    this.version(3).stores({
      point_txns: 'id, userId, orderId, createdAt',
    })
    // v4 — ওয়ালেট/বাকি-খাতা সিস্টেম বাদ (টোকেন-ভিত্তিক): স্টোর আর সিঙ্ক হয় না;
    // null-স্কিমা = স্টোর পুরনো ডেটাসহ থাকে কিন্তু নতুন কিছু লেখা হয় না
    this.version(4).stores({
      wallet_accounts: null,
      wallet_txns: null,
      due_ledgers: null,
    })
  }
}

let _db: RizqoDb | null = null

/** লেজি সিঙ্গেলটন — SSR সময় কল করলে স্পষ্ট ব্যর্থ (ক্লায়েন্ট কম্পোনেন্টেই ব্যবহার) */
export function getDb(): RizqoDb {
  if (typeof indexedDB === 'undefined') {
    throw new Error('IndexedDB পাওয়া যায়নি — ক্লায়েন্ট কম্পোনেন্টে চালান')
  }
  if (!_db) _db = new RizqoDb()
  return _db
}

// ─── meta হেল্পার (সেশন টোকেন, কার্সর, ডিভাইস আইডি) ──────────────────────────
export async function getMeta<T>(key: string): Promise<T | undefined> {
  const row = await getDb().meta.get(key)
  return row?.value as T | undefined
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await getDb().meta.put({ key, value })
}

export async function delMeta(key: string): Promise<void> {
  await getDb().meta.delete(key)
}

/** ডিভাইস আইডি — প্রথমবার জেনারেট হলে meta-তে স্থায়ী হয় (সার্ভার ডিভাইস-বাইন্ডিং) */
export async function getDeviceId(): Promise<string> {
  let id = await getMeta<string>('device_id')
  if (!id) {
    id = newId()
    await setMeta('device_id', id)
  }
  return id
}

/** লগআউটে পার্সোনাল ডাটা মোছা হয় — ক্যাটালগ ও আউটবক্স (অসিন্কড অর্ডার!) থাকে।
 *  v4-এ wallet_accounts/wallet_txns/due_ledgers স্টোর বাদ দেওয়া হয়েছে — তালিকায়
 *  রাখলে db.table() InvalidTable ছুঁড়ত আর লগআউট মাঝপথে ক্র্যাশ করত (কার্ট লিক) */
export const PERSONAL_TABLES = [
  'customer_locations',
  'price_watches',
  'orders',
  'order_items',
  'order_timelines',
  'savings_logs',
  'point_txns',
  'referrals',
  'notifications',
] as const
