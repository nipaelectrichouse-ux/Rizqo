/**
 * রিজকো — POST/GET /api/cron/auto-price — রুল-ভিত্তিক অটো দাম (§৫.৫)
 *
 * শিডিউল: প্রতিদিন ২২:০০ UTC = ভোর ৪টা (ঢাকা) — vercel.json (Vercel Hobby-তে
 * সীমিত হলেও এই একবার চলে; চাইলে /admin/cron প্যানেলের ইউআরএল বাইরের ফ্রি ক্রনেও
 * বসানো যায়)।
 *
 * **রুল-ভিত্তিক, র‍্যান্ডম নয়** (স্পেকের কঠোর নিয়ম):
 *   ১. Product.priceRuleJson থাকলে সেটাই সত্য:
 *      { weekendBoostPct?: number, weekendDays?: number[] (0=রবি…৬=শনি),
 *        weekdayBoostPct?: number, dailyDropPct?: number }
 *   ২. না থাকলে ডিফল্ট: basePrice ফেরত (দৈনিক রিসেট) — বাজারের দোলা
 *      না থাকলে দাম স্থির থাকে।
 *   ৩. ফলাফল সবসময় floor/ceiling-এ clamp — কখনো সীমা লঙ্ঘন নয়।
 *   ৪. দাম বদলালে: PriceHistory (reason: RULE_WEEKEND / RULE_RESET / RULE_DAILY)
 *      + কমলে PriceWatch-এদের FCM (§৪.১ "দাম কমলে জানান")।
 *
 * সুরক্ষা (৩ পথ): Authorization: Bearer $CRON_SECRET (Vercel Cron) ·
 * ?key=$CRON_SECRET / x-cron-key (বাইরের সার্ভিস) · ERP অ্যাডমিন সেশন (প্যানেল)।
 * প্রতিটি রান AuditLog-এ CRON_RUN হিসেবে লগ হয়।
 */
import { prisma } from '@/lib/prisma'
import { fail, ok } from '@/lib/api'
import { newId } from '@/lib/id'
import { sendFcmToUser } from '@/lib/push/fcm'
import { assertCronAuth, cronForbiddenBody, recordCronRun } from '@/lib/cron/guard'
import type { Prisma } from '@/generated/prisma/client'


const JOB_ID = 'auto-price'

interface PriceRule {
  weekendBoostPct?: number
  weekendDays?: number[]
  weekdayBoostPct?: number
  dailyDropPct?: number
}


const PAGE_SELECT = { id: true, title: true, slug: true, basePrice: true, floorPrice: true, ceilingPrice: true, currentPrice: true, priceRuleJson: true } as const
type PageProduct = Prisma.ProductGetPayload<{ select: typeof PAGE_SELECT }>

/** এক পেজ পণ্য (cursor-পেজিনেশন) — টাইপ-এনোটেটেড, নইলে TS লুপ-ইনফারেন্সে আটকায় */
async function fetchProductPage(cursor?: string, take = 200): Promise<PageProduct[]> {
  return prisma.product.findMany({
    where: { isActive: true },
    select: PAGE_SELECT,
    take,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  })
}

async function runJob(req: Request): Promise<Response> {
  const startedAt = Date.now()
  try {
    const guard = await assertCronAuth(req)
    if (!guard.allowed) return cronForbiddenBody()

    // ঢাকার বার (UTC+6)
    const dhaka = new Date(Date.now() + 6 * 3600_000)
    const dow = dhaka.getUTCDay()

    // পেজিনেশন — আগে প্রথম ৫০০-ই প্রসেস হত, বাকি পণ্য নীরবে বাদ যেত
    // (সাইলেন্ট ট্রাঙ্কেশন — ক্যাটালগ বড় হলে ভুল দাম)। এখন cursor-পেজিনে সব পণ্য চলে।
    const PAGE = 200
    const MAX_PAGES = 25 // সেফটি-গার্ড — সর্বোচ্চ ৫০০০ পণ্য/রান (serverless টাইমআউট-বান্ধব)
    let changed = 0
    let dropped = 0
    let processed = 0
    let cursor: string | undefined = undefined
    for (let page = 0; page < MAX_PAGES; page++) {
    const products = await fetchProductPage(cursor, PAGE)
    if (products.length === 0) break
    cursor = products[products.length - 1].id

    for (const p of products) {
      const rule = (p.priceRuleJson ?? {}) as PriceRule
      const base = Number(p.basePrice)

      // ─── রুল হিসাব (নির্ধারিত, র‍্যান্ডম নয়) ───
      let target = base
      const weekendDays = rule.weekendDays ?? [5, 6] // শুক্র-শনি
      if (weekendDays.includes(dow) && rule.weekendBoostPct) {
        target = base * (1 + rule.weekendBoostPct / 100)
      } else if (rule.weekdayBoostPct) {
        target = base * (1 + rule.weekdayBoostPct / 100)
      }
      if (rule.dailyDropPct && dow === 0) {
        // রবিবার সাপ্তাহিক রিসেট-ড্রপ (ঐচ্ছিক রুল)
        target = base * (1 - rule.dailyDropPct / 100)
      }

      // floor/ceiling clamp — সীমা লঙ্ঘন অসম্ভব
      if (p.floorPrice != null) target = Math.max(target, Number(p.floorPrice))
      if (p.ceilingPrice != null) target = Math.min(target, Number(p.ceilingPrice))
      target = Math.round(target * 100) / 100

      if (target === Number(p.currentPrice)) continue

      const now = new Date()
      const reason = weekendDays.includes(dow) && rule.weekendBoostPct ? 'RULE_WEEKEND' : (rule.dailyDropPct && dow === 0 ? 'RULE_DAILY' : 'RULE_RESET')

      await prisma.$transaction(async (tx) => {
        await tx.product.update({
          where: { id: p.id },
          data: { currentPrice: target as unknown as Prisma.Decimal, updatedAt: now },
        })
        await tx.priceHistory.create({
          data: {
            id: newId(),
            productId: p.id,
            previousPrice: p.currentPrice,
            price: target as unknown as Prisma.Decimal,
            reason,
            changedAt: now,
          },
        })
      })
      changed++

      // দাম কমলে ওয়াচকারীদের জানান
      if (target < Number(p.currentPrice)) {
        dropped++
        const watches = await prisma.priceWatch.findMany({
          where: { productId: p.id, isActive: true, notifyOnDrop: true },
          select: { userId: true },
          take: 200,
        })
        for (const w of watches) {
          sendFcmToUser(w.userId, 'দাম কমেছে!', `${p.title} — আজ ৳${target}`, {
            deepLink: `/product/${p.slug}`,
            data: { type: 'PRICE_DROP', productId: p.id },
          }).catch(() => {})
        }
      }
    }

    processed += products.length
    if (products.length < PAGE) break
    }

    const durationMs = Date.now() - startedAt
    recordCronRun(JOB_ID, { processed, changed, dropped, dow, durationMs, via: guard.via })
    return ok({ job: JOB_ID, processed, changed, dropped, dow, durationMs, via: guard.via })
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
