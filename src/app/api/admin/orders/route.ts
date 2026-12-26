/**
 * রিজকো — GET /api/admin/orders — ERP অর্ডার লিস্ট (স্টাফ rank≥50)
 * ফিল্টার: status, riderId (আমার অ্যাসাইনড — রাইডার অ্যাপের জন্য)
 */
import { prisma } from '@/lib/prisma'
import { fail, ok } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import type { OrderStatus } from '@/generated/prisma/client'

export const GET = withUser(async ({ req, user }) => {
  try {
    const url = new URL(req.url)
    const status = url.searchParams.get('status')
    const mine = url.searchParams.get('mine') === '1' // রাইডারের নিজের অর্ডার
    const take = Math.min(Number(url.searchParams.get('take') ?? 50), 200)

    const orders = await prisma.order.findMany({
      where: {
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

    return ok({ orders })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 40 })
