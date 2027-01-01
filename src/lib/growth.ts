/**
 * রিজকো — Alex Hormozi গ্রোথ সিস্টেম কনফিগ (সার্ভার-সাইড)
 *
 * ERP-র 'হরমোজি গ্রোথ' ট্যাব থেকে সব ফিচার টগল + কাস্টমাইজ করা যায়:
 *  - অফার স্ট্যাক (value equation) + গ্যারান্টি/রিস্ক-রিভার্সাল — প্রোডাক্ট পেজ
 *  - স্কারসিটি/আর্জেন্সি (স্টক সীমা + মেসেজ) — প্রোডাক্ট পেজ
 *  - সোশ্যাল প্রুফ (লাইভ কাউন্ট স্ট্রিপ) — হোম
 *  - রেফারেল/ওয়ার্ড-অব-মাউথ — হোম কার্ড + চেকআউট সাকসেস
 *  - ট্রাস্ট ব্যাজ — হোম
 *  - সেকশন শিরোনাম (ফ্ল্যাশ ডিল / বেস্ট সেলার / নতুন) — হোম
 *  - পয়েন্ট রিওয়ার্ড (loyalty) — প্রতি অর্ডারে পয়েন্ট, চেকআউটে টাকায় বদলানো
 *
 * স্টোরফ্রন্ট getGrowth() ক্যাশড পড়ে (tag 'growth', ২ মিনিট revalidate) —
 * ERP-তে সেভ করলে revalidateTag সাথে সাথে স্টোরফ্রন্টে বসে যায়।
 */
import { prisma } from '@/lib/prisma'
import { cacheLife, cacheTag, revalidateTag } from 'next/cache'

// ─── কনফিগ শেপ ────────────────────────────────────────────────────────────────

export interface GrowthConfig {
  /** প্রোডাক্ট পেজ — অফার স্ট্যাক (ভ্যালু-ইকুয়েশন) */
  offerStack: {
    enabled: boolean
    headline: string
    codLine: string // ক্যাশ অন ডেলিভারি = রিস্ক-রিভার্সাল
    returnLine: string // গ্যারান্টি (risk reversal)
    walletLine: string // সাশ্রয়/রিওয়ার্ড = ভ্যালু
    /** স্কারসিটি — এই সংখ্যার সমান বা কম স্টকে জরুরি মেসেজ দেখাবে */
    stockThreshold: number
    stockMessage: string // {count} প্লেসহোল্ডার = বাকি স্টক (বাংলা সংখ্যা)
    socialProofEnabled: boolean
    socialProofText: string // {sold} {reviews} {rating} প্লেসহোল্ডার
  }
  /** রেফারেল/ওয়ার্ড-অব-মাউথ — হোম কার্ড + চেকআউট সাকসেস */
  referral: {
    enabled: boolean
    homeTitle: string
    homeDesc: string
    /** চেকআউট সাকসেস স্ক্রিনের লাইন */
    successNote: string
  }
  /** ফুটারের ট্রাস্ট-লাইনগুলো — ERP থেকে সম্পাদনাযোগ্য (আগে হার্ডকোড ছিল) */
  footer: {
    enabled: boolean
    badges: string[]
  }
  /** ডেলিভারি — সব জোনের বাইরের ঠিকানার কাস্টম চার্জ (ERP জোন-ট্যাব সহযোগে) */
  delivery: {
    /** কোনো জোনে না পড়লে এই চার্জ (৳) */
    outsideCharge: number
    /** জোনের বাইরে সর্বনিম্ন অর্ডার (৳) — ০ হলে কোনো মিনিমাম নেই */
    outsideMinOrder: number
    /** চেকআউটে জোন-না-মিললে যে লেবেল দেখাবে */
    outsideLabel: string
    /** ফ্রি-ডেলিভারি সর্বনিম্ন কামাই (৳) — টাকার-সাবটোটাল এর সমান/বেশি হলে ডেলিভারি ফ্রি; ০ = বন্ধ */
    freeDeliveryMinTk: number
    /** ফ্রি-ডেলিভারি সর্বনিম্ন টোকেন-কামাই — টোকেন-ডিলের ক্লোন-লাইনে কাটা টোকেন এর সমান/বেশি
     *  হলে ফ্রি (টোকেন-এককেই মেপা — X টোকেন খরচ হলেই হলো); ০ = বন্ধ */
    freeDeliveryMinTokens: number
  }
  /** হোমের সোশ্যাল-প্রুফ স্ট্রিপ — লাইভ ডাটাবেজ কাউন্ট */
  socialProofStrip: {
    enabled: boolean
    productsLabel: string // {count} প্লেসহোল্ডার
    customersLabel: string
    ordersLabel: string
    guaranteeLine: string
  }
  /** হোমের ট্রাস্ট ব্যাজ (৪-গ্রিড) */
  trustBadges: {
    enabled: boolean
    items: { icon: string; title: string; desc: string }[]
  }
  /** হোম সেকশন শিরোনাম */
  headings: {
    flashTitle: string
    bestTitle: string
    bestSubtitle: string
    newTitle: string
    newSubtitle: string
  }
  /** রিজকো পয়েন্ট (Hormozi loyalty) — অর্ডারে জমে, চেকআউটে টাকায় বদলায় */
  points: {
    enabled: boolean
    /** প্রতি অর্ডারে ফ্ল্যাট বোনাস পয়েন্ট */
    perOrderPoints: number
    /** প্রতি ১০০ টাকা সাবটোটালে কত পয়েন্ট */
    per100TkPoints: number
    /** কনভার্সন: এই সংখ্যক পয়েন্ট = ১ টাকা (চেকআউটে বদলানোর সময়) */
    pointsPerTaka: number
    /** টাকায় বদলানোর ন্যূনতম পয়েন্ট */
    minRedeemPoints: number
    /** এক অর্ডারে সাবটোটালের সর্বোচ্চ কত % পয়েন্টে ছাড় নেওয়া যাবে */
    maxRedeemPct: number
    /** সাকসেস/অ্যাকাউন্ট স্ক্রিনের লেবেল — {points} প্লেসহোল্ডার */
    earnedNote: string
  }
  /** সাইনআপ উপহার — রেফারেল ছাড়া জয়েন = ০; কোড দিয়ে জয়েন = টোকেন উপহার (ওয়ালেট বাদ) */
  signup: {
    enabled: boolean
    /** রেফারেল কোড দিয়ে জয়েন করলে নতুন গ্রাহক সাথে সাথে যত টোকেন পাবে */
    welcomeGiftPoints: number
    /** রেফার করা ব্যক্তি প্রথম ডেলিভারিতে যত টোকেন বোনাস পাবে */
    referrerBonusPoints: number
    /** লগইন পেজের নোট — রেফারেল ছাড়া উপহার নেই বোঝাতে */
    noReferralNote: string
  }
  /** ফ্ল্যাশ সেল — /flash-sale পেজ + হোমের কাউন্টডাউন এখান থেকে চলে (Daraz-স্টাইল) */
  flash: {
    enabled: boolean
    /** ISO datetime — কাউন্টডাউনের শেষ-সময়; null হলে সক্রিয় অফারের endsAt ফলব্যাক */
    endsAt: string | null
    title: string
    subtitle: string
  }
  /** ব্র্যান্ড স্লোগান — হোম/হেডার/ফুটার/লগইনে দেখা যায়; ERP হরমোজি-ট্যাব থেকে বদলানো যায় */
  taglines: {
    primary: string
    secondary: string
  }
  /** সাইট-পরিচয় — নাম + লোগো (ERP 'সাইট সেটিংস' থেকে; লোগো ImgBB-আপলোড) */
  site: {
    /** দোকানের নাম — হেডার/ফুটার/মেটাডেটা/শেয়ার-টেক্সটে */
    name: string
    /** লোগো URL (ImgBB) — খালি হলে 'র' অক্ষর-লোগো */
    logoUrl: string
  }
}

