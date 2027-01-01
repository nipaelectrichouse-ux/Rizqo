/**
 * রিজকো — Sync ইঞ্জিন (ক্লায়েন্ট)
 *
 * চক্র: flushOutbox → pullChanges → স্টোর আপডেট
 *   flush: আউটবক্স FIFO (createdAt) — ব্যাচে ২৫, applied/conflict/duplicate/
 *          no_op হলে এন্ট্রি মুছে serverRow LWW-মার্জ; rejected হলে attempts++
 *          (৮ বারের বেশি হলে স্থায়ীভাবে বাদ — dead letter)
 *   pull:  since=কার্সর → টেবিলপ্রতি রো আসে → LWW মার্জ (লোকাল আন-পুশড নতুন
 *          রো জেতে; সার্ভারের নতুন হলে সার্ভার জেতে)
 *
 * ট্রিগার: অ্যাপ লোড, 'online' ইভেন্ট, ৩০ সেকেন্ড ইন্টারভাল, enqueue-পরবর্তী
 * ডিবাউন্স। গেস্ট (টোকেন নেই) হলে পুরো চক্র স্কিপ।
 */
import { getDb, getMeta, setMeta, getDeviceId, type SyncRow } from '@/lib/db'
import { newId } from '@/lib/id'
import { apiFetch, ApiError, OfflineError } from '@/lib/api-client'
import type { SyncMutationResult, SyncPullResponse } from '@/lib/sync/types'

const BATCH_SIZE = 25
const MAX_ATTEMPTS = 8

// Real-time (§লাইভ): স্ট্যাটাস বদল ক্লায়েন্টে অটো দেখাতে হবে — রিফ্রেশ নয়।
// ULTRA-FAST (২০২৭-০১): ৮সে পোল = প্রতি লগইন-ইউজার মিনিটে ~২০টি TiDB রাউন্ড-ট্রিপ —
// সাইট ধীর করত। ডেল্টা-কার্সর পোল ৪৫সে/১২০সে-তে নামানো হলো; তাৎক্ষণিকতা আসে
// mutation-পরবর্তী scheduleSync(০), visibilitychange-রিসিঙ্ক আর অ্যান্ড্রয়েড-অ্যাপের FCM পুশ থেকে।
const PULL_INTERVAL_MS = 45_000
const PULL_INTERVAL_HIDDEN_MS = 120_000
const BACKOFF_STEP_MS = 8_000
const BACKOFF_MAX_MS = 60_000
const DEBOUNCE_MS = 1_500

let running = false
let started = false
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let pullTimer: ReturnType<typeof setTimeout> | null = null
let backoffMs = 0
let lastPulledTables: string[] = []

// ─── Live pub/sub — প্যানেলগুলো এটা শুনে UI অটো-রিফ্রেশ করে ────────────────
type SyncAppliedListener = (tables: string[]) => void
const appliedListeners = new Set<SyncAppliedListener>()

/** pull-এ নতুন/বদলানো রো এলে লিসনার ডাকা হয় (থ্রটল নিজে করবে)। unsubscribe ফেরত। */
export function subscribeSyncApplied(fn: SyncAppliedListener): () => void {
  appliedListeners.add(fn)
  return () => {
    appliedListeners.delete(fn)
  }
}

function notifyApplied(): void {
  if (lastPulledTables.length === 0) return
  for (const fn of appliedListeners) {
    try {
      fn(lastPulledTables)
    } catch {
      /* লিসনার ব্যর্থ হলেও সিঙ্ক চলবে */
    }
  }
}

// zustand স্টোর সার্কুলার ইমপোর্ট এড়াতে কলব্যাক-ভিত্তিক হুক
type SyncNotifier = (patch: {
  status?: 'idle' | 'syncing' | 'error' | 'offline'
  lastSyncAt?: string
  error?: string | null
  pendingCount?: number
  /** dead-letter সংখ্যা — স্থায়ীভাবে ব্যর্থ মিউটেশন (retryOutbox দিয়ে পুনরুদ্ধার) */
  deadCount?: number
}) => void

