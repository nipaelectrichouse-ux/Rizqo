/**
 * রিজকো — /api/wishlist — পছন্দের তালিকা (লগইন বাধ্যতামূলক)
 * GET  → ইউজারের উইশলিস্ট (প্রোডাক্ট কার্ড-ডাটাসহ)
 * POST { productId } → টগল (থাকলে সরে, না থাকলে যোগ হয়) → { active }
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, readJson } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { toCardVM, type ProductCardVM } from '@/lib/catalog'
import { activeDealMap } from '@/lib/deals'

export const GET = withUser(async ({ user }) => {
  try {
    const [rows, dealMap] = await Promise.all([
      prisma.wishlistItem.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: {
          id: true, productId: true, createdAt: true,
          product: {
            select: {
              id: true, slug: true, title: true, titleBn: true, brand: true, soldCount: true,
              imagesJson: true, trustBadges: true, retailPrice: true, currentPrice: true, tokenOnly: true,
              stockMode: true, isActive: true, createdAt: true, updatedAt: true,
              category: { select: { name: true, nameBn: true, slug: true } },
              variants: {
                where: { isActive: true },
                select: { id: true, sku: true, unitName: true, unitCapacity: true, price: true, stockQty: true, attributesJson: true },
              },
            },
          },
        },
      }),
      // ডিল-ম্যাপ — উইশলিস্টের পণ্যও চালু ডিলের ছাড়/টোকেন-দাম দেখায় (আগে বাদ পড়ত → ৳ লিক)
      activeDealMap(),
    ])
    const items = rows
      .filter((r) => r.product?.isActive)
      .map((r) => ({ wishId: r.id, ...toCardVM(r.product as never, undefined, dealMap.get(r.productId) ?? null) }))
    return ok({ items })
  } catch (e) {
    return fail(e)
  }
})

interface ToggleBody {
  productId?: string
}

export const POST = withUser(async ({ req, user }) => {
  try {
    const body = await readJson<ToggleBody>(req)
    const productId = typeof body.productId === 'string' ? body.productId.trim() : ''
    if (!productId) throw new AppError(400, 'VALIDATION', 'productId দরকার')

    const product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true, isActive: true } })
    if (!product || !product.isActive) throw new AppError(404, 'NOT_FOUND', 'প্রোডাক্ট পাওয়া যায়নি')

    const existing = await prisma.wishlistItem.findUnique({
      where: { userId_productId: { userId: user.id, productId } },
      select: { id: true },
    })
    if (existing) {
      await prisma.wishlistItem.delete({ where: { id: existing.id } })
      return ok({ active: false })
    }
    await prisma.wishlistItem.create({ data: { userId: user.id, productId } })
    return ok({ active: true })
  } catch (e) {
    return fail(e)
  }
})

export type { ProductCardVM }