export const GROWTH_DEFAULTS: GrowthConfig = {
  offerStack: {
    enabled: true,
    headline: '🎁 আপনি যা যা পাচ্ছেন (অফার স্ট্যাক)',
    codLine: 'ক্যাশ অন ডেলিভারি — পণ্য হাতে পেয়ে OTP যাচাই করে টাকা (অগ্রিম ঝুঁকি শূন্য)',
    // মালিকের অনুরোধে রিটার্ন-লাইন বাদ — ফাঁকা মানে এই লাইন রেন্ডারই হয় না
    returnLine: '',
    walletLine: 'প্রতিটি অর্ডারে রিজকো টোকেন জমে — পরের চেকআউটে টাকায় বদলান',
    stockThreshold: 50,
    stockMessage: '⚡ আজকের এই মুল্যে মাত্র {count} পিস বাকি — স্টক শেষ হলে দাম বাজার রেটে ফিরে যেতে পারে',
    socialProofEnabled: true,
    socialProofText: '🔥 ইতিমধ্যে {sold} কিনেছে{reviewsPart}',
  },
  referral: {
    enabled: true,
    homeTitle: '🎁 রেফার করুন — দুজনেই টোকেন জিতুন',
    homeDesc: 'বন্ধুকে আনলে দুজনেরই টোকেন বোনাস, প্রথম ডেলিভারিতে আনলক',
    successNote: '🎁 বন্ধুকে রিজকোর লিংক দিন — তার প্রথম ডেলিভারিতে দুজনের ব্যালেন্সেই টোকেন বোনাস ঢুকবে',
  },
  footer: {
    enabled: true,
    badges: [
      '✔ ১০০% অরিজিনাল পণ্যের নিশ্চয়তা',
      '✔ ডেলিভারিতে OTP যাচাই — নিরাপদ হ্যান্ডওভার',
      '✔ সারা ঢাকায় দ্রুত ডেলিভারি',
    ],
  },
  delivery: {
    outsideCharge: 80,
    outsideMinOrder: 0,
    outsideLabel: 'জোনের বাইরে',
    freeDeliveryMinTk: 0,
    freeDeliveryMinTokens: 0,
  },
  socialProofStrip: {
    enabled: true,
    productsLabel: '✅ {count}টি পণ্য স্টকে',
    customersLabel: '🛍️ {count} গ্রাহক বিশ্বাস করছেন',
    ordersLabel: '📦 {count} অর্ডার সম্পন্ন/চলমান',
    guaranteeLine: '💯 প্রতিটি অর্ডারে সাশ্রয়ের গ্যারান্টি',
  },
  trustBadges: {
    enabled: true,
    items: [
      { icon: '📦', title: 'পাইকারি দাম', desc: 'গোডাউন থেকে সরাসরি' },
      { icon: '💵', title: 'ক্যাশ অন ডেলিভারি', desc: 'পণ্য হাতে পেয়ে টাকা' },
      { icon: '🔐', title: 'OTP ডেলিভারি', desc: 'নিরাপদ হ্যান্ডওভার' },
      { icon: '📞', title: 'হেল্পডেস্ক সাপোর্ট', desc: 'ফোনে যেকোনো সমস্যায়' },
    ],
  },
  headings: {
    flashTitle: '⚡ ফ্ল্যাশ ডিল',
    bestTitle: '🏆 বেস্ট সেলার',
    bestSubtitle: 'যা সবচেয়ে বেশি বিক্রি হচ্ছে',
    newTitle: '🆕 নতুন এসেছে',
    newSubtitle: 'সদ্য যোগ হওয়া পণ্য',
  },
  points: {
    enabled: true,
    perOrderPoints: 20,
    per100TkPoints: 10,
    // ১ টাকা = ১ টোকেন — মালিকের নিয়ম (আগের ডিফল্ট ১০ ছিল, ERP থেকে বদলানো যায়)
    pointsPerTaka: 1,
    minRedeemPoints: 100,
    maxRedeemPct: 50,
    earnedNote: '🎁 এই অর্ডারে আপনি {points} রিজকো টোকেন পেয়েছেন — পরের অর্ডারে টাকায় বদলান!',
  },
  signup: {
    enabled: true,
    welcomeGiftPoints: 50,
    referrerBonusPoints: 50,
    noReferralNote: 'রেফারেল কোড ছাড়া অ্যাকাউন্ট খুললে উপহার নেই — বন্ধুর কোড দিলেই টোকেন উপহার',
  },
  flash: {
    enabled: true,
    endsAt: null,
    title: '⚡ ফ্ল্যাশ সেল',
    subtitle: 'সীমিত সময়ের সেরা ছাড় — শেষ হওয়ার আগেই কিনে ফেলুন',
  },
  taglines: {
    primary: 'রিজকের ভাণ্ডার, সবকিছু কম দামে',
    secondary: 'রিজকো ভান্ডারে সবকিছু পাইকারি দামে',
  },
  site: {
    name: 'রিজকো',
    logoUrl: '',
  },
}

// ─── ভ্যালিড সেকশন কি ─────────────────────────────────────────────────────────