let notify: SyncNotifier | null = null

export function setSyncNotifier(fn: SyncNotifier | null): void {
  notify = fn
}

async function rowTimestamp(row: SyncRow): Promise<number> {
  const v =
    (row.updatedAt as string | undefined) ??
    (row.createdAt as string | undefined) ??
    (row.recordedAt as string | undefined) ??
    (row.changedAt as string | undefined) ??
    (row.lastSeenAt as string | undefined)
  const t = v ? Date.parse(v) : NaN
  return Number.isNaN(t) ? 0 : t
}

/** ক্লায়েন্ট Dexie-তে এই sync-টেবিলের স্টোর আছে কি না —
 *  intent_events/tracking_logs পুশ হয় কিন্তু পুল/জমা হয় না;
 *  db.table() ছুঁলে NotFoundError → আউটবক্স ফ্লাশ চিরকালের জন্য মরে যেত (A1-ফেটাল)। */
function hasDexieStore(db: { tables: { name: string }[] }, table: string): boolean {
  return db.tables.some((t) => t.name === table)
}

/** বর্তমান সেশন ইউজারের আইডি (আউটবক্স owner-mismatch রোধে) */
async function sessionUserId(): Promise<string | undefined> {
  try {
    const u = await getMeta<{ id?: string }>('session_user')
    return u?.id ? String(u.id) : undefined
  } catch {
    return undefined
  }
}

/** আউটবক্সে এখনো অপেক্ষমাণ (ফ্লাশ হয়নি) রো-কী সেট — pull LWW-তে লোকাল-সুরক্ষার জন্য */
async function pendingRowKeys(): Promise<Set<string>> {
  const db = getDb()
  const entries = await db.outbox.toArray()
  const set = new Set<string>()
  for (const e of entries) {
    if (e.op !== 'delete') set.add(`${e.table}:${e.rowId}`)
  }
  return set
}

// ─── Flush ───────────────────────────────────────────────────────────────────

