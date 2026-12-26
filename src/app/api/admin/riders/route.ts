/**
 * রিজকো — GET /api/admin/riders — রাইডার লিস্ট (ASSIGNED দেওয়ার জন্য)
 */
import { prisma } from '@/lib/prisma'
import { fail, ok } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'

export const GET = withUser(async () => {
  try {
    const riders = await prisma.user.findMany({
      where: { role: 'rider', isActive: true, isBlocked: false },
      select: { id: true, name: true, phone: true },
      orderBy: { name: 'asc' },
      take: 200,
    })
    return ok({ riders })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })
