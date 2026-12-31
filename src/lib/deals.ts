/**
 * রিজকো — ফ্ল্যাশ ডিল ইঞ্জিন (অ্যাডমিন 'ফ্ল্যাশ ডিল' ট্যাবের সার্ভার-সাইড)
 *
 * ক্যাম্পেইন = FlashDeal (টাইটেল/সাবটাইটেল/নোট/গিফট/মেসেজ + PERCENT|FLAT ছাড় +
 * ফ্রি-ডেলিভারি + টোকেন-অনলি + startsAt/endsAt কাউন্টডাউন)। অফার শুধু
 * FlashDealItem-এ নির্বাচিত পণ্যেই প্রযোজ্য — এক পণ্য একসাথে একাধিক ডিলে
 * থাকলে সবচেয়ে সাম্প্রতিক আপডেট হওয়া ডিল জেতে।
 */
import { prisma } from './prisma'

export type DiscountType = 'PERCENT' | 'FLAT'

// বিশুদ্ধ হিসাব-হেল্পার এক জায়গায় (format.ts) — ক্লায়েন্ট-সাইডও একই ইমপোর্ট ব্যবহার করে
export { dealUnitPrice, tokensForTk } from './format'

export interface DealInfo {
  id: string
  title: string
  subtitle: string | null
  note: string | null
  gift: string | null
  message: string | null
  discountType: DiscountType
  discountValue: number
  freeDelivery: boolean
  tokenOnly: boolean
  startsAt: string | null
  endsAt: string | null
}

/** এখন ডিলটা চালু কি না — isActive + সময়-জানালা */
export function dealAppliesNow(
  d: { isActive: boolean; startsAt: Date | null; endsAt: Date | null },
  now = new Date(),
): boolean {
  if (!d.isActive) return false
  const t = now.getTime()
  if (d.startsAt && d.startsAt.getTime() > t) return false
  if (d.endsAt && d.endsAt.getTime() < t) return false
  return true
}

/**
 * চালু ডিলগুলোর পণ্য-ম্যাপ — এক কুয়েরিতে সব ডিল + আইটেম।
 * ক্যাশেবল কলাররা (catalog.ts) নিজের cacheTag-এ ক্যাশ করে।
 */
export async function activeDealMap(now = new Date()): Promise<Map<string, DealInfo>> {
  const deals = await prisma.flashDeal.findMany({
    where: { isActive: true },
    include: { items: { select: { productId: true } } },
  })
  const map = new Map<string, DealInfo>()
  // সাম্প্রতিক আপডেট-সর্ট — এক পণ্যে একাধিক ডিল হলে শেষ এডিট করা ডিল জেতে
  const sorted = deals.filter((d) => dealAppliesNow(d, now)).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
  for (const d of sorted) {
    const info: DealInfo = {
      id: d.id,
      title: d.title,
      subtitle: d.subtitle,
      note: d.note,
      gift: d.gift,
      message: d.message,
      discountType: d.discountType === 'FLAT' ? 'FLAT' : 'PERCENT',
      discountValue: Number(d.discountValue),
      freeDelivery: d.freeDelivery,
      tokenOnly: d.tokenOnly,
      startsAt: d.startsAt?.toISOString() ?? null,
      endsAt: d.endsAt?.toISOString() ?? null,
    }
    for (const it of d.items) if (!map.has(it.productId)) map.set(it.productId, info)
  }
  return map
}

/**
 * ফর্ম-ভিত্তিক ডুয়াল ম্যাপ — টাকা-ডিল ও টোকেন-ডিল আলদা। অর্ডার-হুক ক্লায়েন্টের
 * চাওয়া ফর্মের ডিল নেয় (স্টোরফ্রন্ট সেকশনে যে-দাম দেখায় সেটাই বিল হয়)।
 * এক পণ্য দুই ফর্মের ডিলেই থাকলে দুই ম্যাপেই সবচেয়ে সাম্প্রতিক ডিলটা জেতে।
 */
export async function activeDealMapsByForm(
  now = new Date(),
): Promise<{ money: Map<string, DealInfo>; token: Map<string, DealInfo> }> {
  const deals = await prisma.flashDeal.findMany({
    where: { isActive: true },
    include: { items: { select: { productId: true } } },
  })
  const money = new Map<string, DealInfo>()
  const token = new Map<string, DealInfo>()
  const sorted = deals.filter((d) => dealAppliesNow(d, now)).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
  for (const d of sorted) {
    const info: DealInfo = {
      id: d.id,
      title: d.title,
      subtitle: d.subtitle,
      note: d.note,
      gift: d.gift,
      message: d.message,
      discountType: d.discountType === 'FLAT' ? 'FLAT' : 'PERCENT',
      discountValue: Number(d.discountValue),
      freeDelivery: d.freeDelivery,
      tokenOnly: d.tokenOnly,
      startsAt: d.startsAt?.toISOString() ?? null,
      endsAt: d.endsAt?.toISOString() ?? null,
    }
    for (const it of d.items) {
      if (d.tokenOnly) {
        if (!token.has(it.productId)) token.set(it.productId, info)
      } else if (!money.has(it.productId)) {
        money.set(it.productId, info)
      }
    }
  }
  return { money, token }
}
