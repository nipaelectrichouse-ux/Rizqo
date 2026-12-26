/**
 * রিজকো — POST /api/sync/push
 *
 * অফলাইন আউটবক্সের ব্যাচ পুশ। প্রতিটি মিউটেশন আলাদাভাবে প্রয়োগ ও রিপোর্ট
 * হয় — একটা খারাপ হলে ব্যাচের বাকিরা মরে না। প্রতি রিকুয়েস্টে সর্বোচ্চ
 * ১০০ মিউটেশন (ক্লায়েন্ট ২৫-এ ব্যাচ করে)।
 */
import { AppError, fail, getIp, ok, readJson } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { enforceRateLimit } from '@/lib/auth/rate-limit'
import { applyMutation } from '@/lib/sync/apply'
import type { SyncMutation, SyncPushRequest } from '@/lib/sync/types'

const MAX_MUTATIONS_PER_BATCH = 100

export const POST = withUser(async ({ req, user, deviceId }) => {
  try {
    enforceRateLimit(`syncPush:${user.id}`, 120, 60_000, 'সিঙ্ক রিকুয়েস্ট খুব দ্রুত দ্রুত — কিছুক্ষণ থামুন')
    enforceRateLimit(`syncPushIp:${getIp(req)}`, 240, 60_000, 'সিঙ্ক রিকুয়েস্ট খুব বেশি')

    const body = await readJson<SyncPushRequest>(req)
    if (!body.deviceId || typeof body.deviceId !== 'string' || body.deviceId.length > 64) {
      throw new AppError(400, 'VALIDATION', 'deviceId প্রয়োজন')
    }
    if (!Array.isArray(body.mutations)) throw new AppError(400, 'VALIDATION', 'mutations অ্যারে হতে হবে')
    if (body.mutations.length > MAX_MUTATIONS_PER_BATCH) {
      throw new AppError(400, 'VALIDATION', `এক ব্যাচে সর্বোচ্চ ${MAX_MUTATIONS_PER_BATCH} মিউটেশন`)
    }

    const now = new Date()
    const futureSkewMs = Number(process.env.LWW_FUTURE_SKEW_SECONDS ?? 120) * 1000

    const results = []
    for (const m of body.mutations as SyncMutation[]) {
      results.push(
        await applyMutation(m, {
          userId: user.id,
          role: user.role,
          deviceId,
          now,
          futureSkewMs,
        }),
      )
    }

    return ok({ results, serverTime: now.toISOString() })
  } catch (e) {
    return fail(e)
  }
})
