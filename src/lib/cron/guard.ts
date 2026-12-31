/**
 * রিজকো — ক্রন রুট গার্ড (তিন ধরনের কলার)
 *
 *  ১. Vercel Cron — `Authorization: Bearer $CRON_SECRET` হেডার (ভেরসেল নিজে
 *     যোগ করে)। ভেরসেল ক্রন GET পাঠায় — তাই সব ক্রন রুটে GET হ্যান্ডলারও আছে।
 *  ২. বাইরের ফ্রি ক্রন সার্ভিস (cron-job.org / UptimeRobot…) — অনেকগুলো
 *     কাস্টম হেডার পাঠাতে পারে না; তাদের জন্য URL-এ `?key=$CRON_SECRET`
 *     অথবা `x-cron-key` হেডার চলে। রেডি ইউআরএল /admin/cron প্যানেলে।
 *  ৩. ERP অ্যাডমিন (rank ≥ 80) — সেশন টোকেন দিয়ে প্যানেলের "এখনই চালান"।
 *
 * CRON_SECRET সেট না থাকলেও এখন খোলা নয় — fail-closed: শুধু অ্যাডমিন-সেশন (rank ≥ 80)
 * দিয়ে চলবে। আগে 'open' পথ ছিল — ইন্টারনেটের যে-কেউ /api/cron/auto-price চালিয়ে
 * ৫০০ পণ্যের দাম রিরাইট করতে পারত (price-manipulation ভেক্টর)। ভেরসেল ক্রনের
 * Bearer হেডার সেট না থাকলেও চলবে না — সেক্ষেত্রে Vercel-এ CRON_SECRET সেট করতে হবে
 * (প্যানেল বড় সতর্কতা দেখায়)।
 */
import { prisma } from '@/lib/prisma'
import { resolveSession } from '@/lib/auth/session'
import { ROLE_RANK } from '@/lib/auth/guard'
import { audit } from '@/lib/audit'
import { CRON_RUN_ACTION } from './jobs'

export interface CronAuth {
  allowed: boolean
  /** key=URL কোয়েরি · header=Bearer/x-cron-key · admin=ERP সেশন · open=সিক্রেট সেট নেই */
  via: 'key' | 'header' | 'admin' | 'denied'
  secretConfigured: boolean
}

/** রিকুয়েস্ট থেকে সম্ভাব্য ক্রন কী — ?key=, x-cron-key হেডার, Bearer টোকেন */
export function cronKeyCandidates(req: Request): string[] {
  const url = new URL(req.url)
  const bearer = req.headers.get('authorization')
  const bearerRaw = bearer?.startsWith('Bearer ') ? bearer.slice(7).trim() : ''
  return [url.searchParams.get('key') ?? '', req.headers.get('x-cron-key') ?? '', bearerRaw].filter(
    (s) => s.length > 0,
  )
}

/**
 * অ্যাডমিন সেশন যাচাই (ক্রন রুটের "এখনই চালান" বাটনের ফলব্যাক) —
 * rank ≥ 80 (admin / super_admin) হলে true।
 */
async function isAdminSession(req: Request): Promise<boolean> {
  const auth = await resolveSession(req.headers.get('authorization'))
  if (!auth) return false
  const user = await prisma.user.findUnique({
    where: { id: auth.userId },
    select: { role: true, isActive: true, isBlocked: true },
  })
  return Boolean(user && user.isActive && !user.isBlocked && ROLE_RANK[user.role] >= 80)
}

export async function assertCronAuth(req: Request): Promise<CronAuth> {
  const secret = process.env.CRON_SECRET?.trim() ?? ''
  const configured = secret.length >= 8

  if (configured) {
    const provided = cronKeyCandidates(req)
    if (provided.includes(secret)) {
      const via = new URL(req.url).searchParams.get('key') === secret ? 'key' : 'header'
      return { allowed: true, via, secretConfigured: true }
    }
    if (await isAdminSession(req)) {
      return { allowed: true, via: 'admin', secretConfigured: true }
    }
    return { allowed: false, via: 'denied', secretConfigured: true }
  }

  // CRON_SECRET সেট নেই — fail-closed: শুধু অ্যাডমিন-সেশন চলবে (আগে সম্পূর্ণ খোলা ছিল)
  if (await isAdminSession(req)) {
    return { allowed: true, via: 'admin', secretConfigured: false }
  }
  return { allowed: false, via: 'denied', secretConfigured: false }
}

/** 403 বডি — বাইরের সার্ভিসের ইতিহাসেই ডিবাগ ইশারা */
export function cronForbiddenBody(): Response {
  return Response.json(
    {
      ok: false,
      error: {
        code: 'FORBIDDEN',
        message: 'ক্রন সিক্রেট মেলেনি — URL-এ ?key=$CRON_SECRET দিন, অথবা Authorization: Bearer $CRON_SECRET হেডার পাঠান',
      },
    },
    { status: 403 },
  )
}

/**
 * প্রতিটি সফল/ব্যর্থ ক্রন রান AuditLog-এ (append-only) — /admin/cron প্যানেল
 * ও /api/cron/status এখান থেকে শেষ রান দেখায়। লগ ব্যর্থ হলে মূল কাজ ব্যর্থ নয়।
 */
export function recordCronRun(jobId: string, meta: Record<string, unknown>): void {
  audit({ action: CRON_RUN_ACTION, entityType: 'cron', entityId: jobId, meta })
}
