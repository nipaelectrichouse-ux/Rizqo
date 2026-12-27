/**
 * রিজকো — GET /api/admin/orders — ERP অর্ডার লিস্ট (স্টাফ rank≥40)
 * ফিল্টার: status, riderId (আমার অ্যাসাইনড — রাইডার অ্যাপের জন্য)
 * ডেল্টা: ?since=<ISO> — updatedAt > since শুধু বদলানো অর্ডার (real-time পোলিং
 * সস্তা করতে; serverTime ফেরত, ক্লায়েন্ট পরের পোলে ওটাই পাঠাবে)।
 * প্রাইভেসি (§৭): ফোন নম্বর মাস্কড (017***678) — রিভিল POST /api/admin/reveal-phone,
 * প্রতিবার AuditLog হয়।
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { maskPhone } from '@/lib/phone'
import type { OrderStatus } from '@/generated/prisma/client'

export const GET = withUser(async ({ req, user }) => {
  try {
    const url = new URL(req.url)
    const status = url.searchParams.get('status')
    const mine = url.searchParams.get('mine') === '1' // রাইডারের নিজের অর্ডার
    const take = Math.min(Number(url.searchParams.get('take') ?? 50), 200)
    const sinceRaw = url.searchParams.get('since')
    let since: Date | null = null
    if (sinceRaw) {
      const t = Date.parse(sinceRaw)
      if (Number.isNaN(t)) throw new AppError(400, 'VALIDATION', 'since ভ্যালিড ISO তারিখ নয়')
      since = new Date(t)
    }

    const orders = await prisma.order.findMany({
      where: {
        ...(since ? { updatedAt: { gt: since } } : {}),
        ...(status && (['PENDING','CONFIRMED','PACKING','READY','ASSIGNED','PICKED_UP','ON_THE_WAY','DELIVERED','CANCELLED','RETURNED'] as string[]).includes(status)
          ? { status: status as OrderStatus }
          : {}),
        ...(mine ? { riderId: user.id } : {}),
      },
      include: {
        customer: { select: { name: true, phone: true } },
        rider: { select: { name: true, phone: true } },
        location: { select: { label: true, address: true, lat: true, lng: true, receiverName: true, receiverPhone: true, landmarkNote: true } },
        items: { select: { productNameSnapshot: true, quantity: true, unitName: true, unitPrice: true, lineTotal: true } },
      },
      orderBy: { createdAt: 'desc' },
      take,
    })

    // মাস্কড ভিউ (§৭) — ERP লিস্টে মাস্কড; রাইডারের নিজের assigned অর্ডারে
    // receiver phone খোলা (ডেলিভারির জন্য বৈধ প্রয়োজন)। রিভিল আলাদা অডিটেড API।
    const masked = mine
      ? orders
      : orders.map((o) => ({
          ...o,
          customer: { ...o.customer, phone: maskPhone(o.customer.phone) },
          rider: o.rider ? { ...o.rider, phone: maskPhone(o.rider.phone) } : o.rider,
          location: o.location ? { ...o.location, receiverPhone: o.location.receiverPhone ? maskPhone(o.location.receiverPhone) : o.location.receiverPhone } : o.location,
        }))

    return ok({ orders: masked, serverTime: new Date().toISOString() })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 40 })
