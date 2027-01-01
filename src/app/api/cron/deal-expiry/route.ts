/**
 * রিজকো — GET/POST /api/cron/deal-expiry — মেয়াদ-উত্তীর্ণ ফ্ল্যাশ-ডিলের ক্যাশ-রিফ্রেশ
 *
 * ডিল শেষ হলে ক্লোন(টোকেন)-ফর্ম সাইট থেকে গায়েব হওয়ার কথা (রুপ ২ নিয়ম)। কুয়েরি-টাইমে
 * লেজি চেক সঠিক, কিন্তু স্টোরফ্রন্ট-ক্যাশ (home-data / catalog-list) মেয়াদ পার হওয়ার
 * পরও কয়েক মিনিট পুরনো ক্লোন দেখাতে পারে। এই জব মেয়াদোত্তীর্ণ ডিল পেলে
 * revalidateCatalog() ডাকে — ক্যাশ সঙ্গে সঙ্গে ভাঙে।
 *
 * গার্ড: assertCronAuth (ক্রন-কী / Bearer / অ্যাডমিন-সেশন) — auto-price-এর মতো।
 */
import { prisma } from '@/lib/prisma'
import { ok, fail } from '@/lib/api'
import { assertCronAuth, cronForbiddenBody, recordCronRun } from '@/lib/cron/guard'
import { revalidateCatalog } from '@/lib/revalidate-catalog'

const JOB_ID = 'deal-expiry'
/** এই ঘরের মধ্যে শেষ হওয়া ডিল খোঁজা (পুরোনো সব ডিল প্রতিবার নয়) */
const WINDOW_MS = 48 * 60 * 60 * 1000

async function run() {
  const now = new Date()
  const expired = await prisma.flashDeal.findMany({
    where: {
      isActive: true,
      endsAt: { not: null, lt: now, gte: new Date(now.getTime() - WINDOW_MS) },
    },
    select: { id: true, title: true, endsAt: true },
  })
  if (expired.length > 0) {
    // মেয়াদোত্তীর্ণ ডিল isActive:false — টেবিল পরিষ্কার থাকে, কুয়েরি-টাইম লেজি-চেকের বোঝাও কমে
    await prisma.flashDeal.updateMany({
      where: { id: { in: expired.map((d) => d.id) } },
      data: { isActive: false, updatedAt: now },
    }).catch(() => undefined)
    // revalidateTag ভিত্তিক — idempotent, বারবার ডাকলেও ক্ষতি নেই
    revalidateCatalog()
  }
  recordCronRun(JOB_ID, { expired: expired.length, revalidated: expired.length > 0 })
  return ok({ job: JOB_ID, expired: expired.length, revalidated: expired.length > 0 })
}

async function guarded(req: Request): Promise<Response> {
  const guard = await assertCronAuth(req)
  if (!guard.allowed) return cronForbiddenBody()
  try {
    return await run()
  } catch (e) {
    return fail(e)
  }
}

export async function GET(req: Request): Promise<Response> {
  return guarded(req)
}

export async function POST(req: Request): Promise<Response> {
  return guarded(req)
}
