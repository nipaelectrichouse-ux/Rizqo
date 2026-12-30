/**
 * রিজকো — API হেল্পার (সব route-এর কমন শেপ)
 *
 * সফল রেসপন্স: { ok: true, ...data }
 * ব্যর্থ রেসপন্স: { ok: false, error: { code, message, details? } }
 * মেসেজ সবসময় বাংলা — ক্লায়েন্ট সরাসরি দেখাতে পারে।
 */
import { NextResponse } from 'next/server'

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message)
    this.name = 'AppError'
  }
}

export function ok(data: Record<string, unknown>, status = 200): NextResponse {
  return NextResponse.json({ ok: true, ...data }, { status })
}

export function fail(error: unknown): NextResponse {
  if (error instanceof AppError) {
    return NextResponse.json(
      { ok: false, error: { code: error.code, message: error.message, details: error.details } },
      { status: error.status },
    )
  }
  // Prisma unique violation — বাংলা মেসেজে রূপান্তর
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const e = error as { code?: string; message?: string; meta?: { target?: unknown } }
    if (e.code === 'P2002') {
      // কোন-কলামের ডুপ্লিকেট বোঝা যায় না হলে ডিবাগ অসম্ভব ('ডিল তৈরি হচ্ছে না' জাতীয়
      // অভিযোগের মূল পর্যবেক্ষণ-গর্ত) — target সার্ভার-লগে + ক্লায়েন্ট-details-এ পাঠাই
      const target = Array.isArray(e.meta?.target) ? e.meta.target.join(', ') : String(e.meta?.target ?? '')
      console.error('[rizqo] P2002 duplicate on:', target || '(target unknown)', e.message)
      return NextResponse.json(
        { ok: false, error: { code: 'DUPLICATE', message: 'এই তথ্য আগেই নিবন্ধিত — ডুপ্লিকেট হবে না', details: target ? { target } : undefined } },
        { status: 409 },
      )
    }
    if (e.code === 'P2025') {
      return NextResponse.json(
        { ok: false, error: { code: 'NOT_FOUND', message: 'রেকর্ড পাওয়া যায়নি' } },
        { status: 404 },
      )
    }
  }
  console.error('[rizqo] unhandled API error:', error)
  return NextResponse.json(
    { ok: false, error: { code: 'INTERNAL', message: 'সার্ভার সমস্যা — কিছুক্ষণ পরে আবার চেষ্টা করুন' } },
    { status: 500 },
  )
}

export function getIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0]!.trim()
  return req.headers.get('x-real-ip') ?? 'local'
}

export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    const body = (await req.json()) as T
    if (body === null || typeof body !== 'object') throw new Error('not object')
    return body
  } catch {
    throw new AppError(400, 'BAD_JSON', 'রিকুয়েস্ট বডি ভ্যালিড JSON নয়')
  }
}

// ─── ছোট ভ্যালিডেটর (zod ছাড়া — ডিপেন্ডেন্সি কম রাখতে) ────────────────────
export function str(v: unknown, opts: { field: string; min?: number; max?: number; required?: boolean } = { field: '' }): string | undefined {
  const { field, min = 0, max = 500, required = false } = opts
  if (v === undefined || v === null || v === '') {
    if (required) throw new AppError(400, 'VALIDATION', `${field} দিতে হবে`)
    return undefined
  }
  if (typeof v !== 'string') throw new AppError(400, 'VALIDATION', `${field} স্ট্রিং হতে হবে`)
  if (v.length < min) throw new AppError(400, 'VALIDATION', `${field} অন্তত ${min} অক্ষর হতে হবে`)
  if (v.length > max) throw new AppError(400, 'VALIDATION', `${field} সর্বোচ্চ ${max} অক্ষর`)
  return v
}

export function oneOf<T extends string>(v: unknown, allowed: readonly T[], field: string, required = false): T | undefined {
  if (v === undefined || v === null || v === '') {
    if (required) throw new AppError(400, 'VALIDATION', `${field} দিতে হবে`)
    return undefined
  }
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) {
    throw new AppError(400, 'VALIDATION', `${field} ভুল মান (অনুমোদিত: ${allowed.join(', ')})`)
  }
  return v as T
}

/** ISO date স্ট্রিং যাচাই — প্রয়োজনে Date-এ রূপান্তর */
export function isoDate(v: unknown, field: string, required = false): string | undefined {
  if (v === undefined || v === null || v === '') {
    if (required) throw new AppError(400, 'VALIDATION', `${field} দিতে হবে`)
    return undefined
  }
  if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) {
    throw new AppError(400, 'VALIDATION', `${field} ভ্যালিড ISO তারিখ নয়`)
  }
  return v
}
