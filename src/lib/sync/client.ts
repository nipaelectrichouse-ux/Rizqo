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
import { apiFetch, ApiError, OfflineError } from '@/lib/api-client'
import type { SyncMutationResult, SyncPullResponse } from '@/lib/sync/types'

const BATCH_SIZE = 25
const MAX_ATTEMPTS = 8
// Real-time (§লাইভ): স্ট্যাটাস বদল ক্লায়েন্টে অটো দেখাতে হবে — রিফ্রেশ নয়।
// Vercel serverless-এ WebSocket ভরসাঅযোগ্য নয়, তাই স্মার্ট ফাস্ট-পোলিং:
//   দৃশ্যমান ট্যাবে ৮ সেকেন্ড, লুকানো ট্যাবে ৬০ সেকেন্ড, ব্যর্থতায় ব্যাকঅফ।
// pull ডেল্টা-কার্সর ভিত্তিক — খালি ট্যাবেলে পেলোড কয়েকশ বাইট, তাই সস্তা।
const PULL_INTERVAL_MS = 8_000
const PULL_INTERVAL_HIDDEN_MS = 60_000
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

// ─── Flush ───────────────────────────────────────────────────────────────────

async function flushOutbox(): Promise<number> {
  const db = getDb()
  const deviceId = await getDeviceId()
  let applied = 0

  for (;;) {
    const batch = await db.outbox
      .orderBy('createdAt')
      .filter((e) => e.attempts < MAX_ATTEMPTS)
      .limit(BATCH_SIZE)
      .toArray()
    if (batch.length === 0) break

    const res = await apiFetch<{ ok: true; results: SyncMutationResult[]; serverTime: string }>(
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

    const byId = new Map(res.results.map((r) => [r.id, r]))
    const toRemove: string[] = []
    const failed: { key: string; changes: Partial<typeof batch[number]> }[] = []

    for (const entry of batch) {
      const r = byId.get(entry.id)
      if (!r) {
        failed.push({ key: entry.id, changes: { attempts: entry.attempts + 1, lastError: 'রেসপন্সে রেজাল্ট নেই' } })
        continue
      }
      if (r.status === 'rejected') {
        failed.push({ key: entry.id, changes: { attempts: entry.attempts + 1, lastError: r.message } })
        continue
      }
      // applied / duplicate / no_op / conflict → সার্ভারের সিদ্ধান্তই চূড়ান্ত
      toRemove.push(entry.id)
      if (r.serverRow && typeof r.serverRow === 'object') {
        const rowId = String((r.serverRow as Record<string, unknown>).id ?? entry.rowId)
        await mergeServerRow(rowId, entry.table, r.serverRow as SyncRow)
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

    notify?.({ pendingCount: await db.outbox.count() })

    // ব্যাচে কিছু ফেল করলে লুপ চালিয়ে গেলে ওগুলো আবার হাজির হবে — থামুন
    if (failed.length) break
  }

  return applied
}

/** সার্ভার রো → Dexie (conflict/duplicate/pull — সবখানে এই মার্জ) */
async function mergeServerRow(rowId: string, table: string, row: SyncRow): Promise<void> {
  const db = getDb()
  const t = db.table(table)
  const existing = (await t.get(rowId)) as SyncRow | undefined
  if (!existing) {
    await t.put(row)
    return
  }
  const [exT, newT] = await Promise.all([rowTimestamp(existing), rowTimestamp(row)])
  if (newT >= exT) await t.put(row)
}

// ─── Pull ────────────────────────────────────────────────────────────────────

async function pullChanges(): Promise<void> {
  const db = getDb()
  const since = await getMeta<string>('last_pull_cursor')
  lastPulledTables = []

  const res = await apiFetch<SyncPullResponse>('/api/sync/pull', {
    method: 'POST',
    body: since ? { since } : {},
    // pull-এ অনেক টেবিল + serverless কোল্ড স্টার্ট থাকতে পারে — 20s ডিফল্টে
    // অবৈধ রেসপন্স ড্রপ হয়ে সিঙ্ক 'ত্রুটি' দেখাত (প্যারালাইজের পরেও সেফটি মার্জিন)
    timeoutMs: 45_000,
  })

  for (const [table, { rows }] of Object.entries(res.tables)) {
    if (!rows.length) continue
    // সার্ভার এমন টেবিলও পাঠাতে পারে যার ক্লায়েন্ট Dexie স্টোর নেই (যেমন
    // audit_logs/demand_signals — স্টাফ টেবিল)। db.table() এর জন্য NotFoundError
    // ছুঁড়লে কার্সর সেভ হয় না ও প্রতি পুল ফুল-স্ন্যাপশট+ত্রুটি হয় — তাই স্কিপ।
    if (!db.tables.some((t) => t.name === table)) continue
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
      // LWW: লোকাল রো আন-পুশড নতুন হলে (আউটবক্সে আছে) ওভাররাইট নয়
      const [exT, newT] = [await rowTimestamp(ex), await rowTimestamp(row)]
      if (newT >= exT) toPut.push(row)
    }
    if (toPut.length) await t.bulkPut(toPut)
  }

  await setMeta('last_pull_cursor', res.cursor)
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
      notify?.({ status: 'idle', lastSyncAt: last, error: null, pendingCount: await db.outbox.count() })
      backoffMs = 0
      notifyApplied() // নতুন/বদলানো ডেটা এলে প্যানেলগুলো UI অটো-আপডেট করবে
      return 'done'
    } catch (e) {
      // ব্যাকঅফ — বারবার ব্যর্থ হলে পোলিং ধীর করে সার্ভার বাঁচাও
      backoffMs = Math.min(backoffMs + BACKOFF_STEP_MS, BACKOFF_MAX_MS)
      if (e instanceof OfflineError) {
        notify?.({ status: 'offline', error: e.message })
        return 'offline'
      }
      if (e instanceof ApiError && e.status === 401) {
        // সেশন শেষ — auth স্টোর শুনবে
        notify?.({ status: 'error', error: 'সেশন শেষ — আবার লগইন করুন' })
        return 'auth'
      }
      notify?.({ status: 'error', error: e instanceof Error ? e.message : 'সিঙ্ক ব্যর্থ' })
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
