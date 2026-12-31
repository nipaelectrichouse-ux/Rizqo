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

export const GET = withUser(async ({ req }) => {
  try {
    const url = new URL(req.url)
    // চার্ট-রেঞ্জ — অ্যাডমিন ৭/১৪/৩০ দিন বাছতে পারবে
    const rangeRaw = Math.trunc(Number(url.searchParams.get('range') ?? 14))
    const range = [7, 14, 30].includes(rangeRaw) ? rangeRaw : 14
    const now = Date.now()
    const d1 = new Date(now - 1 * DAY)
    const d7 = new Date(now - 7 * DAY)
    const d30 = new Date(now - 30 * DAY)
    const dRange = new Date(now - range * DAY)
    // 'আজ' = ঢাকার ক্যালেন্ডার-দিন (আগে রোলিং ২৪ঘ — গতকাল-সন্ধ্যার অর্ডারও 'আজ' গোনাত)
    const dhakaMidnightUtc = new Date(Math.floor((now + 6 * 3600_000) / DAY) * DAY - 6 * 3600_000)

    const [ordersToday, orders7d, orders30d, revenue30d, customers, riders, pendingOrders, activeProducts, couponOrders30d] =
      await Promise.all([
        prisma.order.count({ where: { createdAt: { gte: dhakaMidnightUtc }, status: { notIn: ['CANCELLED'] } } }),
        prisma.order.count({ where: { createdAt: { gte: d7 }, status: { notIn: ['CANCELLED'] } } }),
        prisma.order.count({ where: { createdAt: { gte: d30 }, status: { notIn: ['CANCELLED'] } } }),
        // চার্ট deliveredAt-বাকেটে হয় — KPI-ও একই জানালা মানলে চার্ট-মোট = KPI মিলবে
        prisma.order.aggregate({ where: { status: 'DELIVERED', deliveredAt: { gte: d30 } }, _sum: { total: true } }),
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

    // দৈনিক সেলস-চার্ট — রেভিনিউ (ডেলিভারি) + অর্ডার-সংখ্যা (বাতিল বাদ), অ্যাডমিন-বাছাই রেঞ্জ
    // আগে take:2000 ক্যাপে ব্যস্ত দিনে চুপচাপ কাটত; এখন 5000 + দুই-সিরিজ
    // দিন-বাকেটিং Asia/Dhaka (UTC+6) — আগে toISOString() (UTC) ছিল, বিকাল ৬টার পরের
    // বাংলাদেশি অর্ডার ভুল দিনে চলে যেত
    const DHAKA_OFFSET_MS = 6 * 3600_000
    const dhakaDay = (d: Date): string => new Date(d.getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10)
    const [delivered, allOrders] = await Promise.all([
      prisma.order.findMany({
        where: { status: 'DELIVERED', deliveredAt: { gte: dRange } },
        select: { deliveredAt: true, createdAt: true, total: true },
        take: 5000,
      }),
      prisma.order.findMany({
        where: { createdAt: { gte: dRange }, status: { notIn: ['CANCELLED'] } },
        select: { createdAt: true },
        take: 5000,
      }),
    ])
    const dailyMap = new Map<string, number>()
    const dailyOrders = new Map<string, number>()
    for (let i = range - 1; i >= 0; i--) dailyMap.set(dhakaDay(new Date(now - i * DAY)), 0)
    for (let i = range - 1; i >= 0; i--) dailyOrders.set(dhakaDay(new Date(now - i * DAY)), 0)
    for (const o of delivered) {
      const key = dhakaDay(o.deliveredAt ?? o.createdAt)
      if (dailyMap.has(key)) dailyMap.set(key, (dailyMap.get(key) ?? 0) + Number(o.total))
    }
    for (const o of allOrders) {
      const key = dhakaDay(o.createdAt)
      if (dailyOrders.has(key)) dailyOrders.set(key, (dailyOrders.get(key) ?? 0) + 1)
    }
    const dailySales = [...dailyMap.entries()].map(([date, revenue]) => ({ date, revenue, orders: dailyOrders.get(date) ?? 0 }))
    const chartRevenue = dailySales.reduce((s, d) => s + d.revenue, 0)
    const chartOrders = dailySales.reduce((s, d) => s + d.orders, 0)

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
      chartRange: range,
      chartRevenue,
      chartOrders,
    })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })
