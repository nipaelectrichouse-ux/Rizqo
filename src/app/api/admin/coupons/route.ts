/**
 * রিজকো — /api/admin/coupons — কুপন/প্রোমো CRUD (ERP)
 *
 * GET   — কুপন লিস্ট (?includeInactive=1, ?take≤200)
 * POST  — নতুন কুপন: { code, type: PERCENT|FLAT|FREE_DELIVERY, value?, minOrder?, maxDiscount?,
 *                     description?, startsAt?, endsAt?, usageLimit?, perUserLimit? }
 * PATCH — এডিট { id, ...fields, isActive? }
 * DELETE — সফট-ডিলিট (?id=) — isActive=false (অর্ডারে রেফারেন্স থাকতে পারে)
 *
 * র‍্যাঙ্ক ≥ 60 (manager+) — ছাড়/মার্কেটিং সিদ্ধান্ত
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, isoDate, readJson, str } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { audit } from '@/lib/audit'

const TYPES = ['PERCENT', 'FLAT', 'FREE_DELIVERY'] as const

function num(v: unknown, field: string, min = 0): number | undefined {
  if (v === undefined || v === null || v === '') return undefined
  const n = Number(v)
  if (!Number.isFinite(n) || n < min) throw new AppError(400, 'VALIDATION', `${field} সঠিক সংখ্যা দিন (≥ ${min})`)
  return n
}

export const GET = withUser(async (ctx) => {
  try {
    const req = ctx.req
    const includeInactive = new URL(req.url).searchParams.get('includeInactive') === '1'
    const coupons = await prisma.coupon.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    })
    return ok({ coupons })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

export const POST = withUser(async (ctx) => {
  try {
    const body = await readJson<Record<string, unknown>>(ctx.req)
    const code = str(body.code, { field: 'কুপন কোড', min: 3, max: 30, required: true })!
      .toUpperCase()
      .replace(/\s+/g, '')
    const type = str(body.type, { field: 'type', required: true })!
    if (!(TYPES as readonly string[]).includes(type)) {
      throw new AppError(400, 'VALIDATION', 'type হতে হবে: PERCENT | FLAT | FREE_DELIVERY')
    }
    const value = num(body.value, 'value') ?? 0
    if (type === 'PERCENT' && (value <= 0 || value > 90)) {
      throw new AppError(400, 'VALIDATION', 'PERCENT কুপনে value ০–৯০% এর মধ্যে দিন')
    }
    if (type === 'FLAT' && value <= 0) {
      throw new AppError(400, 'VALIDATION', 'FLAT কুপনে value (৳ ছাড়) দিতে হবে')
    }
    const minOrder = num(body.minOrder, 'minOrder') ?? 0
    const maxDiscount = num(body.maxDiscount, 'maxDiscount')
    const perUserLimit = num(body.perUserLimit, 'perUserLimit', 1) ?? 1
    const usageLimit = num(body.usageLimit, 'usageLimit', 1)
    const startsAt = isoDate(body.startsAt, 'startsAt')
    const endsAt = isoDate(body.endsAt, 'endsAt')
    if (startsAt && endsAt && Date.parse(startsAt) > Date.parse(endsAt)) {
      throw new AppError(400, 'VALIDATION', 'startsAt থেকে endsAt আগে হতে হবে')
    }
    const exists = await prisma.coupon.findUnique({ where: { code } })
    if (exists) throw new AppError(409, 'DUPLICATE', `'${code}' কোড আগেই আছে — অন্য কোড দিন`)
    const coupon = await prisma.coupon.create({
      data: {
        code,
        type: type as never,
        value,
        minOrder,
        ...(maxDiscount != null ? { maxDiscount } : {}),
        description: str(body.description, { field: 'description', max: 200 }) ?? null,
        ...(startsAt ? { startsAt: new Date(startsAt) } : {}),
        ...(endsAt ? { endsAt: new Date(endsAt) } : {}),
        ...(usageLimit != null ? { usageLimit: Math.trunc(usageLimit) } : {}),
        perUserLimit: Math.trunc(perUserLimit),
        isActive: body.isActive !== false,
      },
    })
    audit({ action: 'COUPON_CREATE', actorId: ctx.user.id, entityType: 'coupon', entityId: coupon.id, meta: { code, type, value } })
    return ok({ coupon }, 201)
  } catch (e) {
    return fail(e)
  }
}, { minRank: 60 })

export const PATCH = withUser(async (ctx) => {
  try {
    const body = await readJson<Record<string, unknown>>(ctx.req)
    const id = str(body.id, { field: 'id', min: 1, required: true })!
    const existing = await prisma.coupon.findUnique({ where: { id } })
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'কুপন পাওয়া যায়নি')
    const data: Record<string, unknown> = { updatedAt: new Date() }
    const type = str(body.type, { field: 'type', max: 20 })
    if (type !== undefined) {
      if (!(TYPES as readonly string[]).includes(type)) throw new AppError(400, 'VALIDATION', 'type ভুল')
      data.type = type
    }
    const value = num(body.value, 'value')
    if (value !== undefined) data.value = value
    const minOrder = num(body.minOrder, 'minOrder')
    if (minOrder !== undefined) data.minOrder = minOrder
    if (body.maxDiscount !== undefined) data.maxDiscount = num(body.maxDiscount, 'maxDiscount') ?? null
    const perUserLimit = num(body.perUserLimit, 'perUserLimit', 1)
    if (perUserLimit !== undefined) data.perUserLimit = Math.trunc(perUserLimit)
    const usageLimit = num(body.usageLimit, 'usageLimit', 1)
    if (usageLimit !== undefined) data.usageLimit = Math.trunc(usageLimit)
    if (typeof body.isActive === 'boolean') data.isActive = body.isActive
    if (body.startsAt !== undefined) data.startsAt = isoDate(body.startsAt, 'startsAt') ? new Date(body.startsAt as string) : null
    if (body.endsAt !== undefined) data.endsAt = isoDate(body.endsAt, 'endsAt') ? new Date(body.endsAt as string) : null
    if (body.description !== undefined) data.description = str(body.description, { field: 'description', max: 200 }) ?? null
    const coupon = await prisma.coupon.update({ where: { id }, data: data as never })
    audit({ action: 'COUPON_UPDATE', actorId: ctx.user.id, entityType: 'coupon', entityId: id, meta: { fields: Object.keys(data) } })
    return ok({ coupon })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 60 })

export const DELETE = withUser(async (ctx) => {
  try {
    const id = new URL(ctx.req.url).searchParams.get('id') ?? ''
    if (!id) throw new AppError(400, 'VALIDATION', 'id দিতে হবে')
    const coupon = await prisma.coupon.update({ where: { id }, data: { isActive: false, updatedAt: new Date() } })
    audit({ action: 'COUPON_DISABLE', actorId: ctx.user.id, entityType: 'coupon', entityId: id, meta: { code: coupon.code } })
    return ok({ coupon })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 60 })
