/**
 * রিজকো — GET /api/admin/price-history?productId= (§৫.৫ — PriceHistory ভিউয়ার)
 *
 * প্রোডাক্টের দামের পূর্ণ ইতিহাস — কবে বদল, কত ছিল → কত হলো, কেন (AUTO/MANUAL)।
 * অ্যাডমিন "ইতিহাস" বাটনে দেখে; প্রতি প্রোডাক্টে সর্বশেষ ৫০টি।
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'

export const GET = withUser(async ({ req }) => {
  try {
    const url = new URL(req.url)
    const productId = url.searchParams.get('productId')
    if (!productId) throw new AppError(400, 'VALIDATION', 'productId প্রয়োজন')

    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: { title: true, currentPrice: true, retailPrice: true, floorPrice: true, ceilingPrice: true },
    })
    if (!product) throw new AppError(404, 'NOT_FOUND', 'প্রোডাক্ট পাওয়া যায়নি')

    const history = await prisma.priceHistory.findMany({
      where: { productId },
      orderBy: { changedAt: 'desc' },
      take: 50,
    })

    return ok({ product, history })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })
