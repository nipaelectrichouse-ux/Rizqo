/**
 * রিজকো — Sync প্রোটোকল টাইপ (§২ — অফলাইন-ফার্স্ট ইঞ্জিন)
 *
 * মূলনীতি (স্পেক §২ অনুযায়ী):
 *  1. Outbox প্যাটার্ন — ডিভাইস পরিবর্তনগুলো লোকাল DB + আউটবক্সে লিখে তবেই
 *     ইউজারকে সফল দেখায়; নেটওয়ার্ক এলে ব্যাচে পুশ হয়।
 *  2. LWW (Last-Write-Wins) — রো-লেভেল কনফ্লিক্টে নতুন `updatedAt` জেতে;
 *     টাইমস্ট্যাম্প ডিভাইসের (Phase 1 schema কমেন্ট)। ভবিষ্যতের ঘড়ি
 *     clamp হয় (skew guard)।
 *  3. Idempotency — Order/WalletTxn-এ unique idempotencyKey; রিট্রাই করলেও
 *     ডুপ্লিকেট হয় না (duplicate status + serverRow ফেরত)।
 *  4. Row sanitizer — ক্লায়েন্ট যা পাঠায় সব নয়: শুধু হোয়াইটলিস্ট ফিল্ড,
 *     টাইপ-কোয়ার্সড, সার্ভার-অথরিটেটিভ ফিল্ড জোর করে সেট।
 */

export type SyncOp = 'insert' | 'update' | 'delete'

/** পুশ-এর সার্ভার-সাইড কনটেক্সট (apply ইঞ্জিনের কাছে যায়) */
export interface PushContext {
  userId: string
  role: import('@/generated/prisma/client').Role
  deviceId: string
  now: Date
  futureSkewMs: number
}

/** আউটবক্সের এক মিউটেশন — ক্লায়েন্ট → সার্ভার */
export interface SyncMutation {
  /** মিউটেশনের নিজস্ব আইডি (ক্লায়েন্ট জেনারেটেড, লগ/ডিবাগ) */
  id: string
  /** রেজিস্ট্রি কী, যেমন 'customer_locations' */
  table: string
  op: SyncOp
  /** টার্গেট রো-এর আইডি (insert-এ ক্লায়েন্ট-জেনারেটেড) */
  rowId: string
  /** insert/update-এ সম্পূর্ণ রো (LWW full-row মডেল); delete-এ ঐচ্ছিক */
  row?: Record<string, unknown>
  /** পরিবর্তনের ডিভাইস-টাইম (ISO) — LWW-র সত্য */
  updatedAt: string
}

export interface SyncPushRequest {
  deviceId: string
  mutations: SyncMutation[]
}

export type SyncApplyStatus = 'applied' | 'no_op' | 'conflict' | 'duplicate' | 'rejected'

export interface SyncMutationResult {
  id: string
  status: SyncApplyStatus
  message?: string
  /** ট্রানজিয়েন্ট সার্ভার-ত্রুটি (TiDB টাইমআউট/কানেকশন) — এন্ট্রির দোষ নয়; ক্লায়েন্ট
   * এটা দেখলে attempts না বাড়িয়ে টাইম-চালিত রিট্রাই রাখে (স্থায়ী dead-letter আটকায়) */
  retryable?: boolean
  /** conflict/duplicate/no_op-এ সার্ভারের বর্তমান রো — ক্লায়েন্ট এটাই গ্রহণ করে */
  serverRow?: unknown
}

export interface SyncPushResponse {
  results: SyncMutationResult[]
  serverTime: string
}

export interface SyncPullRequest {
  /** শেষ পুলের serverTime (ISO); প্রথম পুলে বাদ — ফুল স্ন্যাপশট */
  since?: string
  /** নির্দিষ্ট টেবিল চাইলে; না দিলে সব অনুমোদিত টেবিল */
  tables?: string[]
  /** প্রতি টেবিলে সর্বোচ্চ রো (ক্লায়েন্ট ইচ্ছা; সার্ভার cap ধারণ করে) */
  limit?: number
  /**
   * কার্সর-বাইপাস রিফ্রেশ — এই id-গুলো কার্সরের পার হয়ে গেলেও সার্ভার বর্তমান
   * রো ফেরত দেবে। স্টেল লোকাল রো সারানোর জন্য (যেমন পুরনো বিল্ডে লেখা
   * অর্ডারে deliveryOtp/অর্ডার-নম্বর বাদ পড়া — কার্সর এগিয়ে গেলে আর কখনো
   * আসত না, OTP চিরকালের জন্য অদৃশ্য হয়ে যেত)।
   */
  refreshIds?: Record<string, string[]>
}

export interface SyncPullTableResult {
  rows: unknown[]
  hasMore: boolean
}

export interface SyncPullResponse {
  /** এই মুহূর্তের কার্সর — পরের পুলে `since` হিসেবে ফেরত পাঠাবে */
  cursor: string
  serverTime: string
  tables: Record<string, SyncPullTableResult>
  [key: string]: unknown
}
