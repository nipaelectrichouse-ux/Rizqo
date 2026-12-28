/**
 * রিজকো — POST /api/sync/pull
 *
 * কার্সর-ভিত্তিক ইনক্রিমেন্টাল পুল। কার্সর = এই রিকুয়েস্টের serverTime —
 * ক্লায়েন্ট পরের পুলে `since` হিসেবে পাঠাবে। স্কোপিং registry নিয়মে
 * (নিজের রো / স্টাফ আনস্কোপড)।
 */
import { AppError, fail, getIp, ok, readJson } from '@/lib/api'
import { withUser, ROLE_RANK } from '@/lib/auth/guard'
import { enforceRateLimit } from '@/lib/auth/rate-limit'
import { buildPull } from '@/lib/sync/pull'
import type { SyncPullRequest } from '@/lib/sync/types'

export const POST = withUser(async ({ req, user }) => {
  try {
    enforceRateLimit(`syncPull:${user.id}`, 60, 60_000, 'পুল রিকুয়েস্ট খুব বেশি — কিছুক্ষণ থামুন')
    enforceRateLimit(`syncPullIp:${getIp(req)}`, 120, 60_000, 'পুল রিকুয়েস্ট খুব বেশি')

    // body ঐচ্ছিক — প্রথম পুলে খালি POST চলে
    let body: SyncPullRequest = {}
    try {
      body = await readJson<SyncPullRequest>(req)
    } catch {
      body = {}
    }

    let since: Date | null = null
    if (body.since) {
      const t = Date.parse(body.since)
      if (Number.isNaN(t)) throw new AppError(400, 'VALIDATION', 'since ভ্যালিড ISO তারিখ নয়')
      // স্যানিটি: ৩০ দিনের পুরনো কার্সর হলে ফুল স্ন্যাপশট নিরাপদ ও সস্তা
      if (Date.now() - t > 30 * 86_400_000) since = null
      else since = new Date(t)
    }

    if (body.tables !== undefined && !Array.isArray(body.tables)) {
      throw new AppError(400, 'VALIDATION', 'tables অ্যারে হতে হবে')
    }

    const limit = body.limit !== undefined ? Math.min(Math.max(1, Number(body.limit) || 100), 500) : null

    // refreshIds — প্রতি টেবিলে সর্বোচ্চ ৫০টি ভ্যালিড id; বাকি সব বাদ (ডিফেন্সিভ)
    let refreshIds: Record<string, string[]> | undefined
    if (body.refreshIds && typeof body.refreshIds === 'object' && !Array.isArray(body.refreshIds)) {
      refreshIds = {}
      for (const [tbl, ids] of Object.entries(body.refreshIds)) {
        if (!Array.isArray(ids)) continue
        const clean = ids
          .filter((x): x is string => typeof x === 'string' && x.length >= 6 && x.length <= 64)
          .slice(0, 50)
        if (clean.length) refreshIds[tbl] = clean
      }
      if (Object.keys(refreshIds).length === 0) refreshIds = undefined
    }

    const { serverTime, tables } = await buildPull(
      { id: user.id, role: user.role, rank: ROLE_RANK[user.role] },
      since,
      body.tables ?? null,
      limit,
      refreshIds,
    )

    return ok({ cursor: serverTime.toISOString(), serverTime: serverTime.toISOString(), tables })
  } catch (e) {
    return fail(e)
  }
})
