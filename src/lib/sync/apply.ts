/**
 * রিজকো — LWW Apply ইঞ্জিন (সার্ভার)
 *
 * এক মিউটেশনের প্রয়োগ — পুরো ইতিহাস নিরীক্ষণযোগ্য:
 *
 *   insert (রো নেই)      → ক্লিন ক্রিয়েট (id/owner/updatedAt সার্ভার-নিয়ন্ত্রিত)
 *   insert (রো আছে)      → LWW পথে (রিট্রাই-সেফ: আগের পুশ ডুবে গেলেও ঠিক)
 *   update  :
 *     - ডিভাইস-টাইম নতুন → হোয়াইটলিস্টেড ফিল্ড আপডেট → 'applied'
 *     - সমান             → 'no_op' + serverRow
 *     - পুরনো            → 'conflict' + serverRow (সার্ভারেরটা জেতে)
 *   delete  :
 *     - রো নেই           → 'applied' (ইডেম্পোটেন্ট)
 *     - ডিভাইস-টাইম ≥ সার্ভার কার্সর → ডিলিট
 *     - পুরনো            → 'conflict' + serverRow
 *
 * ownership: ownerFields-এর কোনো একটায় রো-এর ভ্যালু = userId হতে হবে — না হলে
 * 'rejected'। এক ইউজারের আইডি অনুমান করে অন্যজন রো ছুঁতে পারবে না।
 *
 * P2002 (unique violation): idempotencyKeyField থাকলে সেই ফিল্ডে খুঁজে
 * 'duplicate' + serverRow (অফলাইন অর্ডার রিট্রাই-সেফ); না হলে 'rejected'।
 */
import { prisma } from '@/lib/prisma'
import { AppError } from '@/lib/api'
import { sanitizeRow, clampTimestamp, validateMutationShape } from './sanitizer'
import { REGISTRY, type TableRule } from './registry'
import type { PushContext } from './types'
import type { SyncMutation, SyncMutationResult } from './types'

type Delegate = {
  findUnique: (args: unknown) => Promise<Record<string, unknown> | null>
  create: (args: unknown) => Promise<Record<string, unknown>>
  update: (args: unknown) => Promise<Record<string, unknown>>
  delete: (args: unknown) => Promise<unknown>
}

function delegateFor(rule: TableRule): Delegate {
  const d = (prisma as unknown as Record<string, Delegate>)[rule.model]
  if (!d) throw new AppError(500, 'REGISTRY_BUG', `মডেল "${rule.model}" খুঁজে পাওয়া যায়নি`)
  return d
}

function cursorOf(rule: TableRule, row: Record<string, unknown> | null): number {
  if (!row) return -Infinity
  const v = row[rule.cursorField]
  return v instanceof Date ? v.getTime() : Date.parse(String(v ?? '')) || 0
}

/** ownership যাচাই — একাধিক ownerField-এর যেকোনো একটায় ম্যাচ হলেই হবে */
function owns(existing: Record<string, unknown>, ownerFields: string[] | undefined, userId: string): boolean {
  if (!ownerFields || ownerFields.length === 0) return true // স্টাফ টেবিল (পুশ হয় না)
  return ownerFields.some((f) => existing[f] === userId)
}

