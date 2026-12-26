/**
 * রিজকো — POST/GET /api/cron/send-scheduled — শিডিউলড নোটিফিকেশন ডিসপ্যাচ
 * (কম্পোজার/নীরব-সময় সরানো)।
 *
 * শিডিউল: প্রতি ১৫ মিনিট — vercel.json (Vercel Hobby-তে দিনে ১ বার সীমিত, তাই
 * বাইরের ফ্রি ক্রন সার্ভিসও ব্যবহার করা যায় — রেডি ইউআরএল /admin/cron প্যানেলে)।
 *
 * সুরক্ষা (৩ পথ): Authorization: Bearer $CRON_SECRET (Vercel Cron) ·
 * ?key=$CRON_SECRET / x-cron-key (বাইরের সার্ভিস) · ERP অ্যাডমিন সেশন (প্যানেল)।
 * প্রতিটি রান AuditLog-এ CRON_RUN হিসেবে লগ হয়।
 */
import { prisma } from '@/lib/prisma'
import { fail, ok } from '@/lib/api'
import { fanOut } from '@/app/api/admin/notifications/route'
import { assertCronAuth, cronForbiddenBody, recordCronRun } from '@/lib/cron/guard'


const JOB_ID = 'send-scheduled'

async function runJob(req: Request): Promise<Response> {
  const startedAt = Date.now()
  try {
    const guard = await assertCronAuth(req)
    if (!guard.allowed) return cronForbiddenBody()

    const due = await prisma.notification.findMany({
      where: { status: 'SCHEDULED', scheduledAt: { lte: new Date() } },
      take: 20,
    })

    let totalSent = 0
    for (const n of due) {
      const filter = (n.targetFilter ?? {}) as { zoneIds?: string[]; userIds?: string[]; roles?: string[] }
      const sent = await fanOut(n.id, n.title, n.body, n.imageUrl ?? undefined, n.deepLink ?? undefined, n.targetType ?? 'ALL', filter)
      totalSent += sent
      await prisma.notification.update({
        where: { id: n.id },
        data: { status: 'SENT', sentAt: new Date(), updatedAt: new Date() },
      })
    }

    const processed = due.length
    const durationMs = Date.now() - startedAt
    recordCronRun(JOB_ID, { processed, sent: totalSent, durationMs, via: guard.via })
    return ok({ job: JOB_ID, processed, sent: totalSent, durationMs, via: guard.via })
  } catch (e) {
    recordCronRun(JOB_ID, {
      error: e instanceof Error ? e.message.slice(0, 300) : String(e).slice(0, 300),
      durationMs: Date.now() - startedAt,
    })
    return fail(e)
  }
}

export async function GET(req: Request): Promise<Response> {
  return runJob(req)
}

export async function POST(req: Request): Promise<Response> {
  return runJob(req)
}
