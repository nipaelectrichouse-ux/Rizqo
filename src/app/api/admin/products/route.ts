/**
 * রিজকো — /api/admin/products (স্টাফ rank≥50)
 * GET  — লিস্ট (স্টক সহ)
 * POST — নতুন প্রোডাক্ট + ভ্যারিয়েন্ট (+ PriceHistory initial)
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, readJson, str, oneOf } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { newId } from '@/lib/id'
import { revalidateCatalog } from '@/lib/revalidate-catalog'

export const GET = withUser(async ({ req }) => {
  try {
    const url = new URL(req.url)
    const q = url.searchParams.get('q') ?? ''
    const categoryId = url.searchParams.get('categoryId') ?? undefined
    const products = await prisma.product.findMany({
      where: {
        ...(q ? { OR: [{ title: { contains: q } }, { slug: { contains: q.replace(/\s+/g, '-') } }] } : {}),
        ...(categoryId ? { categoryId } : {}),
      },
      include: { variants: true, category: { select: { name: true, nameBn: true } } },
      orderBy: { updatedAt: 'desc' },
      take: 200,
    })
    return ok({ products })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

interface VariantInput {
  sku?: string
  unitName?: string
  unitCapacity?: number
  price?: number
  stockQty?: number
  attributesJson?: unknown
}

export const POST = withUser(async ({ req, user }) => {
  try {
    const body = await readJson<{
      title?: string
      titleBn?: string
      categoryId?: string
      stockMode?: string
      brand?: string
      basePrice?: number
      floorPrice?: number
      ceilingPrice?: number
      retailPrice?: number
      currentPrice?: number
      description?: string
      imagesJson?: unknown
      trustBadges?: unknown
      variants?: VariantInput[]
    }>(req)

    const title = str(body.title, { field: 'প্রোডাক্টের নাম', min: 2, max: 120, required: true })!
    const categoryId = str(body.categoryId, { field: 'ক্যাটাগরি', max: 40, required: true })!
    const category = await prisma.category.findUnique({ where: { id: categoryId } })
    if (!category) throw new AppError(400, 'VALIDATION', 'ক্যাটাগরি পাওয়া যায়নি')

    const stockMode = oneOf(body.stockMode, ['TRACKED', 'UNLIMITED', 'DEMAND_ONLY'] as const, 'স্টক মোড') ?? 'TRACKED'
    const retailPrice = Number(body.retailPrice ?? 0)
    const currentPrice = Number(body.currentPrice ?? body.basePrice ?? retailPrice)
    if (!(retailPrice >= 0) || !(currentPrice >= 0)) throw new AppError(400, 'VALIDATION', 'দাম অবৈধ')

    const slugBase = title
      .toLowerCase()
      .replace(/[^\u0980-\u09FFa-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'product'
    let slug = slugBase
    for (let i = 0; i < 5; i++) {
      const clash = await prisma.product.findUnique({ where: { slug }, select: { id: true } })
      if (!clash) break
      slug = `${slugBase}-${Math.random().toString(36).slice(2, 6)}`
    }

    const now = new Date()
    const product = await prisma.product.create({
      data: {
        id: newId(),
        title,
        titleBn: str(body.titleBn, { field: 'বাংলা নাম', max: 120 }) ?? null,
        slug,
        categoryId,
        stockMode: stockMode as never,
        brand: str(body.brand, { field: 'ব্র্যান্ড', max: 60 }) ?? null,
        basePrice: Number(body.basePrice ?? currentPrice),
        floorPrice: body.floorPrice != null ? Number(body.floorPrice) : null,
        ceilingPrice: body.ceilingPrice != null ? Number(body.ceilingPrice) : null,
        retailPrice,
        currentPrice,
        description: str(body.description, { field: 'বর্ণনা', max: 5000 }) ?? null,
        imagesJson: (Array.isArray(body.imagesJson)
          ? (body.imagesJson as unknown[]).filter((u): u is string => typeof u === 'string' && /^https?:\/\//i.test(u)).slice(0, 10)
          : []) as never,
        trustBadges: (Array.isArray(body.trustBadges) ? body.trustBadges : []) as never,
        createdAt: now,
        updatedAt: now,
      },
    })

    await prisma.priceHistory.create({
      data: { id: newId(), productId: product.id, previousPrice: null, price: currentPrice, reason: 'PRODUCT_CREATED', changedAt: now },
    })

    const variants = Array.isArray(body.variants) ? body.variants : []
    for (const v of variants) {
      const sku = str(v.sku, { field: 'SKU', min: 3, max: 40, required: true })!
      const unitName = str(v.unitName, { field: 'ইউনিট', min: 1, max: 40, required: true })!
      await prisma.productVariant.create({
        data: {
          id: newId(),
          productId: product.id,
          sku,
          unitName,
          unitCapacity: v.unitCapacity != null ? Number(v.unitCapacity) : null,
          attributesJson: (v.attributesJson ?? null) as never,
          price: Number(v.price ?? currentPrice),
          stockQty: Math.trunc(Number(v.stockQty ?? 0)),
          createdAt: now,
          updatedAt: now,
        },
      })
    }

    auditAdmin(user.id, 'PRODUCT_CREATE', product.id)
    revalidateCatalog() // নতুন পণ্য স্টোরফ্রন্টে সাথে সাথে দেখা যাক
    return ok({ product }, 201)
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

function auditAdmin(actorId: string, action: string, entityId: string): void {
  prisma.auditLog
    .create({ data: { action, actorId, entityType: 'Product', entityId, createdAt: new Date() } })
    .catch(() => {})
}

