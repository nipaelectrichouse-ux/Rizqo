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
  return new Date(t).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dhaka' })
}

/** ভবিষ্যতের সময় — "৩ ঘণ্টা বাকি" / "৫ দিন বাকি" / তারিখ। অফার/ডিল-শেষ দেখানোর জন্য।
 *  (আগে bnTime-ই দেখাত — ভবিষ্যতের তারিখে diff ঋণাত্মক → সবসময় 'এইমাত্র' দেখাত) */
export function bnEndsIn(iso: unknown): string {
  const t = Date.parse(String(iso ?? ''))
  if (Number.isNaN(t)) return ''
  const diff = t - Date.now()
  if (diff <= 0) return 'শেষ হয়েছে'
  const m = Math.floor(diff / 60_000)
  if (m < 60) return `${m.toLocaleString('bn-BD')} মিনিট বাকি`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h.toLocaleString('bn-BD')} ঘণ্টা বাকি`
  const d = Math.floor(h / 24)
  if (d < 7) return `${d.toLocaleString('bn-BD')} দিন বাকি`
  return new Date(t).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dhaka' })
}

/** "X বিক্রি" — Daraz-স্টাইল সোশ্যাল প্রুফ */
export function soldLabel(count: number): string | null {
  if (count <= 0) return null
  if (count >= 1000) return `${(count / 1000).toLocaleString('bn-BD', { maximumFractionDigits: 1 })}হা বিক্রি`
  return `${count.toLocaleString('bn-BD')} বিক্রি`
}

/** অর্ডার স্ট্যাটাস বাংলা + রং — এক-জায়গা (admin/rider/customer সবাই এটাই ইমপোর্ট করে) */
export const STATUS_BN: Record<string, string> = {
  PENDING: 'অপেক্ষমাণ', CONFIRMED: 'নিশ্চিত', PACKING: 'প্যাক হচ্ছে', READY: 'প্রস্তুত',
  ASSIGNED: 'রাইডার নিয়োগ', PICKED_UP: 'নেওয়া হয়েছে', ON_THE_WAY: 'পথে আছে',
  DELIVERED: 'ডেলিভারি সম্পন্ন', FAILED: 'ডেলিভারি ব্যর্থ', CANCELLED: 'বাতিল', RETURNED: 'রিটার্ন',
}
/** প্রথম-চোখে আলাদা করা যায় — নতুন(হলুদ) প্রক্রিয়া(নীল/বেগুনি) সম্পন্ন(সবুজ) ব্যর্থ/বাতিল(লাল) রিটার্ন(কমলা) */
export const STATUS_CLS: Record<string, string> = {
  PENDING: 'bg-amber-100 text-amber-800 ring-1 ring-amber-200',
  CONFIRMED: 'bg-teal-100 text-teal-800 ring-1 ring-teal-200',
  PACKING: 'bg-purple-100 text-purple-800 ring-1 ring-purple-200',
  READY: 'bg-cyan-100 text-cyan-800 ring-1 ring-cyan-200',
  ASSIGNED: 'bg-indigo-100 text-indigo-800 ring-1 ring-indigo-200',
  PICKED_UP: 'bg-blue-100 text-blue-800 ring-1 ring-blue-200',
  ON_THE_WAY: 'bg-sky-100 text-sky-800 ring-1 ring-sky-200',
  DELIVERED: 'bg-green-100 text-green-800 ring-1 ring-green-200',
  FAILED: 'bg-red-100 text-red-800 ring-1 ring-red-200',
  // বাতিল ≠ ব্যর্থ — আগে দুটোর রঙ এক ছিল, এক নজরে আলাদা করা যেত না
  CANCELLED: 'bg-stone-200 text-stone-700 ring-1 ring-stone-300',
  RETURNED: 'bg-orange-100 text-orange-800 ring-1 ring-orange-200',
}
/** স্ট্যাটাস গ্রুপ — ERP/রাইডারে দ্রুত বোঝার জন্য (নতুন / প্রক্রিয়াধীন / সম্পন্ন / রিটার্ন-ব্যর্থ) */
export function statusGroup(st: string): 'new' | 'processing' | 'done' | 'bad' {
  if (st === 'PENDING') return 'new'
  if (st === 'DELIVERED') return 'done'
  if (st === 'CANCELLED' || st === 'RETURNED' || st === 'FAILED') return 'bad'
  return 'processing'
}
export const TXN_BN: Record<string, string> = {
  WELCOME_GIFT: 'স্বাগত উপহার (টোকেন)', REFERRAL_BONUS: 'রেফারেল বোনাস (টোকেন)', SAVINGS_REWARD: 'সাশ্রয় পুরস্কার',
  ORDER_PAYMENT: 'অর্ডার পেমেন্ট', REFUND: 'রিফান্ড', ADJUSTMENT: 'সমন্বয়',
  EARN: 'টোকেন অর্জিত', REDEEM: 'টোকেন বদল', ADJUST: 'টোকেন সমন্বয়',
}

/** পেমেন্ট মেথড বাংলা — ইংরেজি enum ('COD') সরাসরি দেখানো হয় না */
export const PAYMENT_BN: Record<string, string> = {
  COD: 'ক্যাশ অন ডেলিভারি', WALLET: 'রিজকো ওয়ালেট', DUE: 'বাকি (পুরনো অর্ডার)',
}
export function payBn(v: unknown): string {
  const s = String(v ?? '')
  return PAYMENT_BN[s] ?? s
}

/** রোল বাংলা — ERP/হেডারে 'super_admin' ইত্যাদি ইংরেজি দেখায় না */
export const ROLE_BN: Record<string, string> = {
  customer: 'কাস্টমার', rider: 'রাইডার', staff_sales: 'সেলস স্টাফ',
  staff_warehouse: 'ওয়্যারহাউস স্টাফ', manager: 'ম্যানেজার', admin: 'অ্যাডমিন', super_admin: 'সুপার অ্যাডমিন',
}
export function roleBn(v: unknown): string {
  const s = String(v ?? '')
  return ROLE_BN[s] ?? s
}

/** কাস্টমার-ফেসিং অ্যাক্টর লেবেল — অর্ডার-টাইমলাইনে 'super_admin'/'staff_sales'
 *  কাঁচা রোল দেখায় না; সব স্টাফ-সাইড রোল এক পরিচিত নামে: 'রিজকো স্টাফ' */
export function actorBn(v: unknown): string {
  const s = String(v ?? '').trim()
  if (!s) return ''
  if (s === 'customer') return 'কাস্টমার'
  if (s === 'rider') return 'রাইডার'
  return 'রিজকো স্টাফ'
}

/** ডেলিভারি গ্রুপ বাংলা */
export const DELIVERY_GROUP_BN: Record<string, string> = {
  FOOD: 'ফুড', HEAVY: 'ভারী', FRAGILE: 'ভঙ্গুর', REGULAR: 'সাধারণ',
}
export function deliveryGroupBn(v: unknown): string {
  const s = String(v ?? '')
  return DELIVERY_GROUP_BN[s] ?? s
}

/** ব্যানার পজিশন বাংলা */
export const BANNER_POSITION_BN: Record<string, string> = {
  HERO: 'হোম স্লাইডার', STRIP: 'স্ট্রিপ', MID: 'হোম মিড', FOOTER: 'ফুটার', SIDEBAR: 'সাইডবার',
}
export function bannerPositionBn(v: unknown): string {
  const s = String(v ?? '')
  return BANNER_POSITION_BN[s] ?? s
}

/** টোকেন-দাম — "১৪,৮০০ টোকেন" (রিজকো টোকেন-অনলি পণ্যে টাকা লুকায়) */
export function tokenAmt(n: unknown): string {
  const v = Math.ceil(Number(n ?? 0))
  if (!Number.isFinite(v)) return '০ টোকেন'
  return `${v.toLocaleString('bn-BD')} টোকেন`
}

/** ডিল-দাম — PERCENT: ভিত্তি × (১ − ভি/১০০); FLAT: ভিত্তি − ফ্ল্যাট ৳ (সর্বনিম্ন ০)
 *  ক্লায়েন্ট+সার্ভার দুটোতেই একই হিসাব — deals.ts re-export করে */
export function dealUnitPrice(baseTk: number, d: { discountType: string; discountValue: number }): number {
  const base = Math.max(0, Number(baseTk) || 0)
  const v = Math.max(0, Number(d.discountValue) || 0)
  if (d.discountType === 'PERCENT') return Math.round(base * (100 - Math.min(100, v))) / 100
  if (d.discountType === 'FLAT') return Math.max(0, Math.round((base - v) * 100) / 100)
  return base
}

/** টোকেন দাম — ১ টাকা = rate টোকেন (growth.points.pointsPerTaka), উপরের দিকে রাউন্ড */
export function tokensForTk(priceTk: number, rate: number): number {
  return Math.ceil((Math.max(0, Number(priceTk) || 0)) * Math.max(1, rate))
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
