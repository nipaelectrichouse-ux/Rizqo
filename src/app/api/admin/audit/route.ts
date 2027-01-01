/**
 * রিজকো — GET /api/admin/audit (§৭ — append-only AuditLog ভিউয়ার)
 *
 * স্পর্শকাতর কাজের নিরীক্ষণযোগ্য ইতিহাস: লগইন, পাসওয়ার্ড রিসেট, দাম বদল,
 * ফোন রিভিল, বাকি খাতা সেটেল, স্ট্যাটাস বদল… শুধু পড়া যায় — বদলানো যায় না।
 * ফিল্টার: ?action=, ?actorId=, ?take=
 */
import { prisma } from '@/lib/prisma'
import { fail, ok } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'

export const GET = withUser(async ({ req }) => {
  try {
    const url = new URL(req.url)
    const action = url.searchParams.get('action')
    const actorId = url.searchParams.get('actorId')
    // NaN-গার্ড — ?take=abc হলে Prisma ক্র্যাশ (৫০০) হত; এখন ডিফল্টে ফিরে যায়
    const takeRaw = Number(url.searchParams.get('take') ?? 100)
    const take = Number.isFinite(takeRaw) ? Math.min(Math.max(1, Math.trunc(takeRaw)), 300) : 100

    const logs = await prisma.auditLog.findMany({
      where: {
        ...(action ? { action } : {}),
        ...(actorId ? { actorId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take,
      include: { actor: { select: { name: true, role: true } } },
    })

    return ok({ logs })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 80 })
