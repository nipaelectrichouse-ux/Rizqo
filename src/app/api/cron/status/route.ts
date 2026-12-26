/**
 * রিজকো — GET /api/cron/status — ক্রন প্যানেলের তথ্য
 *
 * অথ (দুই পথ): ERP অ্যাডমিন সেশন (rank ≥ 80) অথবা ক্রন কী
 * (?key=$CRON_SECRET / x-cron-key / Bearer)।
 *
 * দেয়: CRON_SECRET সেট আছে কি না + কী নিজে (প্যানেল রেডি-টু-কপি ইউআরএল
 * বানায় — অ্যাডমিন-অনলি প্যানেল, সিক্রেটটা তবু ওরাই Vercel-এ বসিয়েছে),
 * জবের তালিকা, জবপ্রতি শেষ রান (AuditLog CRON_RUN থেকে), ওভারডিউ শিডিউলড
 * পুশের সংখ্যা — শিডিউলড পুশ জমা হচ্ছে কি না সেটা এক নজরে বোঝা যায়।
 */
import { prisma } from '@/lib/prisma'
import { fail, ok } from '@/lib/api'
import { AppError } from '@/lib/api'
import { resolveSession } from '@/lib/auth/session'
import { ROLE_RANK } from '@/lib/auth/guard'
import { cronKeyCandidates } from '@/lib/cron/guard'
import { CRON_JOBS, CRON_RUN_ACTION } from '@/lib/cron/jobs'


export async function GET(req: Request): Promise<Response> {
  try {
    const secret = process.env.CRON_SECRET?.trim() ?? ''
    const secretConfigured = secret.length >= 8
    const viaKey = secretConfigured && cronKeyCandidates(req).includes(secret)

    if (!viaKey) {
      const auth = await resolveSession(req.headers.get('authorization'))
      if (!auth) throw new AppError(401, 'UNAUTHORIZED', 'লগইন প্রয়োজন — অ্যাডমিন অ্যাকাউন্ট দিয়ে ঢুকুন')
      const user = await prisma.user.findUnique({ where: { id: auth.userId }, select: { role: true, isActive: true, isBlocked: true } })
      if (!user || !user.isActive || user.isBlocked || ROLE_RANK[user.role] < 80) {
        throw new AppError(403, 'FORBIDDEN', 'ক্রন প্যানেল দেখার অনুমতি নেই (admin+ রোল লাগবে)')
      }
    }

    // শিডিউলড পুশের অবস্থা — ক্রন মরা থাকলে ওভারডিউ বাড়তে থাকে
    const now = new Date()
    const [pendingScheduled, scheduledFuture] = await Promise.all([
      prisma.notification.count({ where: { status: 'SCHEDULED', scheduledAt: { lte: now } } }),
      prisma.notification.count({ where: { status: 'SCHEDULED', scheduledAt: { gt: now } } }),
    ])

    // জবপ্রতি শেষ রান — AuditLog CRON_RUN (entityId = jobId)
    const runs = await prisma.auditLog.findMany({
      where: { action: CRON_RUN_ACTION },
      orderBy: { createdAt: 'desc' },
      take: 40,
    })
    const lastRuns: Record<string, { at: string; meta: Record<string, unknown> | null }> = {}
    for (const r of runs) {
      if (r.entityId && !lastRuns[r.entityId]) {
        lastRuns[r.entityId] = {
          at: r.createdAt.toISOString(),
          meta: (r.metaJson ?? null) as Record<string, unknown> | null,
        }
      }
    }

    return ok({
      secretConfigured,
      cronKey: secretConfigured ? secret : null,
      jobs: CRON_JOBS,
      lastRuns,
      pendingScheduled,
      scheduledFuture,
      serverTime: now.toISOString(),
    })
  } catch (e) {
    return fail(e)
  }
}