export async function applyMutation(
  mutation: SyncMutation,
  ctx: PushContext,
): Promise<SyncMutationResult> {
  // ডিফল্ট 'rejected' — কোনো পথে status বাদ গেলেও ক্লায়েন্ট ভুল ভাবে না
  const result: SyncMutationResult = { id: mutation.id, status: 'rejected' }
  try {
    validateMutationShape(mutation)

    const rule = REGISTRY[mutation.table]
    if (!rule || !rule.push) {
      return { ...result, status: 'rejected', message: `"${mutation.table}" পুশ-সক্ষম টেবিল নয়` }
    }
    if (!(rule.push.ops as string[]).includes(mutation.op)) {
      return { ...result, status: 'rejected', message: `"${mutation.table}"-এ ${mutation.op} অনুমোদিত নয়` }
    }
    if (rule.push.roles && !rule.push.roles.includes(ctx.role)) {
      return { ...result, status: 'rejected', message: 'এই টেবিলে পুশের অনুমতি নেই' }
    }

    // বিজনেস হুক (orders ইত্যাদি) — পুরো মিউটেশন হুকই হ্যান্ডল করে
    if (rule.pushHook) return await rule.pushHook(mutation, ctx)

    const deviceTime = clampTimestamp(new Date(mutation.updatedAt), {
      now: ctx.now,
      futureSkewMs: ctx.futureSkewMs,
    })
    const delegate = delegateFor(rule)
    const existing = await delegate.findUnique({ where: { id: mutation.rowId } })

    // ─── insert ─────────────────────────────────────────────────────────────
    if (mutation.op === 'insert') {
      if (!existing) {
        const data = sanitizeRow(rule, mutation.row, 'insert', { now: ctx.now, futureSkewMs: ctx.futureSkewMs })
        // সার্ভার-নিয়ন্ত্রিত ফিল্ড
        data.id = mutation.rowId
        for (const f of rule.ownerFields ?? []) data[f] = ctx.userId
        if (rule.cursorField === 'updatedAt') data.updatedAt = deviceTime
        if ('createdAt' in data) data.createdAt = clampTimestamp(data.createdAt as Date, { now: ctx.now, futureSkewMs: ctx.futureSkewMs })

        try {
          const created = await delegate.create({ data })
          return { ...result, status: 'applied', serverRow: created }
        } catch (e) {
          const code = (e as { code?: string }).code
          if (code === 'P2002') {
            // idempotencyKey দিয়ে শেষ চেষ্টা (Phase 3: orders/wallet) — সরাসরি ফিল্ড লুকআপ
            const keyField = rule.idempotencyKeyField
            if (keyField && data[keyField] !== undefined) {
              const dup = await (delegate as unknown as {
                findUnique: (args: { where: Record<string, unknown> }) => Promise<Record<string, unknown> | null>
              }).findUnique({ where: { [keyField]: data[keyField] } })
              if (dup) return { ...result, status: 'duplicate', serverRow: dup }
            }
            // owner-scoped ইউনিক (যেমন price_watch userId+productId) — দ্বিতীয় চেষ্টা
            if (rule.ownerFields?.length && rule.pushFields?.productId) {
              const dup = await (delegate as unknown as {
                findFirst: (args: { where: Record<string, unknown> }) => Promise<Record<string, unknown> | null>
              }).findFirst({ where: { [rule.ownerFields[0]]: ctx.userId, productId: data.productId } })
              if (dup) return { ...result, status: 'duplicate', serverRow: dup }
            }
            return { ...result, status: 'rejected', message: 'ডুপ্লিকেট ইউনিক ভ্যালু — রো আগেই আছে' }
          }
          throw e
        }
      }
      // insert কিন্তু রো আগেই আছে → আগে মালিকানা যাচাই — নইলে অন্য ইউজারের রো-তে
      // LWW-ওভাররাইট হয়ে যেত (IDOR — ডিভাইস-ঘড়ি এগিয়ে থাকলে জিতে যেত); তারপর LWW
      if (!owns(existing, rule.ownerFields, ctx.userId)) {
        return { ...result, status: 'rejected', message: 'এই রো-এর মালিক আপনি নন' }
      }
      return await applyLwwUpdate(rule, delegate, existing, mutation, deviceTime, ctx, result)
    }

    // ─── update ─────────────────────────────────────────────────────────────
    if (mutation.op === 'update') {
      if (!existing) {
        return { ...result, status: 'rejected', message: 'রো নেই — আগে insert করুন' }
      }
      if (!owns(existing, rule.ownerFields, ctx.userId)) {
        return { ...result, status: 'rejected', message: 'এই রো-এর মালিক আপনি নন' }
      }
      return await applyLwwUpdate(rule, delegate, existing, mutation, deviceTime, ctx, result)
    }

    // ─── delete ─────────────────────────────────────────────────────────────
    if (!existing) return { ...result, status: 'applied' } // ইডেম্পোটেন্ট
    if (!owns(existing, rule.ownerFields, ctx.userId)) {
      return { ...result, status: 'rejected', message: 'এই রো-এর মালিক আপনি নন' }
    }
    if (cursorOf(rule, existing) > deviceTime.getTime()) {
      return { ...result, status: 'conflict', serverRow: existing, message: 'সার্ভারে নতুন পরিবর্তন আছে — ডিলিট হয়নি' }
    }
    await delegate.delete({ where: { id: mutation.rowId } })
    return { ...result, status: 'applied' }
  } catch (e) {
    if (e instanceof AppError) {
      return { ...result, status: 'rejected', message: e.message }
    }
    console.error('[rizqo] sync apply error:', mutation.table, mutation.rowId, e)
    // ট্রানজিয়েন্ট সার্ভার-ত্রুটি — retryable চিহ্ন; ক্লায়েন্ট attempts না বাড়িয়ে টাইম-চালিত রিট্রাই রাখবে
    return { ...result, status: 'rejected', message: 'সার্ভার ত্রুটি — আবার চেষ্টা হবে', retryable: true }
  }
}

/** সাধারণ LWW আপডেট পথ (insert-কলিশন রিট্রাই এবং update দুটোতেই ব্যবহৃত) */
async function applyLwwUpdate(
  rule: TableRule,
  delegate: Delegate,
  existing: Record<string, unknown>,
  mutation: SyncMutation,
  deviceTime: Date,
  ctx: PushContext,
  result: SyncMutationResult,
): Promise<SyncMutationResult> {
  const existingMs = cursorOf(rule, existing)
  if (deviceTime.getTime() < existingMs) {
    return { ...result, status: 'conflict', serverRow: existing, message: 'সার্ভারে নতুন ভার্সন আছে — আপনারটা বাতিল' }
  }
  if (deviceTime.getTime() === existingMs) {
    return { ...result, status: 'no_op', serverRow: existing }
  }

  // insert-কলিশন রিট্রাই হলে sanitize insert নিয়মে (required ফিল্ডও চায়);
  // update হলে আংশিক ফিল্ডও চলে।
  const data = sanitizeRow(
    rule,
    mutation.row,
    mutation.op === 'insert' ? 'insert' : 'update',
    { now: ctx.now, futureSkewMs: ctx.futureSkewMs },
  )
  if (rule.cursorField === 'updatedAt') data.updatedAt = deviceTime

  try {
    const updated = await delegate.update({ where: { id: mutation.rowId }, data })
    return { ...result, status: 'applied', serverRow: updated }
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code === 'P2002') {
      return { ...result, status: 'rejected', message: 'ডুপ্লিকেট ইউনিক ভ্যালু' }
    }
    if (code === 'P2025') {
      return { ...result, status: 'conflict', serverRow: existing, message: 'রো ইতিমধ্যে মুছে গেছে' }
    }
    throw e
  }
}
