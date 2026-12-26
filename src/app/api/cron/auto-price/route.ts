/**
 * রিজকো — POST /api/cron/auto-price — রুল-ভিত্তিক অটো দাম (§৫.৫)
 *
 * Vercel Cron: প্রতিদিন ২২:০০ UTC = ভোর ৪টা (ঢাকা)।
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
 * সুরক্ষা: Authorization: Bearer $CRON_SECRET
 */
import { prisma } from '@/lib/prisma'
import { fail, ok } from '@/lib/api'
import { newId } from '@/lib/id'
import { sendFcmToUser } from '@/lib/push/fcm'
import type { Prisma } from '@/generated/prisma/client'

interface PriceRule {
  weekendBoostPct?: number
  weekendDays?: number[]
  weekdayBoostPct?: number
  dailyDropPct?: number
}

export async function POST(req: Request): Promise<Response> {
  try {
    const secret = process.env.CRON_SECRET
    const auth = req.headers.get('authorization')
    if (secret && auth !== `Bearer ${secret}`) {
      return Response.json({ ok: false, error: { code: 'FORBIDDEN', message: 'ক্রন সিক্রেট মেলেনি' } }, { status: 403 })
    }

    // ঢাকার বার (UTC+6)
    const dhaka = new Date(Date.now() + 6 * 3600_000)
    const dow = dhaka.getUTCDay()

    const products = await prisma.product.findMany({
      where: { isActive: true },
      select: { id: true, title: true, slug: true, basePrice: true, floorPrice: true, ceilingPrice: true, currentPrice: true, priceRuleJson: true },
      take: 500,
    })

    let changed = 0
    let dropped = 0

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

    return ok({ processed: products.length, changed, dropped, dow })
  } catch (e) {
    return fail(e)
  }
}
