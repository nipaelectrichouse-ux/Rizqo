/**
 * রিজকো — /api/admin/reports — বিক্রয়/ব্যবসা রিপোর্ট (ERP ড্যাশবোর্ড)
 *
 * GET — সব একসাথে:
 *   • ordersToday / orders7d / orders30d + রেভিনিউ (DELIVERED অর্ডারের total)
 *   • revenue30d, customers, riders, pendingOrders, activeProducts
 *   • topProducts (৩০ দিনে সবচেয়ে বেশি বিক্রি — qty/অর্ডার গোনা)
 *   • lowStock (stockQty ≤ lowStockThreshold ভ্যারিয়েন্ট)
 *   • dailySales (শেষ ১৪ দিনের ডেলিভারি রেভিনিউ — চার্টের জন্য)
 *
 * র‍্যাঙ্ক ≥ 50
 */
import { prisma } from '@/lib/prisma'
import { fail, ok } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'

const DAY = 24 * 3600_000

export const GET = withUser(async () => {
  try {
    const now = Date.now()
    const d1 = new Date(now - 1 * DAY)
    const d7 = new Date(now - 7 * DAY)
    const d30 = new Date(now - 30 * DAY)
    const d14 = new Date(now - 14 * DAY)

    const [ordersToday, orders7d, orders30d, revenue30d, customers, riders, pendingOrders, activeProducts, couponOrders30d] =
      await Promise.all([
        prisma.order.count({ where: { createdAt: { gte: d1 }, status: { notIn: ['CANCELLED'] } } }),
        prisma.order.count({ where: { createdAt: { gte: d7 }, status: { notIn: ['CANCELLED'] } } }),
        prisma.order.count({ where: { createdAt: { gte: d30 }, status: { notIn: ['CANCELLED'] } } }),
        prisma.order.aggregate({ where: { status: 'DELIVERED', createdAt: { gte: d30 } }, _sum: { total: true } }),
        prisma.user.count({ where: { role: 'customer', isBlocked: false } }),
        prisma.user.count({ where: { role: 'rider', isBlocked: false, isActive: true } }),
        prisma.order.count({ where: { status: { in: ['PENDING', 'CONFIRMED', 'PACKING', 'READY'] } } }),
        prisma.product.count({ where: { isActive: true } }),
        prisma.order.aggregate({
          where: { createdAt: { gte: d30 }, couponCode: { not: null }, status: { notIn: ['CANCELLED'] } },
          _sum: { discountAmount: true },
        }),
      ])

    // টপ প্রোডাক্ট — OrderItem গ্রুপবাই (৩০ দিন, CANCELLED বাদ)
    const topOrders = await prisma.order.findMany({
      where: { createdAt: { gte: d30 }, status: { notIn: ['CANCELLED'] } },
      select: { id: true },
      take: 1000,
    })
    const topIds = topOrders.map((o) => o.id)
    const items = topIds.length
      ? await prisma.orderItem.findMany({
          where: { orderId: { in: topIds } },
          select: { productNameSnapshot: true, quantity: true, lineTotal: true },
        })
      : []
    const agg = new Map<string, { name: string; qty: number; amount: number }>()
    for (const it of items) {
      if (!it.productNameSnapshot) continue
      const key = it.productNameSnapshot
      const cur = agg.get(key) ?? { name: key, qty: 0, amount: 0 }
      cur.qty += it.quantity
      cur.amount += Number(it.lineTotal)
      agg.set(key, cur)
    }
    const topProducts = [...agg.values()].sort((a, b) => b.qty - a.qty).slice(0, 10)

    // লো-স্টক
    const lowStockVariants = await prisma.productVariant.findMany({
      where: { product: { isActive: true, stockMode: 'TRACKED' } },
      select: { id: true, sku: true, unitName: true, stockQty: true, lowStockThreshold: true, product: { select: { title: true, slug: true } } },
      take: 400,
    })
    const lowStock = lowStockVariants
      .filter((v) => v.stockQty <= v.lowStockThreshold)
      .slice(0, 20)

    // শেষ ১৪ দিনের দৈনিক ডেলিভারি রেভিনিউ
    const delivered = await prisma.order.findMany({
      where: { status: 'DELIVERED', deliveredAt: { gte: d14 } },
      select: { deliveredAt: true, createdAt: true, total: true },
      take: 2000,
    })
    const dailyMap = new Map<string, number>()
    for (let i = 13; i >= 0; i--) dailyMap.set(new Date(now - i * DAY).toISOString().slice(0, 10), 0)
    for (const o of delivered) {
      const key = (o.deliveredAt ?? o.createdAt).toISOString().slice(0, 10)
      if (dailyMap.has(key)) dailyMap.set(key, (dailyMap.get(key) ?? 0) + Number(o.total))
    }
    const dailySales = [...dailyMap.entries()].map(([date, revenue]) => ({ date, revenue }))

    return ok({
      ordersToday,
      orders7d,
      orders30d,
      revenue30d: revenue30d._sum.total ?? 0,
      customers,
      riders,
      pendingOrders,
      activeProducts,
      couponDiscount30d: couponOrders30d._sum.discountAmount ?? 0,
      topProducts,
      lowStock,
      dailySales,
    })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })
