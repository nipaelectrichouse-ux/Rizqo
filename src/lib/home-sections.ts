/**
 * রিজকো — হোম-সেকশন ইঞ্জিন: টাইপ + ডিফল্ট + স্যানিটাইজার (ক্লায়েন্ট-সেফ)
 *
 * হোম পেজ এখন কনফিগ-চালিত — ERP 'হোম বিল্ডার' ট্যাব থেকে:
 *  - আনলিমিটেড কাস্টম সেকশন (পণ্য/ব্যানার/ডিল-শোকেস)
 *  - ড্র্যাগ-অ্যান্ড-ড্রপ/আপ-ডাউন দিয়ে ক্রম বদল
 *  - প্রতি সেকশনে অন/অফ + ভ্যারিয়েন্ট (গ্রিড/রো/স্পটলাইট/লিস্ট/স্লাইডার…)
 *  - পণ্য-সোর্স: ম্যানুয়াল পণ্য / নির্দিষ্ট ডিল / ১-১০+ ক্যাটাগরি মিক্স /
 *    র‍্যান্ডম ক্যাটাগরি / র‍্যান্ডম ডিল / বেস্ট-সেলার / নতুন / ছাড়
 *
 * স্টোরেজ: GrowthSetting key 'homeSections' (value = { sections: [...] })।
 * সার্ভার-পাঠ/সেভ: src/lib/home-sections-server.ts — এই ফাইলে prisma ইমপোর্ট নেই
 * (অ্যাডমিন-ক্লায়েন্ট টাইপ+ডিফল্ট নেয় — বান্ডলে সার্ভার-কোড ঢোকে না)।
 */

export type DealShowcaseLayout = 'featured' | 'stacked' | 'tabs'
export type ProductSectionLayout = 'grid' | 'row' | 'spotlight' | 'list'
export type BannerSectionLayout = 'slider' | 'grid' | 'single'

/** পণ্য-সোর্স মোড — যেখান থেকে সেকশনের পণ্য আসবে */
export type ProductSourceMode =
  | 'manual' // অ্যাডমিন-নির্বাচিত নির্দিষ্ট পণ্য
  | 'deal' // নির্দিষ্ট চালু ডিলের পণ্য (ডিল-ফর্ম: টোকেন-ডিল হলে টোকেন-দাম)
  | 'categories' // ১-২০ ক্যাটাগরির পণ্য মিক্স (বেশি-বিক্রি আগে)
  | 'randomCategories' // নির্বাচিত ক্যাটাগরি থেকে র‍্যান্ডম পণ্য
  | 'randomDeals' // চালু সব ডিল থেকে র‍্যান্ডম পণ্য
  | 'bestSellers' // বেশি-বিক্রি
  | 'newArrivals' // নতুন
  | 'discount' // সবচেয়ে বেশি ছাড়

export const SOURCE_MODE_BN: Record<ProductSourceMode, string> = {
  manual: 'আমার বাছাই করা পণ্য',
  deal: 'নির্দিষ্ট ডিলের পণ্য',
  categories: 'ক্যাটাগরির পণ্য (মিক্স)',
  randomCategories: 'র‍্যান্ডম ক্যাটাগরি-পণ্য',
  randomDeals: 'র‍্যান্ডম ডিল-পণ্য',
  bestSellers: 'বেস্ট সেলার',
  newArrivals: 'নতুন এসেছে',
  discount: 'সবচেয়ে বেশি ছাড়',
}

export interface SectionBanner {
  image: string // ImgBB ফুল-URL
  link: string // প্রোডাক্ট/ক্যাটাগরি/অন্য পেজ লিংক (খালি = লিংক-নেই)
  title: string // alt/ক্যাপশন
}

interface SectionBase {
  id: string
  enabled: boolean
  title: string
  subtitle: string
}

export type HomeSection =
  | (SectionBase & { type: 'deal-showcase'; layout: DealShowcaseLayout; limitPerDeal: number })
  | (SectionBase & {
      type: 'products'
      layout: ProductSectionLayout
      limit: number
      sourceMode: ProductSourceMode
      productIds: string[]
      dealId: string
      categorySlugs: string[]
    })
  | (SectionBase & { type: 'banners'; layout: BannerSectionLayout; intervalSec: number; banners: SectionBanner[] })
  // বিল্ট-ইন সেকশন — আগের হোম-পেজের ব্লকগুলো এখন টগল/রি-অর্ডারযোগ্য
  | (SectionBase & { type: 'hero' })
  | (SectionBase & { type: 'service-strip' })
  | (SectionBase & { type: 'quick-links' })
  | (SectionBase & { type: 'banner-hero' })
  | (SectionBase & { type: 'free-delivery' })
  | (SectionBase & { type: 'categories' })
  | (SectionBase & { type: 'coupons' })
  | (SectionBase & { type: 'best-sellers' })
  | (SectionBase & { type: 'new-arrivals' })
  | (SectionBase & { type: 'recently-viewed' })
  | (SectionBase & { type: 'token-club' })
  | (SectionBase & { type: 'trust-badges' })
  | (SectionBase & { type: 'testimonials' })

export type HomeSectionType = HomeSection['type']

/** বিল্ট-ইন টাইপ (ডিলিট/অ্যাড করা যায় না, শুধু টগল/ক্রম) — কাস্টম: deal-showcase/products/banners */
export const CUSTOM_SECTION_TYPES: HomeSectionType[] = ['deal-showcase', 'products', 'banners']

export const SECTION_TYPE_BN: Record<HomeSectionType, { label: string; icon: string; hint: string }> = {
  hero: { label: 'ট্যাগলাইন + সোশ্যাল প্রুফ', icon: '🟢', hint: 'উপরের সবুজ-পটি — স্লোগান + গ্রাহক/অর্ডার গোনা' },
  'service-strip': { label: 'সার্ভিস স্ট্রিপ', icon: '🛡️', hint: 'নিরাপদ পেমেন্ট · দ্রুত ডেলিভারি · পাইকারি দাম' },
  'quick-links': { label: 'কুইক-চিপ জাম্পার', icon: '🔗', hint: 'ফ্ল্যাশ/কুপন/শপ/টোকেন-ক্লাব চিপ' },
  'banner-hero': { label: 'মেইন ব্যানার + সাইড কার্ড', icon: '🖼️', hint: 'ব্যানার-ট্যাব থেকে আসা স্লাইডার + ফ্ল্যাশ/রেফারেল কার্ড' },
  'free-delivery': { label: 'ফ্রি-ডেলিভারি স্ট্রিপ', icon: '🚚', hint: 'X টাকা বা X টোকেনে ফ্রি ডেলিভারি' },
  'deal-showcase': { label: 'ডিল শোকেস (লাইভ ডিল)', icon: '⚡', hint: '/flash-sale-স্টাইল — চলমান সব ডিল কাউন্টডাউনসহ' },
  categories: { label: 'শপ (ক্যাটাগরি গ্রিড)', icon: '🗂️', hint: 'ক্যাটাগরি টাইল-গ্রিড' },
  coupons: { label: 'কুপন স্ট্রিপ', icon: '🎟️', hint: 'কুপন-সংগ্রহ স্ট্রিপ' },
  'best-sellers': { label: 'বেস্ট সেলার', icon: '🏆', hint: 'বেশি-বিক্রি পণ্য' },
  'new-arrivals': { label: 'নতুন এসেছে', icon: '🆕', hint: 'সদ্য-যোগ পণ্য' },
  'recently-viewed': { label: 'সম্প্রতি দেখা', icon: '👁️', hint: 'ইউজারের লোকাল হিস্টোরি' },
  'token-club': { label: 'টোকেন ক্লাব', icon: '🎟', hint: 'লয়ালটি-শিক্ষা কার্ড' },
  'trust-badges': { label: 'ট্রাস্ট ব্যাজ', icon: '✅', hint: 'গ্রোথ-ট্যাবের ব্যাজ-গ্রিড' },
  testimonials: { label: 'ক্রেতা-রিভিউ', icon: '💬', hint: '৪★+ রিভিউ ক্যারোসেল' },
  products: { label: 'কাস্টম পণ্য সেকশন', icon: '🛍️', hint: 'যেকোনো সোর্সের পণ্য — গ্রিড/রো/স্পটলাইট/লিস্ট' },
  banners: { label: 'কাস্টম ব্যানার সেকশন', icon: '📣', hint: '১-৩০ ব্যানার অটো-স্লাইড/গ্রিড' },
}

// ডিফল্ট হোম-অর্ডার — আগের হার্ডকোড লেআউট = এই কনফিগ (ব্যাক-কম্প্যাটিবল)
export const HOME_SECTIONS_DEFAULTS: HomeSection[] = [
  { id: 'hero', type: 'hero', enabled: true, title: '', subtitle: '' },
  { id: 'service-strip', type: 'service-strip', enabled: true, title: '', subtitle: '' },
  { id: 'quick-links', type: 'quick-links', enabled: true, title: '', subtitle: '' },
  { id: 'banner-hero', type: 'banner-hero', enabled: true, title: '', subtitle: '' },
  { id: 'free-delivery', type: 'free-delivery', enabled: true, title: '', subtitle: '' },
  {
    id: 'deal-showcase',
    type: 'deal-showcase',
    enabled: true,
    title: '⚡ লাইভ ডিল — এখন চলছে',
    subtitle: 'সীমিত সময়ের সেরা ছাড় — শেষ হওয়ার আগেই নিন',
    layout: 'featured',
    limitPerDeal: 12,
  },
  { id: 'categories', type: 'categories', enabled: true, title: 'শপ অনুযায়ী কিনুন', subtitle: '' },
  { id: 'coupons', type: 'coupons', enabled: true, title: '', subtitle: '' },
  { id: 'best-sellers', type: 'best-sellers', enabled: true, title: '', subtitle: '' },
  { id: 'new-arrivals', type: 'new-arrivals', enabled: true, title: '', subtitle: '' },
  { id: 'recently-viewed', type: 'recently-viewed', enabled: true, title: '', subtitle: '' },
  { id: 'token-club', type: 'token-club', enabled: true, title: '', subtitle: '' },
  { id: 'trust-badges', type: 'trust-badges', enabled: true, title: '', subtitle: '' },
  { id: 'testimonials', type: 'testimonials', enabled: true, title: 'ক্রেতারা যা বলছেন', subtitle: '' },
]

const VALID_TYPES = new Set<string>(Object.keys(SECTION_TYPE_BN))
const VALID_SOURCE = new Set<string>(Object.keys(SOURCE_MODE_BN))

function clampInt(v: unknown, min: number, max: number, def: number): number {
  const n = Math.trunc(Number(v))
  if (!Number.isFinite(n)) return def
  return Math.max(min, Math.min(max, n))
}

function str(v: unknown, max: number, def = ''): string {
  const s = String(v ?? def).slice(0, max)
  return s
}

function httpUrl(v: unknown): string {
  const s = String(v ?? '').trim()
  return /^https:\/\/[^\s']+$/i.test(s) ? s.slice(0, 500) : ''
}

function idOf(o: Record<string, unknown>, i: number): string {
  const s = typeof o.id === 'string' ? o.id.trim().slice(0, 40) : ''
  return s || `sec-${i + 1}-${Math.random().toString(36).slice(2, 8)}`
}

/** সেভ-আগে হালকা স্যানিটাইজ — ভাঙা রো বাদ, ফিল্ড-ক্যাপ, ডিফল্ট */
export function sanitizeHomeSections(raw: unknown): HomeSection[] {
  if (!Array.isArray(raw)) return [...HOME_SECTIONS_DEFAULTS]
  const out: HomeSection[] = []
  for (const item of raw.slice(0, 40)) {
    const o = (item ?? {}) as Record<string, unknown>
    const type = String(o.type ?? '')
    if (!VALID_TYPES.has(type)) continue
    const base: SectionBase = {
      id: idOf(o, out.length),
      enabled: o.enabled !== false,
      title: str(o.title, 80),
      subtitle: str(o.subtitle, 160),
    }
    switch (type) {
      case 'deal-showcase':
        out.push({
          ...base,
          type,
          layout: o.layout === 'stacked' || o.layout === 'tabs' ? (o.layout as DealShowcaseLayout) : 'featured',
          limitPerDeal: clampInt(o.limitPerDeal, 3, 24, 12),
        })
        break
      case 'products':
        out.push({
          ...base,
          type,
          layout: ['grid', 'row', 'spotlight', 'list'].includes(String(o.layout)) ? (o.layout as ProductSectionLayout) : 'grid',
          limit: clampInt(o.limit, 2, 48, 12),
          sourceMode: VALID_SOURCE.has(String(o.sourceMode)) ? (o.sourceMode as ProductSourceMode) : 'bestSellers',
          productIds: Array.isArray(o.productIds) ? o.productIds.slice(0, 100).map((x) => String(x)).filter((x) => x.trim()) : [],
          dealId: str(o.dealId, 40),
          categorySlugs: Array.isArray(o.categorySlugs) ? o.categorySlugs.slice(0, 20).map((x) => String(x).slice(0, 60)).filter((x) => x.trim()) : [],
        })
        break
      case 'banners': {
        const banners: SectionBanner[] = Array.isArray(o.banners)
          ? o.banners
              .slice(0, 30)
              .map((b) => {
                const bo = (b ?? {}) as Record<string, unknown>
                return { image: httpUrl(bo.image), link: str(bo.link, 300).trim(), title: str(bo.title, 80) }
              })
              .filter((b) => b.image)
          : []
        out.push({
          ...base,
          type,
          layout: ['slider', 'grid', 'single'].includes(String(o.layout)) ? (o.layout as BannerSectionLayout) : 'slider',
          intervalSec: clampInt(o.intervalSec, 3, 15, 5),
          banners,
        })
        break
      }
      default:
        out.push({ ...base, type } as HomeSection)
    }
  }
  return out
}
