/**
 * রিজকো — /api/deals/active — চালু ফ্ল্যাশ-ডিলের পণ্য-তালিকা
 *
 * ক্লায়েন্ট (চেকআউট/কার্ট) কার্টের স্টেল ক্লোন-লাইন ধরতে এটি ব্যবহার করে:
 * টোকেন-লাইন কার্টে আছে কিন্তু পণ্যটির টোকেন-ডিল শেষ → আগেই সতর্ক করা যায়,
 * শেষ মুহূর্তের সার্ভার-রিজেক্ট না খেতে হয়। সিঙ্ক-রেজিস্ট্রিতে ডিল নেই (ডিল-টেবিল
 * ক্লায়েন্টে সিঙ্ক হয় না), তাই সরাসরি ছোট JSON-এন্ডপয়েন্ট।
 *
 * ULTRA-FAST: ডিল-ম্যাপ ক্যাশড (tag 'home-data' — অ্যাডমিন ডিল বদলালে revalidateCatalog
 * সাথে সাথে ফ্রেশ করে); চেকআউট মাউন্টে প্রতিবার TiDB-ঘুরে-আসা বন্ধ।
 */
import { cacheLife, cacheTag } from 'next/cache'
import { NextResponse } from 'next/server'
import { activeDealMapsByForm } from '@/lib/deals'

interface TokenDealLite { productId: string; dealId: string; endsAt: string | null }

async function tokenDealsCached(): Promise<TokenDealLite[]> {
  'use cache'
  cacheTag('home-data')
  cacheLife({ stale: 30, revalidate: 60, expire: 300 })
  const { token } = await activeDealMapsByForm()
  // শুধু টোকেন-ডিলের পণ্যগুলো দরকার — স্টেল ক্লোন-লাইন শনাক্তকরণের জন্য
  return [...token.entries()].map(([productId, d]) => ({ productId, dealId: d.id, endsAt: d.endsAt }))
}

export async function GET() {
  try {
    const tokenDeals = await tokenDealsCached()
    return NextResponse.json({ ok: true, tokenDeals })
  } catch {
    return NextResponse.json({ ok: true, tokenDeals: [] })
  }
}
