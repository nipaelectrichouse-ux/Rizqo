/**
 * রিজকো — ফরম্যাটিং হেল্পার (ক্লায়েন্ট + সার্ভার দুটোতেই নিরাপদ)
 */

/** ৳ টাকা — বাংলা সংখ্যায় */
export function taka(n: unknown): string {
  const v = Number(n ?? 0)
  if (!Number.isFinite(v)) return '৳০'
  return `৳${v.toLocaleString('bn-BD')}`
}

/** ইংরেজি সংখ্যা → বাংলা সংখ্যা */
export function bnNum(n: number | string): string {
  return String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)])
}

/** আপেক্ষিক সময় — "৩ মিনিট আগে" */
export function bnTime(iso: unknown): string {
  const t = Date.parse(String(iso ?? ''))
  if (Number.isNaN(t)) return ''
  const diff = Date.now() - t
  const m = Math.floor(diff / 60_000)
  if (m < 1) return 'এইমাত্র'
  if (m < 60) return `${m.toLocaleString('bn-BD')} মিনিট আগে`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h.toLocaleString('bn-BD')} ঘণ্টা আগে`
  return new Date(t).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** "X বিক্রি" — Daraz-স্টাইল সোশ্যাল প্রুফ */
export function soldLabel(count: number): string | null {
  if (count <= 0) return null
  if (count >= 1000) return `${(count / 1000).toLocaleString('bn-BD', { maximumFractionDigits: 1 })}হা বিক্রি`
  return `${count.toLocaleString('bn-BD')} বিক্রি`
}

/** অর্ডার স্ট্যাটাস বাংলা + রং */
export const STATUS_BN: Record<string, string> = {
  PENDING: 'অপেক্ষমাণ', CONFIRMED: 'নিশ্চিত', PACKING: 'প্যাক হচ্ছে', READY: 'প্রস্তুত',
  ASSIGNED: 'রাইডার নিয়োগ', PICKED_UP: 'নেওয়া হয়েছে', ON_THE_WAY: 'পথে আছে',
  DELIVERED: 'ডেলিভারি সম্পন্ন', CANCELLED: 'বাতিল', RETURNED: 'রিটার্ন',
}
export const STATUS_CLS: Record<string, string> = {
  ASSIGNED: 'bg-indigo-100 text-indigo-700', PACKING: 'bg-purple-100 text-purple-700',
  READY: 'bg-cyan-100 text-cyan-700', PICKED_UP: 'bg-blue-100 text-blue-700',
  DELIVERED: 'bg-green-100 text-green-700', CANCELLED: 'bg-red-100 text-red-700',
  RETURNED: 'bg-orange-100 text-orange-700', ON_THE_WAY: 'bg-blue-100 text-blue-700',
  PENDING: 'bg-amber-100 text-amber-700', CONFIRMED: 'bg-teal-100 text-teal-700',
}
export const TXN_BN: Record<string, string> = {
  WELCOME_GIFT: 'স্বাগত উপহার', REFERRAL_BONUS: 'রেফারেল বোনাস', SAVINGS_REWARD: 'সাশ্রয় পুরস্কার',
  ORDER_PAYMENT: 'অর্ডার পেমেন্ট', REFUND: 'রিফান্ড', ADJUSTMENT: 'সমন্বয়',
}

export const CAT_COLORS = [
  'from-teal-500 to-emerald-400', 'from-amber-500 to-orange-400', 'from-rose-500 to-pink-400',
  'from-indigo-500 to-blue-400', 'from-violet-500 to-purple-400', 'from-sky-500 to-cyan-400',
  'from-orange-500 to-red-400', 'from-emerald-500 to-green-400',
]

export function catColorOf(idOrSlug: string): string {
  let h = 0
  for (let i = 0; i < idOrSlug.length; i++) h = (h * 31 + idOrSlug.charCodeAt(i)) | 0
  return CAT_COLORS[Math.abs(h) % CAT_COLORS.length]
}
