'use client'

/**
 * রিজকো — কুপন-স্ট্রিপ (Daraz-স্টাইল "কুপন সংগ্রহ করুন — আরও সাশ্রয় করুন!")
 *
 * চালু পাবলিক কুপন কার্ড — ট্যাপ করলেই কোড কপি হয় (ক্লিপবোর্ড + টোস্ট), চেকআউটে
 * 'কুপন কোড' বক্সে বসিয়ে দিলেই ছাড়। "Collect All" সব কোড এক ট্যাপে কপি করে।
 * সার্ভার-কম্পোনেন্ট হোম থেকে ক্যাশড ডাটা প্রপ-ইন আসে — নিজে কোনো কুয়েরি নেই (ফাস্ট)।
 */
import { toast } from '@/components/shop/Toast'
import { bnNum, taka } from '@/lib/format'

export interface PublicCoupon {
  code: string
  type: 'PERCENT' | 'FLAT' | 'FREE_DELIVERY'
  value: number
  minOrder: number
  maxDiscount: number | null
}

export function CouponStrip({ coupons }: { coupons: PublicCoupon[] }) {
  if (!coupons.length) return null

  const copy = async (codes: string[]): Promise<void> => {
    try {
      await navigator.clipboard.writeText(codes.join(', '))
      toast(codes.length > 1 ? `${codes.length}টি কুপন-কোড কপি হয়েছে — চেকআউটে বসান 🎉` : `কুপন-কোড '${codes[0]}' কপি হয়েছে — চেকআউটে বসান 🎉`)
      navigator.vibrate?.(15)
    } catch {
      toast('কপি ব্যর্থ — কোডটি মুখস্থ নিন', 'err')
    }
  }

  const headline = (c: PublicCoupon): string => {
    if (c.type === 'FREE_DELIVERY') return '🚚 ফ্রি ডেলিভারি'
    if (c.type === 'FLAT') return `${taka(c.value)} ছাড়`
    return `${bnNum(c.value)}% ছাড়${c.maxDiscount != null ? ` (সর্বোচ্চ ${taka(c.maxDiscount)})` : ''}`
  }

  return (
    <section className="overflow-hidden rounded-xl border border-rose-200 bg-white shadow-sm">
      <div className="flex items-center justify-between bg-gradient-to-r from-rose-600 to-red-500 px-4 py-2.5">
        <h2 className="text-sm font-extrabold text-white">🎟️ কুপন সংগ্রহ করুন — আরও সাশ্রয় করুন!</h2>
        {coupons.length > 1 && (
          <button
            onClick={() => void copy(coupons.map((c) => c.code))}
            className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-50"
          >
            সব কুপন কপি
          </button>
        )}
      </div>
      {/* অনুভূমিক স্ক্রল — মোবাইলে বাঁকানো-আঙুলেই সব কুপন দেখা যায় (Daraz-স্টাইল) */}
      <div className="flex snap-x snap-mandatory gap-2.5 overflow-x-auto p-3">
        {coupons.map((c) => (
          <button
            key={c.code}
            onClick={() => void copy([c.code])}
            className="w-40 flex-none snap-start rounded-xl border border-dashed border-rose-300 bg-rose-50/60 p-3 text-left transition hover:border-rose-400 hover:bg-rose-50"
          >
            <p className="text-base font-extrabold text-rose-600">{headline(c)}</p>
            <p className="mt-0.5 text-[11px] font-semibold text-neutral-500">
              {c.minOrder > 0 ? `${taka(c.minOrder)}+ অর্ডারে` : 'যেকোনো অর্ডারে'}
            </p>
            <div className="mt-2 flex items-center justify-between gap-1">
              <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-neutral-700 ring-1 ring-rose-200">{c.code}</code>
              <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">কপি</span>
            </div>
          </button>
        ))}
      </div>
    </section>
  )
}