async function flushOutbox(): Promise<number> {
  const db = getDb()
  const deviceId = await getDeviceId()
  const uid = await sessionUserId()
  let applied = 0

  // অন্য অ্যাকাউন্টের বাকি মিউটেশন এখানে ফ্লাশ হলে সার্ভার নতুন ইউজারের নামে
  // লিখে ফেলত — ওগুলো স্থায়ীভাবে dead চিহ্নিত (অর্ডার হারায় না, ভুল অ্যাকাউন্টেও যায় না)
  const all = await db.outbox.toArray()
  const foreign = all.filter(
    (e) => e.deadAt == null && typeof e.ownerUserId === 'string' && uid != null && e.ownerUserId !== uid,
  )
  if (foreign.length) {
    await db.outbox.bulkPut(
      foreign.map((e) => ({ ...e, deadAt: Date.now(), lastError: 'অন্য অ্যাকাউন্টের সারি — ওই অ্যাকাউন্টে ঢুকে আবার চেষ্টা করুন' })),
    )
  }

  // পুরনো ভার্সনের আটকে-থাকা অর্ডার-সারি অটো-পুনরুদ্ধার: আগের বিল্ডে
  // (ক) idempotencyKey ছিল না / ৭৯-অক্ষরের ছিল → সার্ভার এখন নেয়
  // (খ) সিঙ্ক-ইঞ্জিন ফেটা ছিল → সার্ভার এখন ঠিক
  // (গ) ট্রানজিয়েন্ট সার্ভার-ত্রুটির জেনেরিক মেসেজে dead-letter হয়ে যাওয়া সারি —
  //     সার্ভার এখন retryable চিহ্ন দেয়, আর কখনো ওই পথে dead হবে না; আগের শিকারগুলো রিসেট
  // শুধু সেই লিগ্যাসি-বাগের শিকার সারি রিসেট হবে — বিজনেস-রিজেকশন (স্টক শেষ,
  // ওয়ালেট কম, সিকিউরিটি উত্তর ভুল) চিরকাল রিসেট→রিজেক্ট লুপে আটকাত, সেগুলো
  // 'আবার চেষ্টা করুন' বাটন দিয়ে ইউজার নিজে চালাবে।
  const legacyTransient = (msg: unknown): boolean =>
    typeof msg === 'string' && (msg.includes('idempotencyKey') || msg.includes('আবার চেষ্টা হবে') || msg.includes('সার্ভার ত্রুটি'))
  const stuckOrders = all.filter(
    (e) =>
      e.table === 'orders' && e.op === 'insert' && (e.deadAt != null || e.attempts >= MAX_ATTEMPTS) &&
      // অন্য-অ্যাকাউন্টের সারি এখানে রিসেট করা হবে না (নিচে foreign ব্লক আবার dead করবে — পিং-পং ব্যয়)
      !(typeof e.ownerUserId === 'string' && uid != null && e.ownerUserId !== uid) &&
      // পার্মানেন্ট বিজনেস-রিজেকশন অটো-রিসেট নয় — শুধু লিগ্যাসি idempotencyKey/ট্রানজিয়েন্ট-বাগ
      (e.errKind !== 'rejected' || legacyTransient(e.lastError)),
  )
  if (stuckOrders.length) {
    await db.outbox.bulkPut(
      stuckOrders.map((e) => ({ ...e, attempts: 0, deadAt: undefined, lastError: undefined, errKind: undefined })),
    )
    notify?.({ pendingCount: await db.outbox.count(), deadCount: await deadCount() })
  }

  // রিকনসিলিয়েশন — লোকালে অর্ডার আছে (orderNo 'local-pending') কিন্তু আউটবক্স
  // এন্ট্রি নেই (আগের নন-অ্যাটমিক insertRemote-এ enqueue ফেল করলে এমন হতো) —
  // ওগুলো এখানেই নতুন করে কিউ করা, নইলে চিরকাল '⏳ সিঙ্ক হচ্ছে…' দেখাত
  try {
    const queuedOrderIds = new Set(all.filter((e) => e.table === 'orders' && e.deadAt == null).map((e) => e.rowId))
    const locals = (await db.orders.toArray()) as { id?: unknown; orderNo?: unknown; updatedAt?: unknown }[]
    const orphans = locals.filter(
      (o) => o.id && (o.orderNo == null || o.orderNo === 'local-pending') && !queuedOrderIds.has(String(o.id)),
    )
    if (orphans.length) {
      for (const o of orphans) {
        await db.outbox.put({
          id: newId(),
          table: 'orders',
          op: 'insert',
          rowId: String(o.id),
          row: o as unknown as Record<string, unknown>,
          updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : new Date().toISOString(),
          createdAt: Date.now(),
          attempts: 0,
          ...(uid ? { ownerUserId: uid } : {}),
        })
      }
      notify?.({ pendingCount: await db.outbox.count(), deadCount: await deadCount() })
    }
  } catch { /* রিকনসিলিয়েশন ফেল হলেও সাধারণ ফ্লাশ চলবে */ }

  // এই রানে যে-এন্ট্রিগুলো রিজেক্ট খেয়েছে সেগুলো আবার পুশ নয় — তবে তাদের পিছনের
  // সারি আটকে থাকবে না (আগে প্রথম ব্যাচে একটা poison-এন্ট্রি থাকলে পুরো ফ্লাশ থেমে যেত)
  const triedThisRun = new Set<string>()
  let batches = 0
  for (;;) {
    if (++batches > 40) break // সেফটি-গার্ড — ~১০০০ মিউটেশন/রান
    const batch = (await db.outbox
      .orderBy('createdAt')
      .filter((e) => e.attempts < MAX_ATTEMPTS && e.deadAt == null && !triedThisRun.has(e.id))
      .limit(BATCH_SIZE)
      .toArray())
    if (batch.length === 0) break

    let res: { ok: true; results: SyncMutationResult[]; serverTime: string }
    try {
      res = await apiFetch<{ ok: true; results: SyncMutationResult[]; serverTime: string }>(
        '/api/sync/push',
        {
          method: 'POST',
          body: {
            deviceId,
            mutations: batch.map((e) => ({
              id: e.id,
              table: e.table,
              op: e.op,
              rowId: e.rowId,
              row: e.row,
              updatedAt: e.updatedAt,
            })),
          },
        },
      )
    } catch (e) {
      // ব্যাচ-লেভেল ব্যর্থতা (৪২৯ রেট-লিমিট, ৫০০, ৪০১, নেটডাউন, টাইমআউট) = এন্ট্রির দোষ নয় —
      // আগে প্রতিটায় attempts+১ বসাত, ফলে ~৮ চক্রের ৪২৯/৫০০-ঝড়ে সঠিক অর্ডারও
      // পার্মানেন্ট dead-letter হয়ে '⚠ সিঙ্ক ব্যর্থ' দেখাত। এখন শুধু কারণ-লেখা বসে,
      // attempts না বাড়ে — রিট্রাই টাইম-চালিতই। (৪০১-এ কিছু না লিখে ছুঁড়ি —
      // runSync-এর sessionExpired-পথ সামলাবে)
      if (e instanceof ApiError && e.status === 401) throw e
      const msg = e instanceof Error ? e.message : 'নেটওয়ার্ক সমস্যা'
      await db.outbox.bulkPut(
        batch.map((en) => ({ ...en, lastError: msg, errKind: 'network' as const })),
      )
      notify?.({ pendingCount: await db.outbox.count(), deadCount: await deadCount() })
      throw e
    }

    const byId = new Map(res.results.map((r) => [r.id, r]))
    const toRemove: string[] = []
    const failed: { key: string; changes: Partial<typeof batch[number]> }[] = []

    for (const entry of batch) {
      triedThisRun.add(entry.id)
      const r = byId.get(entry.id)
      if (!r) {
        failed.push({ key: entry.id, changes: { attempts: entry.attempts + 1, lastError: 'রেসপন্সে রেজাল্ট নেই' } })
        continue
      }
      if (r.status === 'rejected') {
        // ট্রানজিয়েন্ট সার্ভার-ত্রুটি (retryable) — এন্ট্রির দোষ নয়: attempts না বাড়িয়ে
        // network-কাইন্ডে রাখা হয় → টাইম-চালিত রিট্রাই চলতে থাকে, স্থায়ী '⚠ সিঙ্ক ব্যর্থ'
        // dead-letter আর হয় না (আগের মূল কাস্টমার-কমপ্লেইন)
        if ((r as { retryable?: boolean }).retryable === true) {
          failed.push({ key: entry.id, changes: { lastError: r.message, errKind: 'network' as const } })
          continue
        }
        const attempts = entry.attempts + 1
        failed.push({
          key: entry.id,
          changes: attempts >= MAX_ATTEMPTS
            ? { attempts, lastError: r.message, errKind: 'rejected' as const, deadAt: Date.now() }
            : { attempts, lastError: r.message, errKind: 'rejected' as const },
        })
        continue
      }
      // applied / duplicate / no_op / conflict → সার্ভারের সিদ্ধান্তই চূড়ান্ত
      toRemove.push(entry.id)
      if (r.serverRow && typeof r.serverRow === 'object') {
        const rowId = String((r.serverRow as Record<string, unknown>).id ?? entry.rowId)
        // সার্ভার এইমাত্র এই রো লিখেছে — এটিই সত্য। LWW-তে ফেললে ডিভাইস-ঘড়ি
        // এগিয়ে থাকলে 'local-pending' অর্ডার চিরকাল স্থির থাকত (ঘড়ি-স্কিউ বাগ)
        await applyServerRow(rowId, entry.table, r.serverRow as SyncRow)
      }
      applied += 1
    }

    if (toRemove.length) await db.outbox.bulkDelete(toRemove)
    if (failed.length) {
      await db.outbox.bulkPut(
        batch
          .filter((e) => failed.some((f) => f.key === e.id))
          .map((e) => {
            const f = failed.find((x) => x.key === e.id)!
            return { ...e, ...f.changes }
          }),
      )
    }

    notify?.({ pendingCount: await db.outbox.count(), deadCount: await deadCount() })

    // ফেল-করা এন্ট্রি এই রানে আর পুশ হবে না (triedThisRun)। ব্যাচ সাইজে ভরা ছিল মানে
    // পিছনে আরো এলিজিবল এন্ট্রি থাকতে পারে — চালিয়ে যাও (poison-এন্ট্রি আর আটকাবে না);
    // ছোট ব্যাচ মানে বাকি সব এন্ট্রি এই রানেই চেষ্টা হয়ে গেছে — শেষ।
    if (batch.length < BATCH_SIZE) break
  }

  return applied
}

