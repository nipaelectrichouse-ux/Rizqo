/**
 * রিজকো — /api/admin/products (স্টাফ rank≥50)
 * GET    — লিস্ট (স্টক সহ)
 * POST   — নতুন প্রোডাক্ট + ভ্যারিয়েন্ট (+ PriceHistory initial)
 * DELETE — সফট-ডিলিট (isActive:false — অর্ডার/রিভিউ/ওয়ালেট হিস্ট্রি অক্ষত থাকে; rank≥60)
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
    // floor/ceiling — update-রুটের সাথে একই নিয়ম (আগে POST যেকোনো মান নিত — নেগেটিভ দামও)
    const basePrice = Number(body.basePrice ?? currentPrice)
    if (!(basePrice >= 0)) throw new AppError(400, 'VALIDATION', 'বেস দাম অবৈধ')
    const floorPrice = body.floorPrice != null ? Number(body.floorPrice) : null
    const ceilingPrice = body.ceilingPrice != null ? Number(body.ceilingPrice) : null
    if (floorPrice != null && !(floorPrice >= 0)) throw new AppError(400, 'VALIDATION', 'ফ্লোর-দাম অবৈধ')
    if (ceilingPrice != null && !(ceilingPrice >= 0)) throw new AppError(400, 'VALIDATION', 'সিলিং-দাম অবৈধ')
    if (floorPrice != null && currentPrice < floorPrice) throw new AppError(400, 'VALIDATION', `বর্তমান দাম ফ্লোর (${floorPrice})-এর নিচে যাবে না`)
    if (ceilingPrice != null && currentPrice > ceilingPrice) throw new AppError(400, 'VALIDATION', `বর্তমান দাম সিলিং (${ceilingPrice})-এর উপরে যাবে না`)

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
    // ট্রানজেকশনাল ক্রিয়েশন — আগে product → priceHistory → variants আলাদা লেখা হত;
    // ভ্যারিয়েন্ট-লুপের মাঝে ফেল হলে অর্ধেক-ভ্যারিয়েন্টের পণ্য বাকি থাকত
    const product = await prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          id: newId(),
          title,
          titleBn: str(body.titleBn, { field: 'বাংলা নাম', max: 120 }) ?? null,
          slug,
          categoryId,
          stockMode: stockMode as never,
          brand: str(body.brand, { field: 'ব্র্যান্ড', max: 60 }) ?? null,
          basePrice,
          floorPrice,
          ceilingPrice,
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

      await tx.priceHistory.create({
        data: { id: newId(), productId: created.id, previousPrice: null, price: currentPrice, reason: 'PRODUCT_CREATED', changedAt: now },
      })

      const variants = Array.isArray(body.variants) ? body.variants : []
      for (const v of variants) {
        const sku = str(v.sku, { field: 'SKU', min: 3, max: 40, required: true })!
        const unitName = str(v.unitName, { field: 'ইউনিট', min: 1, max: 40, required: true })!
        // B2-ফিক্স — ভ্যারিয়েন্ট দাম/স্টক যাচাই: নেগেটিভ দাম বা NaN স্টক আর 500-ক্র্যাশ/নেগেটিভ-মোট বানাবে না
        const vPrice = Number(v.price ?? currentPrice)
        if (!Number.isFinite(vPrice) || vPrice < 0) throw new AppError(400, 'VALIDATION', `ভ্যারিয়েন্ট "${unitName}"-এর দাম অবৈধ (০ বা তার বেশি হতে হবে)`)
        const vStock = Math.trunc(Number(v.stockQty ?? 0))
        if (!Number.isFinite(Number(v.stockQty ?? 0)) || vStock < 0) throw new AppError(400, 'VALIDATION', `ভ্যারিয়েন্ট "${unitName}"-এর স্টক অবৈধ (শূন্য বা তার বেশি পূর্ণসংখ্যা)`)
        await tx.productVariant.create({
          data: {
            id: newId(),
            productId: created.id,
            sku,
            unitName,
            unitCapacity: v.unitCapacity != null ? Number(v.unitCapacity) : null,
            attributesJson: (v.attributesJson ?? null) as never,
            price: vPrice,
            stockQty: vStock,
            createdAt: now,
            updatedAt: now,
          },
        })
      }
      return created
    }, { timeout: 20_000, maxWait: 10_000 })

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

// DELETE ?id= — সফট-ডিলিট (নন-অ্যাক্টিভ) — অর্ডার/রিভিউ/প্রাইস-হিস্ট্রি ব্যাক-রিলেশন অক্ষত
export const DELETE = withUser(async ({ req, user }) => {
  try {
    const id = new URL(req.url).searchParams.get('id') ?? ''
    if (!id) throw new AppError(400, 'VALIDATION', 'প্রোডাক্ট id দরকার')
    const product = await prisma.product.findUnique({ where: { id } })
    if (!product) throw new AppError(404, 'NOT_FOUND', 'প্রোডাক্ট পাওয়া যায়নি')

    await prisma.product.update({
      where: { id: product.id },
      data: { isActive: false, updatedAt: new Date() },
    })
    // চালু ফ্ল্যাশ ডিল থেকেও বাদ দিই — ডিলিট করা পণ্য ডিল-পেজে ভুল দেখাবে না
    await prisma.flashDealItem.deleteMany({ where: { productId: product.id } }).catch(() => {})

    auditAdmin(user.id, 'PRODUCT_DELETE', product.id)
    revalidateCatalog()
    return ok({ deleted: true, id: product.id })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 60 })

