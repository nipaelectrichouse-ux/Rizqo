/**
 * রিজকো — Row Sanitizer (সার্ভার সাইড)
 *
 * স্পেক §২.৪: "ক্লায়েন্ট যা পাঠায় সেটা বিশ্বাস করা যাবে না"। প্রতিটি রো
 * রেজিস্ট্রির হোয়াইটলিস্ট দিয়ে ছাঁকা হয়:
 *   - অজানা ফিল্ড → নিঃশব্দে বাদ
 *   - টাইপ মিল না → কোয়ার্স করা যায় কি না দেখা হয়, না হলে 400
 *   - ভবিষ্যতের টাইমস্ট্যাম্প → clamp (ঘড়ি-স্কিউ LWW দূষণ রোধ)
 *   - দৈর্ঘ্য/সাইজ সীমা → ছাড়িলে 400
 */
import { AppError } from '@/lib/api'
import { isValidId } from '@/lib/id'
import type { FieldSpec, TableRule } from './registry'
import type { SyncOp } from './types'

export interface SanitizeCtx {
  /** সার্ভার-সাইড এখন */
  now: Date
  /** ভবিষ্যতের টাইমস্ট্যাম্প এত ms পর্যন্ত সহ্য (LWW_FUTURE_SKEW_SECONDS) */
  futureSkewMs: number
}

const JSON_MAX_BYTES = 8192

/** ডিভাইস-টাইম clamp: স্কিউ করা ঘড়ি LWW-কে বিষ দিতে পারবে না */
export function clampTimestamp(d: Date, ctx: SanitizeCtx): Date {
  if (d.getTime() > ctx.now.getTime() + ctx.futureSkewMs) return new Date(ctx.now)
  if (Number.isNaN(d.getTime())) return new Date(ctx.now)
  return d
}

function coerce(field: string, spec: FieldSpec, v: unknown, op: SyncOp): unknown {
  if (v === undefined || v === null) {
    if (spec.requiredOnInsert && op === 'insert') {
      throw new AppError(400, 'VALIDATION', `ফিল্ড "${field}" (insert) দিতে হবে`)
    }
    return undefined // বাদ
  }
  switch (spec.type) {
    case 'string':
    case 'text': {
      if (typeof v === 'number' || typeof v === 'boolean') v = String(v)
      if (typeof v !== 'string') throw new AppError(400, 'VALIDATION', `ফিল্ড "${field}" স্ট্রিং হতে হবে`)
      const max = spec.maxLen ?? (spec.type === 'text' ? 10_000 : 255)
      if (v.length > max) throw new AppError(400, 'VALIDATION', `ফিল্ড "${field}" খুব বড় (সর্বোচ্চ ${max})`)
      return v
    }
    case 'int': {
      const n = typeof v === 'string' ? Number(v) : v
      if (typeof n !== 'number' || !Number.isFinite(n) || !Number.isInteger(n)) {
        throw new AppError(400, 'VALIDATION', `ফিল্ড "${field}" পূর্ণসংখ্যা হতে হবে`)
      }
      return n
    }
    case 'float': {
      const n = typeof v === 'string' ? Number(v) : v
      if (typeof n !== 'number' || !Number.isFinite(n)) {
        throw new AppError(400, 'VALIDATION', `ফিল্ড "${field}" সংখ্যা হতে হবে`)
      }
      return n
    }
    case 'decimal': {
      // Prisma Decimal স্ট্রিং ইনপুট নেয় — নম্বর ফরম্যাট যাচাই করে স্ট্রিং
      const s = typeof v === 'number' ? String(v) : (v as string)
      if (typeof s !== 'string' || !/^-?\d+(\.\d+)?$/.test(s.trim())) {
        throw new AppError(400, 'VALIDATION', `ফিল্ড "${field}" ভ্যালিড টাকার মান নয়`)
      }
      return s.trim()
    }
    case 'bool': {
      if (typeof v === 'boolean') return v
      if (v === 1 || v === 'true') return true
      if (v === 0 || v === 'false') return false
      throw new AppError(400, 'VALIDATION', `ফিল্ড "${field}" বুলিয়ান হতে হবে`)
    }
    case 'date': {
      const s = typeof v === 'string' ? v : String(v)
      const t = Date.parse(s)
      if (Number.isNaN(t)) throw new AppError(400, 'VALIDATION', `ফিল্ড "${field}" ভ্যালিড তারিখ নয়`)
      return new Date(t)
    }
    case 'json': {
      if (typeof v === 'string') {
        try {
          v = JSON.parse(v)
        } catch {
          throw new AppError(400, 'VALIDATION', `ফিল্ড "${field}" ভ্যালিড JSON নয়`)
        }
      }
      if (typeof v !== 'object' || v === null) {
        throw new AppError(400, 'VALIDATION', `ফিল্ড "${field}" অবজেক্ট হতে হবে`)
      }
      if (JSON.stringify(v).length > JSON_MAX_BYTES) {
        throw new AppError(400, 'VALIDATION', `ফিল্ড "${field}" খুব বড় (8KB সীমা)`)
      }
      return v
    }
    case 'enum': {
      const s = String(v)
      if (!spec.values?.includes(s)) {
        throw new AppError(400, 'VALIDATION', `ফিল্ড "${field}" অনুমোদিত মান নয় (${spec.values?.join(', ')})`)
      }
      return s
    }
  }
}

/**
 * রেজিস্ট্রি নিয়ম অনুযায়ী raw রো ছাঁকন। শুধু হোয়াইটলিস্টেড ফিল্ড ফেরত —
 * id/ownerFields/updatedAt বাইরে থেকে apply() জোর করে সেট করবে।
 */
export function sanitizeRow(
  rule: TableRule,
  raw: unknown,
  op: SyncOp,
  ctx: SanitizeCtx,
): Record<string, unknown> {
  if (raw === undefined || raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new AppError(400, 'VALIDATION', 'রো অবজেক্ট অবৈধ')
  }
  const rawRow = raw as Record<string, unknown>
  const out: Record<string, unknown> = {}
  if (!rule.pushFields) return out

  for (const [field, spec] of Object.entries(rule.pushFields)) {
    const coerced = coerce(field, spec, rawRow[field], op)
    if (coerced !== undefined) out[field] = coerced
    else if (spec.requiredOnInsert && op === 'insert') {
      // coerce-এ ধরা হয়েছে — এখানে আসার কথা নয়
      throw new AppError(400, 'VALIDATION', `ফিল্ড "${field}" দিতে হবে`)
    }
  }
  void ctx
  return out
}

/** মিউটেশন লেভেল যাচাই — id, op, updatedAt */
export function validateMutationShape(m: unknown): void {
  const o = m as Record<string, unknown> | null
  if (!o || typeof o !== 'object') throw new AppError(400, 'VALIDATION', 'মিউটেশন অবৈধ')
  if (typeof o.id !== 'string' || o.id.length < 6 || o.id.length > 64) {
    throw new AppError(400, 'VALIDATION', 'মিউটেশন id অবৈধ')
  }
  if (!['insert', 'update', 'delete'].includes(String(o.op))) {
    throw new AppError(400, 'VALIDATION', 'মিউটেশন op অবৈধ')
  }
  if (!isValidId(o.rowId)) throw new AppError(400, 'VALIDATION', 'rowId অবৈধ ফরম্যাট')
  const t = typeof o.updatedAt === 'string' ? Date.parse(o.updatedAt) : NaN
  if (Number.isNaN(t)) throw new AppError(400, 'VALIDATION', 'updatedAt ISO তারিখ হতে হবে')
}
