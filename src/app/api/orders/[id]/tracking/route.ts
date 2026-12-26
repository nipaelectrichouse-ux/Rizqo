/**
 * রিজকো — GET /api/orders/[id]/tracking — GPS ব্রেডক্রাম্ব (§৫.২)
 * দেখতে পারে: কাস্টমার (নিজের অর্ডার), অ্যাসাইনড রাইডার, স্টাফ (rank≥50)
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok } from '@/lib/api'
import { withUser, isStaff } from '@/lib/auth/guard'

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await ctx.params
  return withUser(async ({ user }) => {
    try {
      const order = await prisma.order.findUnique({
        where: { id },
        select: { customerId: true, riderId: true },
      })
      if (!order) throw new AppError(404, 'NOT_FOUND', 'অর্ডার পাওয়া যায়নি')

      const allowed =
        order.customerId === user.id || order.riderId === user.id || isStaff(user.role)
      if (!allowed) throw new AppError(403, 'FORBIDDEN', 'এই অর্ডারের ট্র্যাকিং দেখার অনুমতি নেই')

      const logs = await prisma.trackingLog.findMany({
        where: { orderId: id },
        orderBy: { recordedAt: 'asc' },
        take: 500,
        select: { lat: true, lng: true, accuracy: true, speed: true, source: true, recordedAt: true, actorId: true },
      })

      return ok({ points: logs })
    } catch (e) {
      return fail(e)
    }
  })(req)
}
