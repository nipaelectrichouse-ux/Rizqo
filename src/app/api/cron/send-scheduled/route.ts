/**
 * রিজকো — POST /api/cron/send-scheduled — Vercel Cron (প্রতি ১৫ মিনিট)
 * SCHEDULED নোটিফিকেশন (কম্পোজার/নীরব-সময় সরানো) পাঠায়।
 * সুরক্ষা: Authorization: Bearer $CRON_SECRET (Vercel Cron অটো যোগ করে)
 *
 * vercel.json → crons: path "/api/cron/send-scheduled", schedule "star-slash-15 star star star star"
 */
import { prisma } from '@/lib/prisma'
import { fail, ok } from '@/lib/api'
import { fanOut } from '@/app/api/admin/notifications/route'
import type { NextRequest } from 'next/server'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const secret = process.env.CRON_SECRET
    const auth = req.headers.get('authorization')
    if (secret && auth !== `Bearer ${secret}`) {
      return Response.json({ ok: false, error: { code: 'FORBIDDEN', message: 'ক্রন সিক্রেট মেলেনি' } }, { status: 403 })
    }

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

    return ok({ processed: due.length, sent: totalSent })
  } catch (e) {
    return fail(e)
  }
}