const SECTIONS = ['offerStack', 'referral', 'footer', 'delivery', 'socialProofStrip', 'trustBadges', 'headings', 'points', 'signup', 'flash', 'taglines', 'site'] as const
export type GrowthSectionKey = (typeof SECTIONS)[number]

function sanitizeItem(i: unknown): { icon: string; title: string; desc: string } {
  const o = (i ?? {}) as Record<string, unknown>
  return {
    icon: String(o.icon ?? '📦').slice(0, 8),
    title: String(o.title ?? '').slice(0, 60),
    desc: String(o.desc ?? '').slice(0, 80),
  }
}

/** সেভ-আগে হালকা স্যানিটাইজ — ভাঙা/অতিরিক্ত ফিল্ড এলে ডিফল্টে ফিরে যায় */
function sanitizeSection(key: GrowthSectionKey, v: unknown): Record<string, unknown> {
  const o = (v ?? {}) as Record<string, unknown>
  const s = (f: string, max: number, def = ''): string => String(o[f] ?? def).slice(0, max)
  switch (key) {
    case 'offerStack':
      return {
        enabled: Boolean(o.enabled),
        headline: s('headline', 120, GROWTH_DEFAULTS.offerStack.headline),
        codLine: s('codLine', 200, GROWTH_DEFAULTS.offerStack.codLine),
        returnLine: s('returnLine', 200, GROWTH_DEFAULTS.offerStack.returnLine),
        walletLine: s('walletLine', 200, GROWTH_DEFAULTS.offerStack.walletLine),
        stockThreshold: Math.max(0, Math.min(9999, Number(o.stockThreshold ?? GROWTH_DEFAULTS.offerStack.stockThreshold) || 0)),
        stockMessage: s('stockMessage', 200, GROWTH_DEFAULTS.offerStack.stockMessage),
        socialProofEnabled: Boolean(o.socialProofEnabled),
        socialProofText: s('socialProofText', 200, GROWTH_DEFAULTS.offerStack.socialProofText),
      }
    case 'referral':
      return {
        enabled: Boolean(o.enabled),
        homeTitle: s('homeTitle', 120, GROWTH_DEFAULTS.referral.homeTitle),
        homeDesc: s('homeDesc', 200, GROWTH_DEFAULTS.referral.homeDesc),
        successNote: s('successNote', 200, GROWTH_DEFAULTS.referral.successNote),
      }
    case 'socialProofStrip':
      return {
        enabled: Boolean(o.enabled),
        productsLabel: s('productsLabel', 100, GROWTH_DEFAULTS.socialProofStrip.productsLabel),
        customersLabel: s('customersLabel', 100, GROWTH_DEFAULTS.socialProofStrip.customersLabel),
        ordersLabel: s('ordersLabel', 100, GROWTH_DEFAULTS.socialProofStrip.ordersLabel),
        guaranteeLine: s('guaranteeLine', 100, GROWTH_DEFAULTS.socialProofStrip.guaranteeLine),
      }
    case 'footer':
      return {
        enabled: Boolean(o.enabled),
        badges: Array.isArray(o.badges)
          ? o.badges.slice(0, 6).map((b) => String(b ?? '').slice(0, 80)).filter((b) => b.trim())
          : GROWTH_DEFAULTS.footer.badges,
      }
    case 'delivery': {
      const int2 = (f: string, min: number, max: number, def: number): number => {
        const n = Math.trunc(Number(o[f] ?? def))
        if (!Number.isFinite(n)) return def
        return Math.max(min, Math.min(max, n))
      }
      return {
        outsideCharge: int2('outsideCharge', 0, 100000, GROWTH_DEFAULTS.delivery.outsideCharge),
        outsideMinOrder: int2('outsideMinOrder', 0, 1000000, GROWTH_DEFAULTS.delivery.outsideMinOrder),
        outsideLabel: s('outsideLabel', 60, GROWTH_DEFAULTS.delivery.outsideLabel),
        freeDeliveryMinTk: int2('freeDeliveryMinTk', 0, 1000000, GROWTH_DEFAULTS.delivery.freeDeliveryMinTk),
        freeDeliveryMinTokens: int2('freeDeliveryMinTokens', 0, 10000000, GROWTH_DEFAULTS.delivery.freeDeliveryMinTokens),
      }
    }
    case 'trustBadges':
      return {
        enabled: Boolean(o.enabled),
        items: Array.isArray(o.items) ? o.items.slice(0, 6).map(sanitizeItem) : GROWTH_DEFAULTS.trustBadges.items,
      }
    case 'taglines':
      return {
        primary: s('primary', 120, GROWTH_DEFAULTS.taglines.primary),
        secondary: s('secondary', 120, GROWTH_DEFAULTS.taglines.secondary),
      }
    case 'headings':
      return {
        flashTitle: s('flashTitle', 80, GROWTH_DEFAULTS.headings.flashTitle),
        bestTitle: s('bestTitle', 80, GROWTH_DEFAULTS.headings.bestTitle),
        bestSubtitle: s('bestSubtitle', 120, GROWTH_DEFAULTS.headings.bestSubtitle),
        newTitle: s('newTitle', 80, GROWTH_DEFAULTS.headings.newTitle),
        newSubtitle: s('newSubtitle', 120, GROWTH_DEFAULTS.headings.newSubtitle),
      }
    case 'points': {
      const int = (f: string, min: number, max: number, def: number): number => {
        const n = Math.trunc(Number(o[f] ?? def))
        if (!Number.isFinite(n)) return def
        return Math.max(min, Math.min(max, n))
      }
      return {
        enabled: Boolean(o.enabled),
        perOrderPoints: int('perOrderPoints', 0, 100000, GROWTH_DEFAULTS.points.perOrderPoints),
        per100TkPoints: int('per100TkPoints', 0, 100000, GROWTH_DEFAULTS.points.per100TkPoints),
        pointsPerTaka: Math.max(1, int('pointsPerTaka', 1, 100000, GROWTH_DEFAULTS.points.pointsPerTaka)),
        minRedeemPoints: int('minRedeemPoints', 1, 1000000, GROWTH_DEFAULTS.points.minRedeemPoints),
        maxRedeemPct: int('maxRedeemPct', 1, 100, GROWTH_DEFAULTS.points.maxRedeemPct),
        earnedNote: s('earnedNote', 200, GROWTH_DEFAULTS.points.earnedNote),
      }
    }
    case 'signup': {
      const int = (f: string, min: number, max: number, def: number): number => {
        const n = Math.trunc(Number(o[f] ?? def))
        if (!Number.isFinite(n)) return def
        return Math.max(min, Math.min(max, n))
      }
      // পুরনো DB-রো-তে welcomeGiftTk/referrerBonusTk থাকলে সেটাই ফলব্যাক (Tk→টোকেন মাইগ্রেশন)
      const legacyTk = Number.isFinite(Number(o.welcomeGiftTk)) ? Math.max(0, Math.trunc(Number(o.welcomeGiftTk))) : null
      const legacyRef = Number.isFinite(Number(o.referrerBonusTk)) ? Math.max(0, Math.trunc(Number(o.referrerBonusTk))) : null
      return {
        enabled: Boolean(o.enabled),
        welcomeGiftPoints: int('welcomeGiftPoints', 0, 100000, legacyTk ?? GROWTH_DEFAULTS.signup.welcomeGiftPoints),
        referrerBonusPoints: int('referrerBonusPoints', 0, 100000, legacyRef ?? GROWTH_DEFAULTS.signup.referrerBonusPoints),
        noReferralNote: s('noReferralNote', 200, GROWTH_DEFAULTS.signup.noReferralNote),
      }
    }
    case 'flash': {
      // endsAt — বৈধ ISO তারিখ হলে সেভ, নইলে null (কাউন্টডাউন ফলব্যাকে যাবে)
      const rawEnd = typeof o.endsAt === 'string' && o.endsAt.trim() ? o.endsAt.trim() : null
      const endT = rawEnd ? Date.parse(rawEnd) : NaN
      return {
        enabled: Boolean(o.enabled),
        endsAt: rawEnd && !Number.isNaN(endT) ? new Date(endT).toISOString() : null,
        title: s('title', 80, GROWTH_DEFAULTS.flash.title),
        subtitle: s('subtitle', 160, GROWTH_DEFAULTS.flash.subtitle),
      }
    }
    case 'site':
      return {
        name: s('name', 40, GROWTH_DEFAULTS.site.name).trim() || GROWTH_DEFAULTS.site.name,
        // লোগো — শুধু http(s) URL গ্রহণ (ImgBB); অন্য কিছু এলে খালি = অক্ষর-লোগো
        logoUrl: /^https:\/\/[^\s']+$/i.test(String(o.logoUrl ?? '')) ? String(o.logoUrl).slice(0, 500) : '',
      }
  }
}

// ─── পড়া (ক্যাশড — স্টোরফ্রন্ট প্রতি রিকুয়েস্টে DB ঘুরবে না) ────────────────────

/** DB থেকে র-পড়া + কনফিগ-বিল্ড — ক্যাশ-স্কোপের বাইরেও চলে (ক্রন/টেস্ট/অর্ডার-হুক) */
async function buildGrowthUncached(): Promise<GrowthConfig> {
  const rows = await prisma.growthSetting.findMany({ where: { key: { in: [...SECTIONS] } } })
  const byKey = new Map(rows.map((r) => [r.key, r.value as Record<string, unknown>]))
  const merged = <K extends GrowthSectionKey>(key: K): GrowthConfig[K] =>
    ({ ...GROWTH_DEFAULTS[key], ...(byKey.get(key) ?? {}) }) as GrowthConfig[K]
  // মালিকের অনুরোধে '৭ দিনে সহজ রিটার্ন' ব্যাজ পুরোপুরি বাদ + খালি আইটেম ঝেঁটে বাদ —
  // পুরনো DB-রো-তে লেগে থাকলেও এখন আর কোথাও দেখা যাবে না
  const trust = merged('trustBadges')
  const trustClean = {
    ...trust,
    items: trust.items.filter((t) => t.title.trim() && !t.title.includes('রিটার্ন')),
  }
  const footer = merged('footer')
  const offer = merged('offerStack')
  const taglines = merged('taglines')
  // বানান-ভুল 'রিযকের' (য-আগে) পুরনো DB-রো-তে থাকলেও শুদ্ধ করে দেখাই
  const taglinesClean = {
    ...taglines,
    primary: taglines.primary === 'রিযকের ভাণ্ডার, সবকিছু কম দামে' ? 'রিজকের ভাণ্ডার, সবকিছু কম দামে' : taglines.primary,
  }
  return {
    offerStack: { ...offer, returnLine: offer.returnLine.includes('রিটার্ন') ? '' : offer.returnLine },
    referral: merged('referral'),
    footer: { ...footer, badges: footer.badges.filter((b) => !b.includes('রিটার্ন')) },
    delivery: merged('delivery'),
    socialProofStrip: merged('socialProofStrip'),
    trustBadges: trustClean,
    headings: merged('headings'),
    points: merged('points'),
    signup: merged('signup'),
    flash: merged('flash'),
    taglines: taglinesClean,
    site: merged('site'),
  } satisfies GrowthConfig
}

export async function getGrowth(): Promise<GrowthConfig> {
  'use cache'
  cacheTag('growth')
  cacheLife({ stale: 30, revalidate: 120, expire: 600 })
  return buildGrowthUncached()
}

/** ক্যাশ-বিহীন রিডার — টাকার-হিসাবের জায়গায় (অর্ডার-হুক) এটাই: অ্যাডমিন টোকেন-রেট
 *  বদলালে পুরনো (স্টেল) রেটে বিল হওয়া ঠেকায়; Next-রানটাইমের বাইরেও (ক্রন/টেস্ট) চলে */
export async function getGrowthUncached(): Promise<GrowthConfig> {
  return buildGrowthUncached()
}

// ─── সেভ (ERP থেকে) — সাথে সাথে স্টোরফ্রন্ট ক্যাশ ইনভ্যালিড ──────────────────────

export async function saveGrowth(sections: Record<string, unknown>): Promise<number> {
  let saved = 0
  for (const key of SECTIONS) {
    if (!(key in sections)) continue
    const value = sanitizeSection(key, sections[key]) as never
    await prisma.growthSetting.upsert({
      where: { key },
      create: { key, value },
      update: { value, updatedAt: new Date() },
    })
    saved++
  }
  if (saved > 0) revalidateTag('growth', 'max')
  return saved
}

/** স্টোরফ্রন্ট টেক্সটে বাংলা সংখ্যা প্লেসহোল্ডার বসানোর হেল্পার (lib/format নির্ভর নয়) */
export function fillTemplate(tpl: string, vars: Record<string, string>): string {
  return Object.entries(vars).reduce((acc, [k, v]) => acc.split(`{${k}}`).join(v), tpl)
}
