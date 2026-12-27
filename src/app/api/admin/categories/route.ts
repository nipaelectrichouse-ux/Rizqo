/**
 * রিজকো — /api/admin/categories — ক্যাটাগরি CRUD (ERP)
 *
 * GET    — লিস্ট (প্রোডাক্ট গোনা সহ), ?includeInactive=1 হলে বন্ধগুলোও
 * POST   — নতুন ক্যাটাগরি (name, slug?, parentId?, deliveryGroup?, sortOrder?, iconUrl?, attributeSchemaJson?)
 * PATCH  — এডিট { id, ...fields }
 * DELETE — সফট-ডিলিট (?id=) — isActive=false (অর্ডার/প্রোডাক্ট রেফারেন্স থাকে, হার্ড-ডিলিট নয়)
 *
 * র‍্যাঙ্ক ≥ 50 (staff_sales / staff_warehouse / manager / admin / super_admin)
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, oneOf, readJson, str } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { audit } from '@/lib/audit'
import { newId } from '@/lib/id'
import { revalidateCatalog } from '@/lib/revalidate-catalog'

const DELIVERY_GROUPS = ['REGULAR', 'HEAVY', 'FRAGILE', 'FOOD'] as const

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9\u0980-\u09FF]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || `cat-${Date.now().toString(36)}`
  )
}

export const GET = withUser(async (ctx) => {
  try {
    const req = ctx.req
    const url = new URL(req.url)
    const includeInactive = url.searchParams.get('includeInactive') === '1'
    const cats = await prisma.category.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      take: 200,
    })
    const counts = await prisma.product.groupBy({
      by: ['categoryId'],
      where: { isActive: true },
      _count: { _all: true },
    })
    const countMap = new Map(counts.map((c) => [c.categoryId, c._count._all]))
    return ok({ categories: cats.map((c) => ({ ...c, productCount: countMap.get(c.id) ?? 0 })) })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

export const POST = withUser(async (ctx) => {
  try {
    const body = await readJson<Record<string, unknown>>(ctx.req)
    const name = str(body.name, { field: 'ক্যাটাগরি নাম', min: 2, max: 80, required: true })!
    const slugInput = str(body.slug, { field: 'slug', max: 60 })
    const slug = (slugInput ?? slugify(name)).toLowerCase()
    const parentId = str(body.parentId, { field: 'parent', max: 40 })
    const deliveryGroup = oneOf(body.deliveryGroup, DELIVERY_GROUPS, 'ডেলিভারি গ্রুপ') ?? 'REGULAR'
    const sortOrder = typeof body.sortOrder === 'number' ? Math.trunc(body.sortOrder) : 0
    const iconUrl = str(body.iconUrl, { field: 'iconUrl', max: 500 })
    if (parentId && !(await prisma.category.findUnique({ where: { id: parentId } }))) {
      throw new AppError(400, 'VALIDATION', 'প্যারেন্ট ক্যাটাগরি পাওয়া যায়নি')
    }
    const cat = await prisma.category.create({
      data: {
        id: newId(),
        name,
        slug,
        ...(parentId ? { parentId } : {}),
        deliveryGroup: deliveryGroup as never,
        sortOrder,
        ...(iconUrl ? { iconUrl } : {}),
        ...(body.attributeSchemaJson && typeof body.attributeSchemaJson === 'object'
          ? { attributeSchemaJson: body.attributeSchemaJson as object }
          : {}),
        isActive: body.isActive !== false,
      },
    })
    audit({ action: 'CATEGORY_CREATE', actorId: ctx.user.id, entityType: 'category', entityId: cat.id, meta: { name, slug } })
    revalidateCatalog() // মেগা-নেভ/হোম ক্যাটাগরি ক্যাশ ফ্রেশ
    return ok({ category: cat }, 201)
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

export const PATCH = withUser(async (ctx) => {
  try {
    const body = await readJson<Record<string, unknown>>(ctx.req)
    const id = str(body.id, { field: 'id', min: 1, required: true })!
    const existing = await prisma.category.findUnique({ where: { id } })
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'ক্যাটাগরি পাওয়া যায়নি')
    const name = str(body.name, { field: 'ক্যাটাগরি নাম', min: 2, max: 80 })
    const deliveryGroup = oneOf(body.deliveryGroup, DELIVERY_GROUPS, 'ডেলিভারি গ্রুপ')
    const data: Record<string, unknown> = { updatedAt: new Date() }
    if (name !== undefined) data.name = name
    if (deliveryGroup !== undefined) data.deliveryGroup = deliveryGroup
    if (typeof body.sortOrder === 'number') data.sortOrder = Math.trunc(body.sortOrder)
    if (typeof body.isActive === 'boolean') data.isActive = body.isActive
    if (body.iconUrl !== undefined) data.iconUrl = str(body.iconUrl, { field: 'iconUrl', max: 500 })
    if (body.attributeSchemaJson && typeof body.attributeSchemaJson === 'object') data.attributeSchemaJson = body.attributeSchemaJson
    const cat = await prisma.category.update({ where: { id }, data: data as never })
    audit({ action: 'CATEGORY_UPDATE', actorId: ctx.user.id, entityType: 'category', entityId: id, meta: { fields: Object.keys(data) } })
    revalidateCatalog()
    return ok({ category: cat })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

export const DELETE = withUser(async (ctx) => {
  try {
    const id = new URL(ctx.req.url).searchParams.get('id') ?? ''
    if (!id) throw new AppError(400, 'VALIDATION', 'id দিতে হবে')
    const productCount = await prisma.product.count({ where: { categoryId: id, isActive: true } })
    if (productCount > 0) {
      throw new AppError(400, 'VALIDATION', `এই ক্যাটাগরিতে ${productCount}টি সচল প্রোডাক্ট আছে — আগে সরান, নাহলে শুধু বন্ধ (isActive=false) করুন`)
    }
    const cat = await prisma.category.update({ where: { id }, data: { isActive: false, updatedAt: new Date() } })
    audit({ action: 'CATEGORY_DISABLE', actorId: ctx.user.id, entityType: 'category', entityId: id, meta: { name: cat.name } })
    revalidateCatalog()
    return ok({ category: cat })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })
