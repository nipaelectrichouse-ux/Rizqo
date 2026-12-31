/**
 * রিজকো — আউটবক্স (ক্লায়েন্ট মিউটেশন কিউ)
 *
 * স্পেক §২.১: "প্রতিটি লেখা: (১) লোকাল DB, (২) আউটবক্স, তারপরই ইউজারকে
 * সফল দেখানো।" সার্ভার পুশ ব্যর্থ হলেও ডাটা নিরাপদ — নেট এলে আবার যাবে।
 *
 * লিখার শ্রেণি (কল করার অর্ডার):
 *   writeLocal() → লোকাল Dexie রো বসায়
 *   enqueue()    → আউটবক্সে মিউটেশন যোগ + ডিবাউন্সড সিঙ্ক শিডিউল
 */
import { getDb, getDeviceId, getMeta } from '@/lib/db'
import { newId } from '@/lib/id'

export interface EnqueueInput {
  table: string
  op: 'insert' | 'update' | 'delete'
  rowId: string
  row?: Record<string, unknown>
  /** পরিবর্তনের ডিভাইস-টাইম; না দিলে এখন */
  updatedAt?: string
}

/** এন্ট্রি তৈরির সময়কার অ্যাকাউন্ট — লগআউটের পর অন্য অ্যাকাউন্টে ফ্লাশ হলে
 *  সার্ভার ownerFields নতুন ইউজারকে বসিয়ে দেয় — অন্যের অর্ডার ওয়ালেট/অ্যাকাউন্টে চলে যায়। */
async function currentOwnerUserId(): Promise<string | undefined> {
  try {
    const u = await getMeta<{ id?: string }>('session_user')
    return u?.id ? String(u.id) : undefined
  } catch {
    return undefined
  }
}

export async function enqueue(input: EnqueueInput): Promise<void> {
  const db = getDb()
  const ownerUserId = await currentOwnerUserId()
  const entry = {
    id: newId(),
    table: input.table,
    op: input.op,
    rowId: input.rowId,
    row: input.row,
    updatedAt: input.updatedAt ?? new Date().toISOString(),
    createdAt: Date.now(),
    attempts: 0,
    ...(ownerUserId ? { ownerUserId } : {}),
  }
  await db.outbox.put(entry)
  const { scheduleSync } = await import('./client')
  scheduleSync()
}

/** insert-এর জন্য ক্লায়েন্ট-জেনারেটেড রো তৈরির শর্টকাট */
export function makeRow(fields: Record<string, unknown>): Record<string, unknown> {
  return {
    id: newId(),
    updatedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    ...fields,
  }
}

/** লোকাল রো লেখা (কার্ট/লোকেশন/ওয়াচ — সব পুশযোগ্য লেখায়) */
export async function writeLocal(table: string, row: Record<string, unknown>): Promise<void> {
  await getDb().table(table).put(row)
}

/** insert প্যাটার্ন: লোকাল লেখা + আউটবক্স — এক ট্রানজেকশনে (আগে দুই-ধাপ ছিল:
 *  লোকাল লেখা হয়ে enqueue ফেল হলে রো চিরকাল 'local-pending' অবস্থায় আটকে থাকত) */
export async function insertRemote(
  table: string,
  fields: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const row = makeRow(fields)
  const db = getDb()
  const ownerUserId = await currentOwnerUserId()
  const entry = {
    id: newId(),
    table,
    op: 'insert' as const,
    rowId: row.id as string,
    row,
    updatedAt: (row.updatedAt as string) ?? new Date().toISOString(),
    createdAt: Date.now(),
    attempts: 0,
    ...(ownerUserId ? { ownerUserId } : {}),
  }
  await db.transaction('rw', db.table(table), db.outbox, async () => {
    await db.table(table).put(row)
    await db.outbox.put(entry)
  })
  const { scheduleSync } = await import('./client')
  scheduleSync()
  return row
}

/** update প্যাটার্ন: লোকাল রো মার্জ + সম্পূর্ণ রো আউটবক্সে (LWW full-row) — এক ট্রানজেকশনে */
export async function updateRemote(
  table: string,
  rowId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const db = getDb()
  const existing = await db.table(table).get(rowId)
  if (!existing) throw new Error(`${table}/${rowId} লোকাল রো নেই`)
  const row: Record<string, unknown> = { ...existing, ...patch, updatedAt: new Date().toISOString() }
  const ownerUserId = await currentOwnerUserId()
  const entry = {
    id: newId(),
    table,
    op: 'update' as const,
    rowId,
    row,
    updatedAt: (row.updatedAt as string),
    createdAt: Date.now(),
    attempts: 0,
    ...(ownerUserId ? { ownerUserId } : {}),
  }
  await db.transaction('rw', db.table(table), db.outbox, async () => {
    await db.table(table).put(row)
    await db.outbox.put(entry)
  })
  const { scheduleSync } = await import('./client')
  scheduleSync()
}

/** delete প্যাটার্ন: লোকাল থেকে তৎক্ষণাৎ সরানো + আউটবক্স */
export async function deleteRemote(table: string, rowId: string): Promise<void> {
  await getDb().table(table).delete(rowId)
  await enqueue({ table, op: 'delete', rowId, updatedAt: new Date().toISOString() })
}

/** ডিভাইস আইডি সহ রেডি কনটেক্সট (ডিবাগ কনসোলে দেখানোর জন্য) */
export async function outboxSnapshot() {
  const db = getDb()
  const [entries, deviceId] = await Promise.all([db.outbox.toArray(), getDeviceId()])
  return { entries, deviceId }
}

/**
 * ডেড-লেটার পুনরুদ্ধার — ব্যবহারকারী 'আবার চেষ্টা করুন' চাপলে ব্যর্থ মিউটেশন
 * (attempts ≥ MAX / deadAt বসানো) নতুন করে চেষ্টা করা হয়।
 */
export async function retryOutbox(): Promise<number> {
  const db = getDb()
  const all = await db.outbox.toArray()
  const stuck = all.filter((e) => e.deadAt != null || e.attempts >= 8)
  if (stuck.length === 0) return 0
  await db.outbox.bulkPut(
    stuck.map((e) => ({ ...e, attempts: 0, deadAt: undefined, lastError: undefined })),
  )
  const { runSync } = await import('./client')
  void runSync()
  return stuck.length
}