async function deadCount(): Promise<number> {
  // আগে পুরো আউটবক্স toArray() + মেমরি-ফিল্টার হত — বড় আউটবক্সে প্রতি নোটিফাই-এ O(n) মেমরি;
  // Dexie Collection.count() সারি মেমরিতে আনে না — বড় আউটবক্সেও হালকা
  return await getDb().outbox
    .filter((e) => e.deadAt != null || e.attempts >= MAX_ATTEMPTS)
    .count()
}

/** সার্ভারের সদ্য-অ্যাপ্লাইড রো — শর্তহীনভাবে লোকালে বসে (সার্ভারই সত্য);
 *  স্টোর না থাকা টেবিল (intent_events ইত্যাদি) নিরাপদে স্কিপ। */
async function applyServerRow(rowId: string, table: string, row: SyncRow): Promise<void> {
  const db = getDb()
  if (!hasDexieStore(db, table)) return
  await db.table(table).put(row)
}

// ─── Pull ────────────────────────────────────────────────────────────────────

async function pullChanges(): Promise<void> {
  const db = getDb()
  const since = await getMeta<string>('last_pull_cursor')
  lastPulledTables = []
  // লোকালে এখনো ফ্লাশ হয়নি রো — এগুলোর ভার্সন ডিভাইস-ঘড়ি ঘড়ি-স্কিউতে
  // এগিয়ে থাকলেও লোকালই জিতবে (আন-পুশড কাজ); বাকি সব রোতে সার্ভারই সত্য।
  const pending = await pendingRowKeys()

  // স্টেল অর্ডার রিফ্রেশ — পুরনো বিল্ডে লেখা রো-তে deliveryOtp/অর্ডার-নম্বর বাদ
  // পড়লে কার্সর তাদের পার করে গিয়ে থাকলে কখনো ফিরত আসত না। এই id-গুলো
  // সার্ভার কার্সর-বাইপাস করে ফেরত দেয় — লোকাল রো সম্পূর্ণ হয়ে যায়।
  // রাইডার বাদ — তার অর্ডারে OTP সার্ভার-সাইডেই লুকানো, কখনো আসবেই না।
  let refreshIds: Record<string, string[]> | undefined
  try {
    const su = await getMeta<{ id?: string; role?: string }>('session_user')
    if (su?.role !== 'rider') {
      const acts = (await db.orders.toArray()) as { id?: unknown; status?: unknown; deliveryOtp?: unknown }[]
      const stale = acts
        .filter((o) => o.id && !['DELIVERED', 'CANCELLED', 'RETURNED'].includes(String(o.status ?? 'PENDING')) && typeof o.deliveryOtp !== 'string')
        .map((o) => String(o.id))
        .slice(0, 50)
      if (stale.length) refreshIds = { orders: stale }
    }
  } catch { /* ignore — রিফ্রেশ না হলেও সিঙ্ক চলবে */ }

  // hasMore-পুল সংশোধন: সার্ভার প্রতি টেবিলে সবচেয়ে পুরনো take সারি দেয়। আগে প্রতি
  // রাউন্ডেই কার্সর res.cursor-এ এগিয়ে যেত — ক্যাপ ছাড়ানো টেবিলের বাকি (পুরনো) সারি
  // কার্সরের আগে চলে যেত আর কখনো ফিরত আসত না (স্থায়ী সাইলেন্ট ডেটা-লস)। এখন
  // hasMore চলাকালীন baseSince-এই পুনঃপুল হয়; শেষ রাউন্ডে (!anyMore) কার্সর এগোয়।
  const baseSince = since
  let cursor = since
  for (let round = 0; round < 8; round++) {
    const useSince = cursor
    const res = await apiFetch<SyncPullResponse>('/api/sync/pull', {
      method: 'POST',
      body: { ...(useSince ? { since: useSince } : {}), ...(refreshIds ? { refreshIds } : {}) },
      // pull-এ অনেক টেবিল + serverless কোল্ড স্টার্ট থাকতে পারে — 20s ডিফল্টে
      // অবৈধ রেসপন্স ড্রপ হয়ে সিঙ্ক 'ত্রুটি' দেখাত (প্যারালাইজের পরেও সেফটি মার্জিন)
      timeoutMs: 45_000,
    })

    let anyMore = false
    let putCount = 0
    for (const [table, { rows, hasMore }] of Object.entries(res.tables)) {
      if (hasMore) anyMore = true
      if (!rows.length) continue
      // সার্ভার এমন টেবিলও পাঠাতে পারে যার ক্লায়েন্ট Dexie স্টোর নেই (যেমন
      // audit_logs/demand_signals — স্টাফ টেবিল)। db.table() এর জন্য NotFoundError
      // ছুঁড়লে কার্সর সেভ হয় না ও প্রতি পুল ফুল-স্ন্যাপশট+ত্রুটি হয় — তাই স্কিপ।
      if (!hasDexieStore(db, table)) continue
      lastPulledTables.push(table)
      const t = db.table(table)
      const keys = rows.map((r) => String((r as SyncRow).id))
      const existing = (await t.bulkGet(keys)) as (SyncRow | undefined)[]
      const toPut: SyncRow[] = []
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i] as SyncRow
        const ex = existing[i]
        if (!ex) {
          toPut.push(row)
          continue
        }
        // এই রোতে আন-পুশড লোকাল মিউটেশন থাকলে ঘড়ি-তুলনা রক্ষাকর্তা — স্থানীয় নতুন হলে রাখো।
        // নইলে (আগেই সিঙ্কড রো) সার্ভারই জিতবে — ডিভাইস-ঘড়ি এগিয়ে থাকলেও স্ট্যাটাস/OTP/নম্বর আটকে থাকত না।
        if (pending.has(`${table}:${String(ex.id)}`)) {
          const [exT, newT] = [await rowTimestamp(ex), await rowTimestamp(row)]
          if (newT >= exT) toPut.push(row)
        } else {
          toPut.push(row)
        }
      }
      if (toPut.length) {
        putCount += toPut.length
        await t.bulkPut(toPut)
      }
    }

    cursor = res.cursor
    if (!anyMore) {
      // পুরো ডেল্টা শেষ — তখনই কার্সর সেভ; hasMore থাকলে এই কার্সর সেভ করলেই
      // বাকি সারি চিরতরে স্কিপ হয়ে যেত
      await setMeta('last_pull_cursor', res.cursor)
      break
    }
    // hasMore কিন্তু নতুন কোনো সারি না এলে বাকিগুলো লোকালে আগেই আছে — ধরা খেয়েছে, শেষ
    if (putCount === 0) {
      await setMeta('last_pull_cursor', res.cursor)
      break
    }
    // hasMore — একই baseSince-এ আবার পুল (>= কার্সরে ডুপ্লিকেট আসে, LWW-মার্জ নিরীক্ষিত);
    // পুরনো কার্সর সাময়িকভাবে ধরে রাখা হয় যাতে ফেল হলে পরের পুলও ঠিক জায়গা থেকে শুরু হয়
    cursor = baseSince
  }
}

