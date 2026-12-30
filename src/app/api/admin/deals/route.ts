/**
 * রিজকো — /api/admin/deals (স্টাফ rank≥50) — ফ্ল্যাশ ডিল ক্যাম্পেইন CRUD
 *
 * GET    — সব ডিল (আইটেম-পণ্য সহ) — ERP 'ফ্ল্যাশ ডিল' ট্যাব
 * POST   — নতুন ডিল: { title, subtitle?, note?, gift?, message?, discountType,
 *          discountValue, freeDelivery?, tokenOnly?, startsAt?, endsAt?, isActive?, productIds[] }
 * PATCH  — এডিট/চালু-বন্ধ: { id, ...partial, productIds? } (productIds দিলে আইটেম replace)
 * DELETE — ?id= — ডিল + আইটেম মুছে যায় (FlashDealItem Cascade)
 *
 * অফার শুধু নির্বাচিত পণ্যেই — স্টোরফ্রন্ট/অর্ডার-হুক activeDealMap() থেকে প্রয়োগ করে।
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, readJson, str, oneOf } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { newId } from '@/lib/id'
import { revalidateCatalog } from '@/lib/revalidate-catalog'

function auditDeal(actorId: string, action: string, entityId: string): void {
  prisma.auditLog
    .create({ data: { action, actorId, entityType: 'FlashDeal', entityId, createdAt: new Date() } })
    .catch(() => {})
}

function parseDate(v: unknown): Date | null {
  if (v == null || v === '') return null
  const d = new Date(String(v))
  return Number.isNaN(d.getTime()) ? null : d
}

interface DealBody {
  title?: string
  subtitle?: string
  note?: string
  gift?: string
  message?: string
  discountType?: string
  discountValue?: number
  freeDelivery?: boolean
  tokenOnly?: boolean
  startsAt?: unknown
  endsAt?: unknown
  isActive?: boolean
  productIds?: unknown
}

async function resolveItems(dealId: string, productIds: unknown, now: Date): Promise<number> {
  // productIds দেওয়া থাকলে (খালি [] হলেও) আইটেম পুরোপুরি replace হয়
  if (!Array.isArray(productIds)) return 0
  const ids = [...new Set(productIds.filter((x): x is string => typeof x === 'string'))]
  if (ids.length > 100) throw new AppError(400, 'VALIDATION', 'সর্বোচ্চ ১০০ পণ্য নির্বাচন করা যায়')
  if (ids.length) {
    const found = await prisma.product.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    })
    const valid = new Set(found.map((f) => f.id))
    const rows = ids.filter((id) => valid.has(id))
    await prisma.flashDealItem.deleteMany({ where: { dealId } })
    for (const productId of rows) {
      await prisma.flashDealItem.create({ data: { id: newId(), dealId, productId, createdAt: now } })
    }
    return rows.length
  }
  // খালি [] — সব আইটেম সরিয়ে দেয় (ডিল থাকলেও পণ্য নেই → স্টোরফ্রন্টে দেখাবে না)
  await prisma.flashDealItem.deleteMany({ where: { dealId } })
  return 0
}

export const GET = withUser(async () => {
  try {
    const deals = await prisma.flashDeal.findMany({
      include: {
        items: { include: { product: { select: { id: true, title: true, currentPrice: true, retailPrice: true, imagesJson: true, isActive: true } } } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    })
    return ok({ deals })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

export const POST = withUser(async ({ req, user }) => {
  try {
    const body = await readJson<DealBody>(req)
    const title = str(body.title, { field: 'ডিলের নাম', min: 2, max: 80, required: true })!
    const discountType = oneOf(body.discountType, ['PERCENT', 'FLAT'] as const, 'ছাড়ের ধরন') ?? 'PERCENT'
    const discountValue = Number(body.discountValue ?? 0)
    if (!(discountValue > 0)) throw new AppError(400, 'VALIDATION', 'ছাড়ের মান দিন')
    if (discountType === 'PERCENT' && discountValue > 100) throw new AppError(400, 'VALIDATION', 'শতকরা ছাড় ১০০%-এর বেশি হতে পারে না')

    const now = new Date()
    const startsAt = parseDate(body.startsAt)
    const endsAt = parseDate(body.endsAt)
    if (startsAt && endsAt && startsAt.getTime() >= endsAt.getTime()) {
      throw new AppError(400, 'VALIDATION', 'শুরুর সময় শেষের সময়ের আগে হতে হবে')
    }

    const deal = await prisma.flashDeal.create({
      data: {
        id: newId(),
        title,
        subtitle: str(body.subtitle, { field: 'সাবটাইটেল', max: 120 }) ?? null,
        note: str(body.note, { field: 'নোট', max: 200 }) ?? null,
        gift: str(body.gift, { field: 'গিফট', max: 120 }) ?? null,
        message: str(body.message, { field: 'মেসেজ', max: 200 }) ?? null,
        discountType: discountType as never,
        discountValue,
        freeDelivery: !!body.freeDelivery,
        tokenOnly: !!body.tokenOnly,
        startsAt,
        endsAt,
        isActive: body.isActive !== undefined ? !!body.isActive : true,
        createdAt: now,
        updatedAt: now,
      },
    })
    const items = await resolveItems(deal.id, body.productIds, now)

    auditDeal(user.id, 'DEAL_CREATE', deal.id)
    revalidateCatalog()
    return ok({ deal: { ...deal, _items: items } }, 201)
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

export const PATCH = withUser(async ({ req, user }) => {
  try {
    const body = await readJson<DealBody & { id?: string }>(req)
    const id = typeof body.id === 'string' ? body.id : ''
    if (!id) throw new AppError(400, 'VALIDATION', 'ডিল id দরকার')
    const deal = await prisma.flashDeal.findUnique({ where: { id } })
    if (!deal) throw new AppError(404, 'NOT_FOUND', 'ডিল পাওয়া যায়নি')

    let discountValue = Number(deal.discountValue)
    let discountType = deal.discountType
    if (body.discountValue !== undefined) {
      discountValue = Number(body.discountValue)
      if (!(discountValue > 0)) throw new AppError(400, 'VALIDATION', 'ছাড়ের মান দিন')
    }
    if (body.discountType !== undefined) {
      discountType = oneOf(body.discountType, ['PERCENT', 'FLAT'] as const, 'ছাড়ের ধরন') ?? deal.discountType
    }
    if (discountType === 'PERCENT' && Number(discountValue) > 100) throw new AppError(400, 'VALIDATION', 'শতকরা ছাড় ১০০%-এর বেশি হতে পারে না')

    const now = new Date()
    const startsAt = body.startsAt !== undefined ? parseDate(body.startsAt) : deal.startsAt
    const endsAt = body.endsAt !== undefined ? parseDate(body.endsAt) : deal.endsAt
    if (startsAt && endsAt && startsAt.getTime() >= endsAt.getTime()) {
      throw new AppError(400, 'VALIDATION', 'শুরুর সময় শেষের সময়ের আগে হতে হবে')
    }

    const updated = await prisma.flashDeal.update({
      where: { id: deal.id },
      data: {
        ...(body.title !== undefined ? { title: String(body.title).trim().slice(0, 80) } : {}),
        ...(body.subtitle !== undefined ? { subtitle: body.subtitle ? String(body.subtitle).slice(0, 120) : null } : {}),
        ...(body.note !== undefined ? { note: body.note ? String(body.note).slice(0, 200) : null } : {}),
        ...(body.gift !== undefined ? { gift: body.gift ? String(body.gift).slice(0, 120) : null } : {}),
        ...(body.message !== undefined ? { message: body.message ? String(body.message).slice(0, 200) : null } : {}),
        ...(body.discountType !== undefined ? { discountType: discountType as never } : {}),
        ...(body.discountValue !== undefined ? { discountValue } : {}),
        ...(body.freeDelivery !== undefined ? { freeDelivery: !!body.freeDelivery } : {}),
        ...(body.tokenOnly !== undefined ? { tokenOnly: !!body.tokenOnly } : {}),
        ...(body.startsAt !== undefined ? { startsAt } : {}),
        ...(body.endsAt !== undefined ? { endsAt } : {}),
        ...(body.isActive !== undefined ? { isActive: !!body.isActive } : {}),
        updatedAt: now,
      },
    })
    let items = -1
    if (body.productIds !== undefined) {
      items = await resolveItems(deal.id, body.productIds, now)
    }

    auditDeal(user.id, 'DEAL_UPDATE', deal.id)
    revalidateCatalog()
    return ok({ deal: updated, items })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

export const DELETE = withUser(async ({ req, user }) => {
  try {
    const id = new URL(req.url).searchParams.get('id') ?? ''
    if (!id) throw new AppError(400, 'VALIDATION', 'ডিল id দরকার')
    const deal = await prisma.flashDeal.findUnique({ where: { id } })
    if (!deal) throw new AppError(404, 'NOT_FOUND', 'ডিল পাওয়া যায়নি')
    await prisma.flashDeal.delete({ where: { id } }) // FlashDealItem Cascade হয়
    auditDeal(user.id, 'DEAL_DELETE', id)
    revalidateCatalog()
    return ok({ deleted: true, id })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })
