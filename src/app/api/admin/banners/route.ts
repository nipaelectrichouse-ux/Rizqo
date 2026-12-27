/**
 * রিজকো — /api/admin/banners — হোম ব্যানার CRUD (ERP)
 *
 * GET   — ব্যানার লিস্ট (?includeInactive=1)
 * POST  — নতুন ব্যানার: { title, image, deepLink?, position?, sortOrder?, startsAt?, endsAt? }
 * PATCH — এডিট { id, ...fields, isActive? }
 * DELETE — সফট-ডিলিট (?id=) — isActive=false
 *
 * র‍্যাঙ্ক ≥ 50
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, isoDate, readJson, str } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { audit } from '@/lib/audit'
import { revalidateCatalog } from '@/lib/revalidate-catalog'

const POSITIONS = ['HOME_TOP', 'HOME_MID', 'CATEGORY'] as const

export const GET = withUser(async (ctx) => {
  try {
    const req = ctx.req
    const includeInactive = new URL(req.url).searchParams.get('includeInactive') === '1'
    const banners = await prisma.banner.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: [{ position: 'asc' }, { sortOrder: 'asc' }],
      take: 100,
    })
    return ok({ banners })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

export const POST = withUser(async (ctx) => {
  try {
    const body = await readJson<Record<string, unknown>>(ctx.req)
    const title = str(body.title, { field: 'টাইটেল', min: 2, max: 120, required: true })!
    const image = str(body.image, { field: 'ব্যানার ইমেজ URL', min: 8, max: 500, required: true })!
    const position = str(body.position, { field: 'position', max: 20 }) ?? 'HOME_TOP'
    if (!(POSITIONS as readonly string[]).includes(position)) throw new AppError(400, 'VALIDATION', 'position হতে হবে: HOME_TOP | HOME_MID | CATEGORY')
    const startsAt = isoDate(body.startsAt, 'startsAt')
    const endsAt = isoDate(body.endsAt, 'endsAt')
    if (startsAt && endsAt && Date.parse(startsAt) > Date.parse(endsAt)) {
      throw new AppError(400, 'VALIDATION', 'startsAt থেকে endsAt আগে হতে হবে')
    }
    const banner = await prisma.banner.create({
      data: {
        title,
        image,
        deepLink: str(body.deepLink, { field: 'deepLink', max: 300 }) ?? null,
        position,
        sortOrder: typeof body.sortOrder === 'number' ? Math.trunc(body.sortOrder) : 0,
        ...(startsAt ? { startsAt: new Date(startsAt) } : {}),
        ...(endsAt ? { endsAt: new Date(endsAt) } : {}),
        isActive: body.isActive !== false,
      },
    })
    audit({ action: 'BANNER_CREATE', actorId: ctx.user.id, entityType: 'banner', entityId: banner.id, meta: { title, position } })
    revalidateCatalog() // হোম-ব্যানার ক্যাশ ফ্রেশ
    return ok({ banner }, 201)
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

export const PATCH = withUser(async (ctx) => {
  try {
    const body = await readJson<Record<string, unknown>>(ctx.req)
    const id = str(body.id, { field: 'id', min: 1, required: true })!
    if (!(await prisma.banner.findUnique({ where: { id } }))) throw new AppError(404, 'NOT_FOUND', 'ব্যানার পাওয়া যায়নি')
    const data: Record<string, unknown> = { updatedAt: new Date() }
    const title = str(body.title, { field: 'টাইটেল', min: 2, max: 120 })
    if (title !== undefined) data.title = title
    if (body.image !== undefined) data.image = str(body.image, { field: 'ইমেজ URL', min: 8, max: 500, required: true })
    if (body.deepLink !== undefined) data.deepLink = str(body.deepLink, { field: 'deepLink', max: 300 }) ?? null
    const position = str(body.position, { field: 'position', max: 20 })
    if (position !== undefined) {
      if (!(POSITIONS as readonly string[]).includes(position)) throw new AppError(400, 'VALIDATION', 'position ভুল')
      data.position = position
    }
    if (typeof body.sortOrder === 'number') data.sortOrder = Math.trunc(body.sortOrder)
    if (typeof body.isActive === 'boolean') data.isActive = body.isActive
    if (body.startsAt !== undefined) data.startsAt = isoDate(body.startsAt, 'startsAt') ? new Date(body.startsAt as string) : null
    if (body.endsAt !== undefined) data.endsAt = isoDate(body.endsAt, 'endsAt') ? new Date(body.endsAt as string) : null
    const banner = await prisma.banner.update({ where: { id }, data: data as never })
    audit({ action: 'BANNER_UPDATE', actorId: ctx.user.id, entityType: 'banner', entityId: id, meta: { fields: Object.keys(data) } })
    revalidateCatalog()
    return ok({ banner })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

export const DELETE = withUser(async (ctx) => {
  try {
    const id = new URL(ctx.req.url).searchParams.get('id') ?? ''
    if (!id) throw new AppError(400, 'VALIDATION', 'id দিতে হবে')
    const banner = await prisma.banner.update({ where: { id }, data: { isActive: false, updatedAt: new Date() } })
    audit({ action: 'BANNER_DISABLE', actorId: ctx.user.id, entityType: 'banner', entityId: id, meta: { title: banner.title } })
    revalidateCatalog()
    return ok({ banner })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })
