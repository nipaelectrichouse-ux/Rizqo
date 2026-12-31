/**
 * রিজকো — /api/deals/active (পাবলিক, ক্যাশ-নেই) — চালু ফ্ল্যাশ-ডিলের পণ্য-তালিকা
 *
 * ক্লায়েন্ট (চেকআউট/কার্ট) কার্টের স্টেল ক্লোন-লাইন ধরতে এটি ব্যবহার করে:
 * টোকেন-লাইন কার্টে আছে কিন্তু পণ্যটির টোকেন-ডিল শেষ → আগেই সতর্ক করা যায়,
 * শেষ মুহূর্তের সার্ভার-রিজেক্ট না খেতে হয়। সিঙ্ক-রেজিস্ট্রিতে ডিল নেই (ডিল-টেবিল
 * ক্লায়েন্টে সিঙ্ক হয় না), তাই সরাসরি ছোট JSON-এন্ডপয়েন্ট।
 */
import { NextResponse } from 'next/server'
import { activeDealMapsByForm } from '@/lib/deals'

export async function GET() {
  try {
    const { token } = await activeDealMapsByForm()
    // শুধু টোকেন-ডিলের পণ্যগুলো দরকার — স্টেল ক্লোন-লাইন শনাক্তকরণের জন্য
    const tokenDeals = [...token.entries()].map(([productId, d]) => ({
      productId,
      dealId: d.id,
      endsAt: d.endsAt,
    }))
    return NextResponse.json({ ok: true, tokenDeals })
  } catch {
    return NextResponse.json({ ok: true, tokenDeals: [] })
  }
}
