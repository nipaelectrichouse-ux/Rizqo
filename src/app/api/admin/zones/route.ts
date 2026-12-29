/**
 * রিজকো — /api/admin/zones — ডেলিভারি জোন CRUD (ERP)
 *
 * GET    — লিস্ট (কাস্টমার গোনা সহ), ?includeInactive=1
 * POST   — নতুন জোন (name, district?, upazila?, radiusKm?, deliveryCharge, minOrder?, freeDeliveryThreshold?)
 * PATCH  — এডিট { id, name?, deliveryCharge?, minOrder?, freeDeliveryThreshold?, radiusKm?, isActive? }
 * DELETE — সফট-ডিলিট (?id=) — isActive=false
 *
 * র‍্যাঙ্ক ≥ 50
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, readJson, str } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { audit } from '@/lib/audit'
import { newId } from '@/lib/id'

function num(v: unknown, field: string, min = 0): number | undefined {
  if (v === undefined || v === null || v === '') return undefined
  const n = Number(v)
  if (!Number.isFinite(n) || n < min) throw new AppError(400, 'VALIDATION', `${field} সঠিক সংখ্যা দিন (≥ ${min})`)
  return n
}

/** ম্যাপ-পিকারের জোন-কেন্দ্র কোঅর্ডিনেট (বাংলাদেশ-বাউন্ডেড) */
function coord(latV: unknown, lngV: unknown): { lat: number; lng: number } | undefined {
  if (latV === undefined || latV === null || latV === '' || lngV === undefined || lngV === null || lngV === '') return undefined
  const lat = Number(latV)
  const lng = Number(lngV)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return undefined
  if (lat < 20.5 || lat > 26.7 || lng < 88.0 || lng > 92.7) {
    throw new AppError(400, 'VALIDATION', 'জোনের পিন বাংলাদেশের বাইরে — ম্যাপে আবার বসান')
  }
  return { lat, lng }
}

export const GET = withUser(async (ctx) => {
  try {
    const req = ctx.req
    const includeInactive = new URL(req.url).searchParams.get('includeInactive') === '1'
    const zones = await prisma.zone.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: { createdAt: 'asc' },
      take: 200,
    })
    const counts = await prisma.user.groupBy({
      by: ['zoneId'],
      where: { role: 'customer', isActive: true, zoneId: { not: null } },
      _count: { _all: true },
    })
    const countMap = new Map(counts.map((c) => [c.zoneId as string, c._count._all]))
    return ok({ zones: zones.map((z) => ({ ...z, customerCount: countMap.get(z.id) ?? 0 })) })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

export const POST = withUser(async (ctx) => {
  try {
    const body = await readJson<Record<string, unknown>>(ctx.req)
    const name = str(body.name, { field: 'জোনের নাম', min: 2, max: 80, required: true })!
    const district = str(body.district, { field: 'জেলা', max: 60 })
    const upazila = str(body.upazila, { field: 'উপজেলা', max: 60 })
    const deliveryCharge = num(body.deliveryCharge, 'ডেলিভারি চার্জ') ?? 0
    const minOrder = num(body.minOrder, 'মিনিমাম অর্ডার') ?? 0
    const freeDeliveryThreshold = num(body.freeDeliveryThreshold, 'ফ্রি ডেলিভারি সীমা') ?? 0
    // জোন-ব্যাসার্ধ (কিমি) — ঠিকানা-অটো-ম্যাচিংয়ের এলাকা; ০ দিলে অটো-ম্যাচ বন্ধ
    const radiusKm = Math.max(0, Math.min(300, num(body.radiusKm, 'জোন ব্যাসার্ধ') ?? 5))
    const zone = await prisma.zone.create({
      data: {
        id: newId(),
        name,
        ...(district ? { district } : {}),
        ...(upazila ? { upazila } : {}),
        ...(coord(body.lat, body.lng) ?? {}),
        radiusKm,
        deliveryCharge,
        minOrder,
        freeDeliveryThreshold,
        isActive: body.isActive !== false,
      },
    })
    audit({ action: 'ZONE_CREATE', actorId: ctx.user.id, entityType: 'zone', entityId: zone.id, meta: { name, deliveryCharge } })
    return ok({ zone }, 201)
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

export const PATCH = withUser(async (ctx) => {
  try {
    const body = await readJson<Record<string, unknown>>(ctx.req)
    const id = str(body.id, { field: 'id', min: 1, required: true })!
    if (!(await prisma.zone.findUnique({ where: { id } }))) throw new AppError(404, 'NOT_FOUND', 'জোন পাওয়া যায়নি')
    const data: Record<string, unknown> = { updatedAt: new Date() }
    const name = str(body.name, { field: 'জোনের নাম', min: 2, max: 80 })
    if (name !== undefined) data.name = name
    const dc = num(body.deliveryCharge, 'ডেলিভারি চার্জ')
    if (dc !== undefined) data.deliveryCharge = dc
    const mo = num(body.minOrder, 'মিনিমাম অর্ডার')
    if (mo !== undefined) data.minOrder = mo
    const ft = num(body.freeDeliveryThreshold, 'ফ্রি ডেলিভারি সীমা')
    if (ft !== undefined) data.freeDeliveryThreshold = ft
    const rk = num(body.radiusKm, 'জোন ব্যাসার্ধ')
    if (rk !== undefined) data.radiusKm = Math.max(0, Math.min(300, rk))
    const coords = coord(body.lat, body.lng)
    if (coords) Object.assign(data, coords)
    if (typeof body.isActive === 'boolean') data.isActive = body.isActive
    const zone = await prisma.zone.update({ where: { id }, data: data as never })
    audit({ action: 'ZONE_UPDATE', actorId: ctx.user.id, entityType: 'zone', entityId: id, meta: { fields: Object.keys(data) } })
    return ok({ zone })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

export const DELETE = withUser(async (ctx) => {
  try {
    const id = new URL(ctx.req.url).searchParams.get('id') ?? ''
    if (!id) throw new AppError(400, 'VALIDATION', 'id দিতে হবে')
    const zone = await prisma.zone.update({ where: { id }, data: { isActive: false, updatedAt: new Date() } })
    audit({ action: 'ZONE_DISABLE', actorId: ctx.user.id, entityType: 'zone', entityId: id, meta: { name: zone.name } })
    return ok({ zone })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })
