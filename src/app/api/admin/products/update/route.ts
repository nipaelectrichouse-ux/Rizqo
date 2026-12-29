/**
 * রিজকো — PATCH /api/admin/products/update — দাম/স্টক/সক্রিয়তা/ছবি আপডেট
 * দাম বদলালে: PriceHistory append + "দাম কমলে জানান" PriceWatch-এদের FCM (§৪.১)
 * imagesJson দিলে ছবির অ্যারে replace হয় — যেকোনো ছবি ফিচার্ড (প্রথম ঘরে) করা যায়
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, readJson } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { newId } from '@/lib/id'
import { sendFcmToUser } from '@/lib/push/fcm'
import { revalidateCatalog } from '@/lib/revalidate-catalog'

interface Body {
  productId?: string
  currentPrice?: number
  reason?: string
  addStock?: { variantId: string; quantity: number }[]
  isActive?: boolean
  /** ছবি ম্যানেজমেন্ট — নতুন অ্যারে পুরোপুরি replace করে; প্রথমটা = ফিচার্ড/কভার */
  imagesJson?: unknown
  /** ভ্যারিয়েন্ট-বিহীন পণ্যের স্টক সেট — TRACKED পণ্যের বিক্রিতে এটাই কমে */
  stockQty?: number
}

export const PATCH = withUser(async ({ req, user }) => {
  try {
    const body = await readJson<Body>(req)
    const productId = typeof body.productId === 'string' ? body.productId : ''
    const product = await prisma.product.findUnique({ where: { id: productId } })
    if (!product) throw new AppError(404, 'NOT_FOUND', 'প্রোডাক্ট পাওয়া যায়নি')

    const now = new Date()
    let priceChanged = false
    let newPrice = Number(product.currentPrice)

    if (body.currentPrice !== undefined) {
      newPrice = Number(body.currentPrice)
      if (!(newPrice >= 0)) throw new AppError(400, 'VALIDATION', 'দাম অবৈধ')
      // auto-price সীমা (§৫.৫) — floor/ceiling থাকলে সম্মান
      if (product.floorPrice != null && newPrice < Number(product.floorPrice)) {
        throw new AppError(400, 'VALIDATION', `ন্যূনতম দাম ৳${product.floorPrice} (floor price)`)
      }
      if (product.ceilingPrice != null && newPrice > Number(product.ceilingPrice)) {
        throw new AppError(400, 'VALIDATION', `সর্বোচ্চ দাম ৳${product.ceilingPrice} (ceiling price)`)
      }
      priceChanged = newPrice !== Number(product.currentPrice)
    }

    await prisma.product.update({
      where: { id: product.id },
      data: {
        ...(body.currentPrice !== undefined ? { currentPrice: newPrice } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        // ভ্যারিয়েন্ট-বিহীন পণ্যের প্রোডাক্ট-লেভেল স্টক (অর্ডার হুক এটা থেকেই কমায়)
        ...(body.stockQty !== undefined
          ? { stockQty: Math.max(0, Math.trunc(Number(body.stockQty) || 0)) }
          : {}),
        ...(Array.isArray(body.imagesJson)
          ? {
              imagesJson: (body.imagesJson as unknown[])
                .map((u) => String(u).trim())
                .filter((u) => /^https?:\/\//.test(u))
                .slice(0, 10) as never,
            }
          : {}),
        updatedAt: now,
      },
    })

    if (priceChanged) {
      await prisma.priceHistory.create({
        data: {
          id: newId(),
          productId: product.id,
          previousPrice: product.currentPrice,
          price: newPrice,
          reason: typeof body.reason === 'string' ? body.reason.slice(0, 40) : 'MANUAL',
          changedAt: now,
        },
      })

      // দাম কমলে PriceWatch-এদের জানান (§৪.১)
      if (newPrice < Number(product.currentPrice)) {
        const watches = await prisma.priceWatch.findMany({
          where: { productId: product.id, isActive: true, notifyOnDrop: true },
          select: { id: true, userId: true },
          take: 200,
        })
        for (const w of watches) {
          sendFcmToUser(
            w.userId,
            'দাম কমেছে!',
            `${product.title} — এখন ৳${newPrice} (আগে ৳${product.currentPrice})`,
            { deepLink: `/product/${product.slug}`, data: { type: 'PRICE_DROP', productId: product.id } },
          ).catch(() => {})
          await prisma.priceWatch.update({ where: { id: w.id }, data: { notifiedAt: now } }).catch(() => {})
        }
      }
    }
    // স্টক যোগ (ওয়্যারহাউজ)
    if (Array.isArray(body.addStock)) {
      for (const s of body.addStock) {
        const qty = Math.trunc(Number(s.quantity))
        if (!Number.isFinite(qty) || qty <= 0 || qty > 100000) continue
        const variant = await prisma.productVariant.findUnique({ where: { id: s.variantId } })
        if (!variant || variant.productId !== product.id) continue
        await prisma.$transaction(async (tx) => {
          await tx.ledgerMovement.create({
            data: {
              id: newId(),
              type: 'STOCK_IN',
              productId: product.id,
              variantId: variant.id,
              quantity: qty,
              unitName: variant.unitName,
              referenceType: 'MANUAL',
              note: 'স্টক ইন (অ্যাডমিন)',
              actorId: user.id,
              createdAt: now,
            },
          })
          await tx.productVariant.update({
            where: { id: variant.id },
            data: { stockQty: { increment: qty }, updatedAt: now },
          })
        })
      }
    }

    // স্টোরফ্রন্ট ক্যাশ (লিস্ট/হোম/প্রোডাক্ট-ডিটেইল) সাথে সাথে ফ্রেশ
    revalidateCatalog()

    return ok({ updated: true, priceChanged, currentPrice: newPrice })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })
