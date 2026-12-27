/**
 * রিজকো — ডেমো স্টোরফ্রন্ট সিড (একবার চালানোর স্ক্রিপ্ট)
 * আইডেম্পোটেন্ট — upsert ভিত্তিক, বারবার চালানো নিরাপদ।
 *
 * তৈরি করে: ১২টি ডেমো প্রোডাক্ট (ImgBB-হোস্টেড ছবিসহ), ৩টি ব্যানার,
 * ১টি অফার, ২টি কুপন, ৩টি ডেমো রিভিউ-লেখক (isActive=false — লগইন অসম্ভব),
 * রিভিউগুলো। মালিক চাইলে অ্যাডমিন প্যানেল থেকে যেকোনোটা বন্ধ/বাদ দিতে পারবেন।
 */
import { config as dotenvConfig } from 'dotenv'
import { resolve } from 'node:path'
import fs from 'node:fs'

dotenvConfig({ override: true, path: resolve(process.cwd(), '.env') })

const { PrismaMariaDb } = await import('@prisma/adapter-mariadb')
const { PrismaClient } = await import('../src/generated/prisma/client.js')

const adapter = new PrismaMariaDb({
  host: 'gateway01.ap-southeast-1.prod.aws.tidbcloud.com',
  port: 4000,
  user: '3wQLiLss46N8m36.root',
  password: 'rGBlGhH8N3iERjnN',
  database: 'rizqo',
  ssl: { rejectUnauthorized: false },
  connectionLimit: 5,
})
const prisma = new PrismaClient({ adapter })

const now = () => new Date()
const IMG = JSON.parse(fs.readFileSync('/tmp/rizqo-images/urls.json', 'utf8')) as Record<string, [string, string, string]>
const img = (k: string): string[] => (IMG[k] ? [IMG[k][0]] : [])

const CATS = {
  electrical: 'electrical',
  hardware: 'hardware-tools',
  household: 'household',
}

interface DemoProduct {
  slug: string
  title: string
  brand: string
  categorySlug: keyof typeof CATS
  stockMode: 'TRACKED' | 'UNLIMITED'
  retail: number
  current: number
  floor: number
  ceiling: number
  soldCount: number
  desc: string
  badges: string[]
  imgKey: string
  variants: { sku: string; unitName: string; unitCapacity?: number; price: number; stockQty: number; attrs?: Record<string, unknown> }[]
}

const PRODUCTS: DemoProduct[] = [
  {
    slug: 'led-bulb-12w',
    title: 'LED বাল্ব ১২ ওয়াট',
    brand: 'রিজকো বেসিক',
    categorySlug: 'electrical',
    stockMode: 'TRACKED',
    retail: 260, current: 210, floor: 190, ceiling: 260, soldCount: 158,
    desc: '১২ ওয়াটের এনার্জি সেভিং LED বাল্ব — ১০০০ লুমেন উজ্জ্বল সাদা আলো, ২৫,০০০ ঘণ্টা আয়ু। পাইকারি গোডাউন থেকে সরাসরি — বাজারের চেয়ে কম দামে।\n\nগ্যারান্টি: ৬ মাস রিপ্লেসমেন্ট গ্যারান্টি।',
    badges: ['১০০% অরিজিনাল', '৭ দিনে রিটার্ন', '৬ মাস গ্যারান্টি'],
    imgKey: 'bulb',
    variants: [
      { sku: 'LED12W-WHITE', unitName: 'পিস', unitCapacity: 1, price: 210, stockQty: 340, attrs: { wattage: 12, color: 'সাদা' } },
      { sku: 'LED12W-PACK10', unitName: 'প্যাক (১০ পিস)', unitCapacity: 10, price: 1980, stockQty: 30, attrs: { wattage: 12, packSize: 10 } },
    ],
  },
  {
    slug: 'electric-cable-15mm',
    title: 'ইলেকট্রিক তার ১.৫ মিমি (৯১ মিটার রোল)',
    brand: 'স্ট্যান্ডার্ড কপার',
    categorySlug: 'electrical',
    stockMode: 'TRACKED',
    retail: 1650, current: 1450, floor: 1380, ceiling: 1650, soldCount: 96,
    desc: '১.৫ বর্গ মিমি শুদ্ধ কপার কন্ডাক্টরের ইলেকট্রিক তার — ৯১ মিটার ফুল রোল। ঘরের ওয়্যারিংয়ের জন্য আদর্শ। বাজারের চেয়ে ২০০ টাকা পর্যন্ত সাশ্রয়।\n\nBRB/প্রিমিয়াম কপারের সমমানের মান।',
    badges: ['১০০% কপার', '৭ দিনে রিটার্ন'],
    imgKey: 'cable',
    variants: [
      { sku: 'CBL15M-ROL', unitName: 'রোল (৯১ মিটার)', unitCapacity: 91, price: 1450, stockQty: 55, attrs: { material: 'কপার', gauge: '1.5 sqmm' } },
    ],
  },
  {
    slug: 'led-tube-2ft-20w',
    title: 'LED টিউব লাইট ২ ফুট (২০ ওয়াট)',
    brand: 'রিজকো বেসিক',
    categorySlug: 'electrical',
    stockMode: 'TRACKED',
    retail: 385, current: 320, floor: 295, ceiling: 385, soldCount: 74,
    desc: '২ ফুট ২০ ওয়াট LED টিউব — অফিস, দোকান আর ঘরের জন্য সমান উজ্জ্বল। পুরনো ফ্লুরোসেন্ট টিউবের চেয়ে ৬০% কম বিদ্যুৎ খরচ।\n\nসার্টিফায়েড ড্রাইভার, ফ্লিকার-ফ্রি আলো।',
    badges: ['১০০% অরিজিনাল', '৭ দিনে রিটার্ন'],
    imgKey: 'tube',
    variants: [
      { sku: 'TUBE2FT-20W', unitName: 'পিস', unitCapacity: 1, price: 320, stockQty: 120, attrs: { wattage: 20, size: '2ft' } },
    ],
  },
  {
    slug: 'wall-switch-2gang',
    title: 'ওয়াল সুইচ বোর্ড ২ গ্যাং (সাদা)',
    brand: 'জেনেরিক',
    categorySlug: 'electrical',
    stockMode: 'TRACKED',
    retail: 240, current: 185, floor: 170, ceiling: 240, soldCount: 41,
    desc: '২ গ্যাং ওয়াল সুইচ বোর্ড — ফায়ার-রেটার্ডেন্ট পলিকার্বোনেট বডি, স্মুথ ক্লিক সুইচ। ঘর ও অফিসের ইনস্টলেশনের জন্য পারফেক্ট।',
    badges: ['ফায়ার সেফ', '৭ দিনে রিটার্ন'],
    imgKey: 'switch',
    variants: [
      { sku: 'SW2G-WHT', unitName: 'পিস', unitCapacity: 1, price: 185, stockQty: 200, attrs: { gangs: 2 } },
    ],
  },
  {
    slug: 'extension-board-4plug',
    title: 'এক্সটেনশন বোর্ড ৪ প্লাগ (১.৫ মিটার তার)',
    brand: 'জেনেরিক',
    categorySlug: 'electrical',
    stockMode: 'TRACKED',
    retail: 420, current: 345, floor: 320, ceiling: 420, soldCount: 63,
    desc: '৪ সকেটের এক্সটেনশন বোর্ড — মাস্টার সুইচ + সার্জ প্রোটেকশন। ঘর, দোকান, অফিস — সব জায়গায় এক প্লাগে একাধিক ডিভাইস চালান।\n\n১.৫ মিটার ভারী তারসহ।',
    badges: ['সার্জ প্রোটেক্টেড', '৭ দিনে রিটার্ন'],
    imgKey: 'extension',
    variants: [
      { sku: 'EXT4P-15M', unitName: 'পিস', unitCapacity: 1, price: 345, stockQty: 90, attrs: { sockets: 4, cord: '1.5m' } },
    ],
  },
  {
    slug: 'ceiling-fan-56',
    title: 'সিলিং ফ্যান ৫৬ ইঞ্চি (সাদা)',
    brand: 'প্রিমিয়াম',
    categorySlug: 'electrical',
    stockMode: 'TRACKED',
    retail: 3990, current: 3450, floor: 3350, ceiling: 3990, soldCount: 22,
    desc: '৫৬ ইঞ্চি সাইজের শক্তিশালী সিলিং ফ্যান — হাই-স্পিড কপার মোটর, ৩ ব্লেড এরোডায়নামিক ডিজাইন। কম বিদ্যুৎ খরচে সারা ঘরে বাতাস।\n\n২ বছর মোটর গ্যারান্টি।',
    badges: ['২ বছর গ্যারান্টি', 'ফ্রি ইনস্টল গাইড'],
    imgKey: 'fan',
    variants: [
      { sku: 'FAN56-WHT', unitName: 'পিস', unitCapacity: 1, price: 3450, stockQty: 25, attrs: { size: '56 inch' } },
    ],
  },
  {
    slug: 'rechargeable-torch',
    title: 'রিচার্জেবল LED টর্চ (২০০০ ম্যাহ)',
    brand: 'রিজকো বেসিক',
    categorySlug: 'hardware',
    stockMode: 'TRACKED',
    retail: 330, current: 255, floor: 240, ceiling: 330, soldCount: 88,
    desc: '২০০০ ম্যাহ ব্যাটারির রিচার্জেবল টর্চ — এক চার্জে ৬+ ঘণ্টা আলো। লোডশেডিং আর বিদ্যুৎ-কাটের সেরা সঙ্গী।\n\nUSB চার্জিং কেবলসহ।',
    badges: ['৬ ঘণ্টা ব্যাকআপ', '৭ দিনে রিটার্ন'],
    imgKey: 'torch',
    variants: [
      { sku: 'TRCH-2000', unitName: 'পিস', unitCapacity: 1, price: 255, stockQty: 150, attrs: { capacity: '2000mAh' } },
    ],
  },
  {
    slug: 'claw-hammer',
    title: 'ক্ল হ্যামার ৮ ইঞ্চি (স্টিল)',
    brand: 'স্ট্যান্ডার্ড টুলস',
    categorySlug: 'hardware',
    stockMode: 'TRACKED',
    retail: 360, current: 290, floor: 270, ceiling: 360, soldCount: 35,
    desc: '৮ ইঞ্চি ফোর্জড স্টিল ক্ল হ্যামার — রাবার গ্রিপ হ্যান্ডেলে শক্ত ধরন। কাঠ-কাম, ইলেকট্রিক ফিটিং, সাধারণ মেরামত সব কাজেই।',
    badges: ['ফোর্জড স্টিল', '৭ দিনে রিটার্ন'],
    imgKey: 'hammer',
    variants: [
      { sku: 'HAMR-8IN', unitName: 'পিস', unitCapacity: 1, price: 290, stockQty: 60, attrs: { size: '8 inch' } },
    ],
  },
  {
    slug: 'screwdriver-set-6pc',
    title: 'স্ক্রু-ড্রাইভার সেট (৬ পিস)',
    brand: 'স্ট্যান্ডার্ড টুলস',
    categorySlug: 'hardware',
    stockMode: 'TRACKED',
    retail: 520, current: 430, floor: 400, ceiling: 520, soldCount: 57,
    desc: '৬ পিসের স্ক্রু-ড্রাইভার সেট — ফ্ল্যাট আর ফিলিপস দুই টাইপ, ক্রোম-ভ্যানেডিয়াম স্টিল ব্লেড, ইনসুলেটেড হ্যান্ডেল। ইলেকট্রিশিয়ানদের প্রথম পছন্দ।',
    badges: ['ইনসুলেটেড', '৭ দিনে রিটার্ন'],
    imgKey: 'screwdriver',
    variants: [
      { sku: 'SCRD-6PC', unitName: 'সেট', unitCapacity: 6, price: 430, stockQty: 70, attrs: { pieces: 6 } },
    ],
  },
  {
    slug: 'measuring-tape-5m',
    title: 'মেজারিং টেপ ৫ মিটার',
    brand: 'স্ট্যান্ডার্ড টুলস',
    categorySlug: 'hardware',
    stockMode: 'UNLIMITED',
    retail: 160, current: 125, floor: 115, ceiling: 160, soldCount: 132,
    desc: '৫ মিটার স্টিল ব্লেডের মেজারিং টেপ — লকিং বাটন + বেল্ট ক্লিপ। মাপে নির্ভুল, সহজে বহনযোগ্য।',
    badges: ['নির্ভুল মাপ', 'স্টকে সবসময়'],
    imgKey: 'tape',
    variants: [
      { sku: 'TAPE-5M', unitName: 'পিস', unitCapacity: 1, price: 125, stockQty: 0, attrs: { length: '5m' } },
    ],
  },
  {
    slug: 'combination-pliers-8',
    title: 'কম্বিনেশন প্লায়ার ৮ ইঞ্চি (ইনসুলেটেড)',
    brand: 'স্ট্যান্ডার্ড টুলস',
    categorySlug: 'hardware',
    stockMode: 'TRACKED',
    retail: 340, current: 265, floor: 250, ceiling: 340, soldCount: 46,
    desc: '৮ ইঞ্চি কম্বিনেশন প্লায়ার — তার কাটা, বাঁকানো, ধরা — এক টুলেই সব। ১০০০V ইনসুলেটেড হ্যান্ডেল — ইলেকট্রিক কাজে নিরাপদ।',
    badges: ['১০০০V ইনসুলেটেড', '৭ দিনে রিটার্ন'],
    imgKey: 'pliers',
    variants: [
      { sku: 'PLR-8IN', unitName: 'পিস', unitCapacity: 1, price: 265, stockQty: 65, attrs: { size: '8 inch' } },
    ],
  },
  {
    slug: 'water-tap-chrome',
    title: 'ওয়াটার ট্যাপ (ক্রোম ফিনিশ)',
    brand: 'জেনেরিক',
    categorySlug: 'household',
    stockMode: 'TRACKED',
    retail: 280, current: 215, floor: 200, ceiling: 280, soldCount: 52,
    desc: 'ব্রাস বডির ওয়াটার ট্যাপ — শাইনি ক্রোম ফিনিশ, লিক-প্রুফ সিলিং। বাসন-কলের জন্য দীর্ঘস্থায়ী সমাধান।',
    badges: ['ব্রাস বডি', '৭ দিনে রিটার্ন'],
    imgKey: 'tap',
    variants: [
      { sku: 'TAP-CHRM', unitName: 'পিস', unitCapacity: 1, price: 215, stockQty: 110, attrs: { finish: 'chrome' } },
    ],
  },
]

const REVIEWS = [
  { authorPhone: '01700000901', authorName: 'ডেমো সাইফুল', perProduct: { 'led-bulb-12w': { rating: 5, comment: 'দাম কম আর মান ভালো — প্যাক ১০ নিয়েছি, সব বাল্ব একদম ফ্রেশ। ডেলিভারিও দ্রুত পেয়েছি।' }, 'electric-cable-15mm': { rating: 4, comment: 'কপার কোয়ালিটি ভালো, বাজারের চেয়ে অন্তত ২০০ টাকা বাঁচে। পরের বারও নিব।' } } },
  { authorPhone: '01700000902', authorName: 'ডেমো রুমানা', perProduct: { 'led-bulb-12w': { rating: 4, comment: 'আলো খুব উজ্জ্বল, দামও যুতসই। OTP দিয়ে ডেলিভারি নিতে হয় — ভালো ব্যবস্থা।' }, 'extension-board-4plug': { rating: 5, comment: 'সার্জ প্রোটেকশন আসলেই কাজ করে — লোডের সময় বাতি জ্বলেনি এক্সটেনশনে। সাশ্রয়ের হিসাব অ্যাপে দেখায়, ভালো লাগলো।' } } },
  { authorPhone: '01700000903', authorName: 'ডেমো তানভীর', perProduct: { 'rechargeable-torch': { rating: 5, comment: 'লোডশেডিংয়ে জীবন রে ভাই! এক চার্জে সত্যিই ৬ ঘণ্টা চলে।' }, 'screwdriver-set-6pc': { rating: 4, comment: 'হ্যান্ডেল সুন্দর গ্রিপ, ব্লেড মোটা। এই দামে সেট পাওয়া বিরল।' }, 'ceiling-fan-56': { rating: 5, comment: 'মোটর অনেক শক্তিশালী, কম শব্দ। ইনস্টল গাইড ছিল, নিজেই লাগিয়ে নিয়েছি।' } } },
]

async function main(): Promise<void> {
  console.log('── রিজকো ডেমো স্টোরফ্রন্ট সিড শুরু ──')
  const catRows = await prisma.category.findMany({ select: { id: true, slug: true } })
  const catIds: Record<string, string> = {}
  for (const c of catRows) catIds[c.slug] = c.id
  if (!catIds.electrical) throw new Error('ক্যাটাগরি নেই — আগে npm run db:seed চালান')

  // ১. প্রোডাক্ট
  for (const p of PRODUCTS) {
    const existing = await prisma.product.findUnique({ where: { slug: p.slug }, select: { id: true } })
    const data = {
      title: p.title,
      brand: p.brand,
      categoryId: catIds[p.categorySlug] ?? catIds.electrical,
      stockMode: p.stockMode,
      retailPrice: p.retail,
      currentPrice: p.current,
      floorPrice: p.floor,
      ceilingPrice: p.ceiling,
      basePrice: p.current,
      description: p.desc,
      imagesJson: img(p.imgKey),
      trustBadges: p.badges,
      soldCount: p.soldCount,
      updatedAt: now(),
    }
    const product = existing
      ? await prisma.product.update({ where: { id: existing.id }, data })
      : await prisma.product.create({ data: { ...data, slug: p.slug, id: `sp-${p.slug}`.replace(/[^a-zA-Z0-9-]/g, ''), createdAt: now() } })

    console.log(`✔ প্রোডাক্ট: ${p.title} (ছবি: ${img(p.imgKey).length ? 'হ্যাঁ' : 'না'})`)

    for (const v of p.variants) {
      const vdata = {
        productId: product.id,
        unitName: v.unitName,
        unitCapacity: v.unitCapacity ?? null,
        attributesJson: (v.attrs ?? null) as never,
        price: v.price,
        stockQty: v.stockQty,
        isActive: true,
        updatedAt: now(),
      }
      await prisma.productVariant.upsert({
        where: { sku: v.sku },
        update: vdata,
        create: { sku: v.sku, createdAt: now(), ...vdata },
      })
    }

    // প্রাইস-হিস্ট্রি (শুধু খালি থাকলে)
    const histCount = await prisma.priceHistory.count({ where: { productId: product.id } })
    if (histCount === 0) {
      await prisma.priceHistory.create({
        data: { productId: product.id, previousPrice: p.retail, price: p.current, reason: 'SEED_INITIAL', changedAt: now() },
      })
    }

    // রেট-বুক
    await prisma.rateBookEntry.upsert({
      where: { id: `rb-${p.slug}` },
      update: { rate: p.current, updatedAt: now() },
      create: { id: `rb-${p.slug}`, productId: product.id, unit: 'পিস', rate: p.current, isCurrent: true, createdAt: now(), updatedAt: now() },
    })
  }

  // ২. ব্যানার
  const banners = [
    { title: 'পাইকারি দামে ঘরে — সব পণ্যে সাশ্রয়!', image: IMG.banner1?.[0] ?? '', deepLink: '/products', sortOrder: 1 },
    { title: 'ফ্ল্যাশ ডিল — সীমিত সময়ের সেরা ছাড়', image: IMG.banner2?.[0] ?? '', deepLink: '/products?sort=discount', sortOrder: 2 },
    { title: 'ইলেকট্রিক্যাল + হার্ডওয়্যার — এক ঠিকানায়', image: IMG.banner3?.[0] ?? '', deepLink: '/category/electrical', sortOrder: 3 },
  ]
  for (const [i, b] of banners.entries()) {
    const existing = await prisma.banner.findFirst({ where: { title: b.title }, select: { id: true } })
    const data = { ...b, position: 'HOME_TOP', isActive: true, updatedAt: now() }
    if (existing) await prisma.banner.update({ where: { id: existing.id }, data })
    else await prisma.banner.create({ data: { ...data, createdAt: now(), id: `bnr-demo-${i + 1}` } })
    console.log(`✔ ব্যানার: ${b.title}`)
  }

  // ৩. অফার (৫ দিন চলবে)
  const offerEnd = new Date(Date.now() + 5 * 24 * 3600 * 1000)
  const offerData = {
    title: 'WEEKEND_SAVE',
    titleBn: 'সেভিংস উইক — সব পণ্যে বাজার-দামের চেয়ে কম',
    description: 'প্রতিটি পণ্যে বাজার দামের তুলনায় সাশ্রয় সরাসরি দেখুন — কোনো লুকোচুরি নেই।',
    type: 'PERCENT',
    value: 10,
    isActive: true,
    startsAt: now(),
    endsAt: offerEnd,
    updatedAt: now(),
  }
  const offerExisting = await prisma.offer.findFirst({ where: { title: offerData.title }, select: { id: true } })
  if (offerExisting) await prisma.offer.update({ where: { id: offerExisting.id }, data: offerData })
  else await prisma.offer.create({ data: { ...offerData, createdAt: now(), id: 'ofr-demo-1' } })
  console.log('✔ অফার: সেভিংস উইক')

  // ৪. কুপন
  const coupons = [
    { code: 'RIZQO100', description: '৳১০০০+ অর্ডারে ৳১০০ ফ্ল্যাট ছাড়', type: 'FLAT', value: 100, minOrder: 1000, maxDiscount: null as number | null, usageLimit: 200 as number | null, perUserLimit: 1 },
    { code: 'NEW10', description: '১০% ছাড় (সর্বোচ্চ ৳১৫০)', type: 'PERCENT', value: 10, minOrder: 500, maxDiscount: 150, usageLimit: 500 as number | null, perUserLimit: 1 },
  ]
  for (const c of coupons) {
    await prisma.coupon.upsert({
      where: { code: c.code },
      update: { isActive: true, endsAt: new Date(Date.now() + 30 * 24 * 3600 * 1000), updatedAt: now() },
      create: { ...c, startsAt: now(), endsAt: new Date(Date.now() + 30 * 24 * 3600 * 1000), isActive: true, createdAt: now(), updatedAt: now() },
    })
    console.log(`✔ কুপন: ${c.code}`)
  }

  // ৫. ডেমো রিভিউ-লেখক (isActive=false — কেউ লগইন করতে পারবে না)
  const authorIds: Record<string, string> = {}
  for (let i = 0; i < REVIEWS.length; i++) {
    const r = REVIEWS[i]
    const phone = r.authorPhone
    const user = await prisma.user.upsert({
      where: { phone },
      update: { name: r.authorName, isActive: false, isVerified: true, updatedAt: now() },
      create: {
        id: `usr-demo-${i + 1}`,
        name: r.authorName,
        phone,
        role: 'customer',
        isVerified: true,
        isActive: false, // লগইন বন্ধ — শুধু রিভিউ লেখক হিসেবে নাম দেখাবে
        referralCode: `RZQ-DEMO${i + 1}${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
        createdAt: now(),
        updatedAt: now(),
      },
    })
    authorIds[phone] = user.id
  }

  // ৬. রিভিউ
  let reviewCount = 0
  for (const r of REVIEWS) {
    for (const [slug, rv] of Object.entries(r.perProduct)) {
      const product = await prisma.product.findUnique({ where: { slug }, select: { id: true } })
      if (!product) continue
      const existing = await prisma.review.findUnique({
        where: { productId_userId: { productId: product.id, userId: authorIds[r.authorPhone] } },
        select: { id: true },
      })
      if (existing) {
        await prisma.review.update({
          where: { id: existing.id },
          data: { rating: rv.rating, comment: rv.comment, isVerifiedPurchase: true, isActive: true, updatedAt: now() },
        })
      } else {
        await prisma.review.create({
          data: {
            productId: product.id,
            userId: authorIds[r.authorPhone],
            rating: rv.rating,
            comment: rv.comment,
            isVerifiedPurchase: true,
            isActive: true,
            createdAt: now(),
            updatedAt: now(),
          },
        })
        reviewCount++
      }
    }
  }
  console.log(`✔ রিভিউ: ${reviewCount}টি নতুন (মোট চেক হয়েছে)`)

  console.log('\n── ডেমো স্টোরফ্রন্ট সিড সম্পন্ন ✔ ──')
  await prisma.$disconnect?.()
}

main().catch((e) => { console.error('SEED FAIL:', e); process.exit(1) }).then(() => process.exit(0))
