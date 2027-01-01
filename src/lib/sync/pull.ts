/**
 * রিজকো — Pull বিল্ডার (সার্ভার)
 *
 * কার্সর-ভিত্তিক ইনক্রিমেন্টাল পুল:
 *   ক্লায়েন্ট `since` (আগের পুলের serverTime) পাঠায় → প্রতি টেবিলে
 *   cursorField >= since রো স্কোপ-সহ ফেরত। `>=` ব্যবহার করে একই ms-এ লেখা
 *   রো মিস হওয়ার ঝুঁকি বন্ধ; ডুপ্লিকেট রো ক্লায়েন্ট LWW-মার্জে নিরীক্ষিত।
 *
 * স্কোপ (registry.pullAccess):
 *   মালিকানা টেবিল → শুধু নিজের রো; স্টাফ র‍্যাঙ্ক ≥ bypass → আনস্কোপড।
 */
import { prisma } from '@/lib/prisma'
import { REGISTRY, pullAccess, type TableRule, type OwnerVia } from './registry'
import type { SyncPullTableResult } from './types'

export interface PullUser {
  id: string
  role: string
  rank: number
}

type Delegate = {
  findMany: (args: unknown) => Promise<Record<string, unknown>[]>
}

function delegateFor(rule: TableRule): Delegate {
  const d = (prisma as unknown as Record<string, Delegate>)[rule.model]
  if (!d) throw new Error(`pull: model "${rule.model}" missing`)
  return d
}

/** রো-এর cursorField সাইজ সীমা রাখতে select তৈরি */
function selectFor(rule: TableRule): Record<string, true> | undefined {
  // undefined = সব scalar; null = টেবিলই পুলযোগ্য নয় (pullAccess আগে ব্লক করে)
  if (rule.pullFields === undefined || rule.pullFields === null) return undefined
  const sel: Record<string, true> = { id: true, [rule.cursorField]: true }
  for (const f of rule.pullFields) sel[f] = true
  for (const f of rule.ownerFields ?? []) sel[f] = true
  return sel
}

function scopeWhere(rule: TableRule, user: PullUser, scoped: boolean): Record<string, unknown> {
  if (!scoped) return {}
  const ors: Record<string, unknown>[] = []
  for (const f of rule.ownerFields ?? []) ors.push({ [f]: user.id })
  for (const v of rule.ownerVia ?? []) {
    // to-many relation → `{ logs: { some: { userId } } }`; to-one → `{ order: { customerId } }`
    ors.push(v.many ? { [v.relation]: { some: { [v.field]: user.id } } } : { [v.relation]: { [v.field]: user.id } })
  }
  if (ors.length === 0) return { id: '___no_access___' } // ডিফেন্সিভ — কিছুই না ফেরত
  return ors.length === 1 ? ors[0]! : { OR: ors }
}

export interface PullResult {
  serverTime: Date
  tables: Record<string, SyncPullTableResult>
}

export async function buildPull(
  user: PullUser,
  since: Date | null,
  wantedTables: string[] | null,
  clientLimit: number | null,
  refreshIds?: Record<string, string[]>,
): Promise<PullResult> {
  const serverTime = new Date()
  const hardCap = 500

  // প্রতিটি টেবিলের কোয়েরি স্বাধীন — সিরিয়াল লুপে Vercel(US)→TiDB(SG) RTT
  // ~৭০০ms/কোয়েরি × ২২ টেবিল ≈ ১৭ সেকেন্ড, ক্লায়েন্ট ২০s টাইমআউট ভেঙে
  // সিঙ্ক 'ত্রুটি' দেখাত ও শপ খালি থাকত। তাই Promise.all-এ সমান্তরাল পুল।
  const prepared = Object.entries(REGISTRY)
    .map(([key, rule]) => ({ key, rule, access: pullAccess(rule, user.rank) }))
    .filter(({ key, access }) => (!wantedTables || wantedTables.includes(key)) && access.allowed)

  const results = await Promise.all(
    prepared.map(async ({ key, rule, access }): Promise<[string, SyncPullTableResult] | null> => {
      // এক টেবিলের কোয়েরি ফেল করলে আগে পুরো Promise.all রিজেক্ট হত → পুরো পুল ৫০০ →
      // 'সিঙ্ক ব্যর্থ' → পরের পুল ফুল-স্ন্যাপশট। এখন ফেল-করা টেবিল খালি ফেরত — বাকি
      // টেবিল চলে, পরের পোলে ওই টেবিল নিজে থেকেই আবার চেষ্টা হবে
      try {
        const delegate = delegateFor(rule)
        const where: Record<string, unknown> = { ...scopeWhere(rule, user, access.scoped), ...rule.pullWhere }
        if (since) where[rule.cursorField] = { gte: since }

        const take = Math.min(rule.pullLimit ?? hardCap, hardCap)
        const args = {
          where,
          ...(selectFor(rule) ? { select: selectFor(rule) } : {}),
          orderBy: { [rule.cursorField]: 'asc' as const },
          take: Math.max(1, Math.min(clientLimit ?? take, take)),
        }
        // hasMore জানতে take+1 — ছোট টেবিলেও কাজ করে
        let rows = await delegate.findMany({ ...args, take: args.take + 1 })
        const hasMore = rows.length > args.take
        rows = rows.slice(0, args.take)

        // কার্সর-বাইপাস রিফ্রেশ — ক্লায়েন্টের স্টেল রো সারানো (যেমন পুরনো বিল্ডে
        // লেখা অর্ডারে deliveryOtp/অর্ডার-নম্বর বাদ পড়া; কার্সর এগিয়ে গেলে আর
        // কখনো আসত না)। স্কোপ এখানেও কঠোর — নিজের রো ছাড়া কিছু আসে না।
        const wantIds = refreshIds?.[key]
        if (wantIds?.length) {
          const got = new Set(rows.map((r) => String((r as { id: unknown }).id)))
          const missing = wantIds.filter((x) => !got.has(x))
          if (missing.length) {
            const extra = await delegate.findMany({
              where: { ...scopeWhere(rule, user, access.scoped), id: { in: missing } },
              ...(selectFor(rule) ? { select: selectFor(rule) } : {}),
            })
            rows = rows.concat(extra)
          }
        }

        // রোল-সংবেদনশীল ফিল্ড বাদ (যেমন rider-এর জন্য deliveryOtp নয়)
        if (rule.hiddenForRoles && rule.hiddenForRoles.roles.includes(user.role as never)) {
          rows = rows.map((r) => {
            const copy = { ...r } as Record<string, unknown>
            // rider নিজে কাস্টমার হিসেবে কেনা অর্ডারের OTP দেখতে পাবে —
            // লুকানো হবে শুধু অন্যের অর্ডারে (ownership-ভিত্তিক, role-ভিত্তিক নয়)
            const ownOrder = key === 'orders' && String((r as { customerId?: unknown }).customerId) === String(user.id)
            if (!ownOrder) for (const f of rule.hiddenForRoles!.fields) delete copy[f]
            return copy
          })
        }

        return [key, { rows, hasMore }]
      } catch (e) {
        console.error('[rizqo] sync pull table error:', key, e)
        return [key, { rows: [], hasMore: false }]
      }
    }),
  )

  const out: Record<string, SyncPullTableResult> = {}
  for (const r of results) if (r) out[r[0]] = r[1]

  return { serverTime, tables: out }
}

/** pullWhere-এর জন্য OwnerVia টাইপ রি-এক্সপোর্ট (registry থেকে) */
export type { OwnerVia }