// ─── মূল চক্র ────────────────────────────────────────────────────────────────

export async function runSync(): Promise<'done' | 'skipped' | 'offline' | 'auth' | 'failed'> {
  if (running) return 'skipped'
  running = true
  try {
    const token = await getMeta<string>('session_token')
    if (!token) return 'skipped' // গেস্ট — সিঙ্ক নয়

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      notify?.({ status: 'offline', error: null })
      return 'offline'
    }

    notify?.({ status: 'syncing', error: null })
    try {
      await flushOutbox()
      await pullChanges()
      const last = new Date().toISOString()
      const db = getDb()
      notify?.({ status: 'idle', lastSyncAt: last, error: null, pendingCount: await db.outbox.count(), deadCount: await deadCount() })
      backoffMs = 0
      notifyApplied() // নতুন/বদলানো ডেটা এলে প্যানেলগুলো UI অটো-আপডেট করবে
      return 'done'
    } catch (e) {
      // ব্যাকঅফ — বারবার ব্যর্থ হলে পোলিং ধীর করে সার্ভার বাঁচাও
      backoffMs = Math.min(backoffMs + BACKOFF_STEP_MS, BACKOFF_MAX_MS)
      if (e instanceof OfflineError) {
        notify?.({ status: 'offline', error: e.message, deadCount: await deadCount() })
        return 'offline'
      }
      if (e instanceof ApiError && e.status === 401) {
        // সেশন শেষ — sync স্টোর শুনে auth স্টোরের sessionExpired() ডাকবে
        notify?.({ status: 'error', error: 'সেশন শেষ — আবার লগইন করুন' })
        return 'auth'
      }
      notify?.({ status: 'error', error: e instanceof Error ? e.message : 'সিঙ্ক ব্যর্থ', deadCount: await deadCount() })
      return 'failed'
    }
  } finally {
    running = false
  }
}

/** enqueue-পরবর্তী ডিবাউন্সড সিঙ্ক */
export function scheduleSync(delayMs = DEBOUNCE_MS): void {
  if (typeof window === 'undefined') return
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    void runSync()
  }, delayMs)
}

/** অ্যাপ লাইফটাইমে একবার — online/interval লিসেনার */
export function startSyncLoop(): void {
  if (started || typeof window === 'undefined') return
  started = true
  window.addEventListener('online', () => void runSync())
  window.addEventListener('offline', () => notify?.({ status: 'offline' }))
  // ট্যাবে ফিরে এলেই সাথে সাথে সিঙ্ক — রিফ্রেশের অভ্যাস বন্ধ
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void runSync()
      scheduleNextPull()
    }
  })
  scheduleNextPull()
  void runSync()
}

/** অ্যাডাপ্টিভ ইন্টারভাল — দৃশ্যমান ৮সে + ব্যাকঅফ, লুকানো ৬০সে */
function scheduleNextPull(): void {
  if (pullTimer) clearTimeout(pullTimer)
  const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
  const base = hidden ? PULL_INTERVAL_HIDDEN_MS : PULL_INTERVAL_MS
  const ms = Math.min(base + backoffMs, 120_000)
  pullTimer = setTimeout(() => {
    void runSync().finally(() => scheduleNextPull())
  }, ms)
}
