/**
 * রিজকো — ক্যাটালগ কুয়েরি লাইব্রেরি (সার্ভার-সাইড)
 *
 * Daraz/Amazon-ধাঁচের স্টোরফ্রন্টের সব ডাটা-কুয়েরি এক জায়গায়:
 *  - সার্চ (title/titleBn/brand — কেস-ইনসেনসিটিভ কভার)
 *  - ফিল্টার (ক্যাটাগরি, ব্র্যান্ড, দাম-রেঞ্জ) + সর্ট + পেজিনেশন
 *  - হোম-ডাটা: ব্যানার, অফার, ফ্ল্যাশ-ডিল, বেস্ট-সেলার, নতুন
 *  - রেটিং-সামারি (groupby — কার্ডে এক কুয়েরিতে)
 *
 * সব রিটার্ন প্লেইন ভিউ-মডেল (Decimal → number) — সার্ভার কম্পোনেন্ট
 * ও API দুটোই ব্যবহার করে।
 */
import { prisma } from '@/lib/prisma'
import { cacheLife, cacheTag } from 'next/cache'
import type { Prisma } from '@/generated/prisma/client'
import { activeDealMap, dealAppliesNow, type DealInfo } from './deals'
import { dealUnitPrice } from './format'
import type { ProductSourceMode } from './home-sections'

// ─── ভিউ-মডেল ────────────────────────────────────────────────────────────────

export interface ProductCardVM {
  id: string
  slug: string
  title: string
  titleBn: string | null
  brand: string | null
  image: string | null
  images: string[]
  price: number
  retailPrice: number
  discountPct: number
  saveAmount: number
  soldCount: number
  rating: number
  reviewCount: number
  variantCount: number
  firstVariantId: string | null // কুইক-অ্যাডের জন্য — না থাকলে null (অর্ডার হুকে variantId=null)
  stockLeft: number | null // TRACKED ভ্যারিয়েন্ট স্টক মিটিয়ে গেলে ০
  stockUnlimited: boolean
  categoryName: string | null
  categorySlug: string | null
  categoryId: string | null // related-products-এ ক্যাটাগরি-লুকআপ RTT বাঁচাতে
  /** ক্লোন-ফর্ম (রুপ ২) — এই VM-ই টোকেন-ডিলের ক্লোন: টাকা লুকিয়ে টোকেন-দাম,
   *  শুধু টোকেনে কেনা যায়। শুধু ডিল-এরিয়ায় (flash-sale/হোম ডিল-সেকশন) রেন্ডার হয়। */
  tokenOnly: boolean
  /** টোকেন-অফার আছে (ক্লোন চালু) কিন্তু এই VM অরিজিনাল-ফর্ম (রুপ ১) — স্বাভাবিক টাকায়
   *  দাম দেখায় + '🎟 টোকেনেও পাওয়া যায়' চিপ দেখায়। ডিল-টাইমআউটে false হয়ে যায়। */
  tokenOffer: boolean
  // চালু ফ্ল্যাশ ডিল — অফার/নোট/গিফট/কাউন্টডাউন দেখায় (টোকেন-ডিলে অরিজিনালে ছাড় লাগে না)
  deal: DealInfo | null
}

export interface ProductDetailVM extends ProductCardVM {
  description: string | null
  trustBadges: string[]
  currentPrice: number
  basePrice: number
  variants: {
    id: string
    sku: string
    unitName: string
    unitCapacity: number | null
    price: number
    stockQty: number
    attrs: Record<string, unknown> | null
  }[]
  priceDrops: number
  lastPriceChange: { previousPrice: number; price: number; changedAt: string; reason: string | null } | null
}

const PRODUCT_SELECT = {
  id: true, slug: true, title: true, titleBn: true, brand: true, soldCount: true,
  imagesJson: true, description: true, trustBadges: true,
  basePrice: true, retailPrice: true, currentPrice: true,
  tokenOnly: true,
  stockMode: true, stockQty: true, isActive: true, createdAt: true, updatedAt: true,
  categoryId: true,
  category: { select: { name: true, nameBn: true, slug: true, deliveryGroup: true } },
  variants: {
    where: { isActive: true },
    select: { id: true, sku: true, unitName: true, unitCapacity: true, price: true, stockQty: true, attributesJson: true },
  },
} satisfies Prisma.ProductSelect

type ProductRow = Prisma.ProductGetPayload<{ select: typeof PRODUCT_SELECT }>

// ULTRA-FAST: গ্রিড-কুয়েরির জন্য হালকা সিলেক্ট — description (TEXT) ও trustBadges বাদ;
// কার্ড-VM এগুলো ব্যবহারই করে না। home ফ্ল্যাশ-স্ক্যান take:180 এবার MB-সাইজ ডেসক্রিপশন
// টানত না — ক্যাশ-পেলোড ও সিরিয়ালাইজেশন দুটোই হালকা।
const CARD_SELECT = {
  id: true, slug: true, title: true, titleBn: true, brand: true, soldCount: true,
  imagesJson: true,
  basePrice: true, retailPrice: true, currentPrice: true,
  tokenOnly: true,
  stockMode: true, stockQty: true,
  categoryId: true,
  category: { select: { name: true, nameBn: true, slug: true, deliveryGroup: true } },
  variants: {
    where: { isActive: true },
    // কার্ডে শুধু গোনা/প্রথম-আইডি/স্টক-যোগফল লাগে — sku/unitName/unitCapacity/attributesJson
    // বাদ (toDetailVM PRODUCT_SELECT থেকে নেয়) → গ্রিড-পেলোড ও ক্যাশ উল্লেখযোগ্য হালকা
    select: { id: true, price: true, stockQty: true },
  },
} satisfies Prisma.ProductSelect

type CardRow = Prisma.ProductGetPayload<{ select: typeof CARD_SELECT }>

function imagesOf(p: Pick<ProductRow, 'imagesJson'>): string[] {
  const raw = p.imagesJson as unknown
  if (Array.isArray(raw)) return raw.map(String).filter((s) => s.startsWith('http'))
  if (typeof raw === 'string' && raw.startsWith('[')) {
    try {
      const arr: unknown = JSON.parse(raw)
      if (Array.isArray(arr)) return arr.map(String).filter((s) => s.startsWith('http'))
    } catch { /* উপেক্ষা */ }
  }
  return []
}

/** কার্ড-রেটিং সামারি — এক কুয়েরিতে (groupby) */
async function ratingMap(productIds: string[]): Promise<Map<string, { avg: number; count: number }>> {
  const map = new Map<string, { avg: number; count: number }>()
  if (!productIds.length) return map
  const rows = await prisma.review.groupBy({
    by: ['productId'],
    where: { productId: { in: productIds }, isActive: true },
    _avg: { rating: true },
    _count: { _all: true },
  })
  for (const r of rows) {
    map.set(r.productId, { avg: Math.round((r._avg.rating ?? 0) * 10) / 10, count: r._count._all })
  }
  return map
}

/**
 * কার্ড-ভিউ-মডেল। ক্লোন-সিস্টেম (স্টক এক, রুপ ২টা):
 *  - tokenForm=true + চালু টোকেন-ডিল → ক্লোন-ফর্ম: ডিল-দাম → টোকেন, শুধু টোকেনে কেনা যায়।
 *    শুধু ডিল-এরিয়া (flash-sale সেকশন / হোম ডিল-সেকশন) এটা রেন্ডার করে — ডিল শেষ হলে
 *    এই ফর্মটা সাইট থেকে অটো-গায়েব (dealMap সময়-জানালা দেখে)।
 *  - tokenForm=false (ডিফল্ট) → অরিজিনাল-ফর্ম: টাকায় দাম। টোকেন-ডিল চললেও অরিজিনাল
 *    স্বাভাবিক টাকায়-দামেই দেখায় (ডিল-ছাড় শুধু ক্লোনে), tokenOffer=true চিপ বসে।
 *    টাকা-ডিল (tokenOnly=false) হলে আগের মতোই ডিল-দামে দেখায়।
 *  - p.tokenOnly (প্রোডাক্ট-লেভেল লেগেসি ফ্ল্যাগ) এখন আর কোনো দাম/কেনা-নিয়ম চালায় না —
 *    টোকেন-বিক্রি এখন শুধুই ডিল-স্কোপড।
 */
export function toCardVM(p: CardRow, rating?: { avg: number; count: number }, deal?: DealInfo | null, tokenForm = false): ProductCardVM {
  const base = Number(p.currentPrice)
  const dealIsToken = deal?.tokenOnly === true
  // ক্লোন-ফর্ম: ডিল-দাম; অরিজিনাল-ফর্মে টোকেন-ডিলের ছাড় লাগে না (টাকা-ডিলে লাগে)
  const price = deal && (!dealIsToken || tokenForm) ? dealUnitPrice(base, deal) : base
  const retail = Number(p.retailPrice)
  const save = Math.max(0, retail - price)
  const imgs = imagesOf(p)
  // স্টক দৃশ্যমানতা — ভ্যারিয়েন্ট-স্টক যোগফল; ভ্যারিয়েন্ট না থাকলে প্রোডাক্ট-লেভেল
  // stockQty। আগে ০ → null-এ ভেঙে যেত, ফলে স্টক-শেষ পণ্যও 'অর্ডারের ভিত্তিতে সরবরাহ'
  // দেখিয়ে কেনা যেত (এখন ০ থাকলে ০-ই যায় — AddToCartBox 'স্টক শেষ' দেখাবে)
  const trackedStock = p.stockMode === 'TRACKED'
    ? (p.variants.length > 0
        ? p.variants.reduce((s, v) => s + v.stockQty, 0)
        : p.stockQty)
    : null
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    titleBn: p.titleBn,
    brand: p.brand,
    image: imgs[0] ?? null,
    images: imgs,
    price,
    retailPrice: retail,
    discountPct: save > 0 && retail > 0 ? Math.round((save / retail) * 100) : 0,
    saveAmount: save,
    soldCount: p.soldCount,
    rating: rating?.avg ?? 0,
    reviewCount: rating?.count ?? 0,
    variantCount: p.variants.length,
    firstVariantId: p.variants[0]?.id ?? null,
    stockLeft: trackedStock,
    stockUnlimited: p.stockMode === 'UNLIMITED',
    categoryName: p.category?.nameBn ?? p.category?.name ?? null,
    categorySlug: p.category?.slug ?? null,
    categoryId: p.categoryId ?? null,
    tokenOnly: dealIsToken && tokenForm,
    tokenOffer: dealIsToken && !tokenForm,
    deal: deal ?? null,
  }
}

export function toDetailVM(p: ProductRow, rating?: { avg: number; count: number }, priceDrops = 0, lastPriceChange: ProductDetailVM['lastPriceChange'] = null, deal?: DealInfo | null): ProductDetailVM {
  return {
    ...toCardVM(p, rating, deal),
    description: p.description,
    // রিটার্ন-দাবি ব্যাজ রানটাইমেও বাদ (মালিকের অনুরোধ) — সিড থেকে ফিরে এলেও দেখাবে না
    trustBadges: Array.isArray(p.trustBadges) ? (p.trustBadges as string[]).map(String).filter((b) => !/রিটার্ন|return/i.test(b)) : [],
    currentPrice: Number(p.currentPrice),
    basePrice: Number(p.basePrice),
    variants: p.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      unitName: v.unitName,
      unitCapacity: v.unitCapacity == null ? null : Number(v.unitCapacity),
      price: Number(v.price),
      stockQty: v.stockQty,
      attrs: (v.attributesJson as Record<string, unknown> | null) ?? null,
    })),
    priceDrops,
    lastPriceChange,
  }
}

// ─── সার্চ টার্ম — কেস-ইনসেনসিটিভ কভার (TiDB bin collation সেফ) ────────────────
function searchOr(q: string): Prisma.ProductWhereInput['OR'] {
  const term = q.trim()
  if (!term) return undefined
  const lower = term.toLowerCase()
  const upper = term.toUpperCase()
  // Title-case ভ্যারিয়েন্টও দরকার — "Walton" সার্চে bin collation-এ "walton" খুঁজলে
  // আর "walton" সার্চে "Walton" মিস হত (শুধু lower/upper কভারেজ ছিল)
  const titled = term.charAt(0).toUpperCase() + term.slice(1).toLowerCase()
  const variants = Array.from(new Set([term, lower, upper, titled]))
  return variants.flatMap((v) => [
    { title: { contains: v } },
    { titleBn: { contains: v } },
    { brand: { contains: v } },
  ])
}

// ─── লিস্টিং (সার্চ/ক্যাটাগরি/ব্র্যান্ড/দাম + সর্ট + পেজিনেশন) ────────────────────

export type SortKey = 'popular' | 'newest' | 'price_asc' | 'price_desc' | 'discount' | 'rating'

export interface ListParams {
  q?: string
  categorySlug?: string
  brand?: string
  minPrice?: number
  maxPrice?: number
  sort?: SortKey
  page?: number
  pageSize?: number
  includeSubcategories?: boolean
}

export interface ListResult {
  items: ProductCardVM[]
  total: number
  page: number
  pageSize: number
  pages: number
  brands: string[]
  priceBounds: { min: number; max: number }
}

export async function listProducts(params: ListParams): Promise<ListResult> {
  // 'use cache' ফাংশনে সরাসরি অবজেক্ট না পাঠিয়ে প্রিমিটিভ আর্গ — ক্যাশ-কি স্থিতিশীল
  return listProductsCached(
    params.q ?? '',
    params.categorySlug ?? '',
    params.brand ?? '',
    params.minPrice ?? -1,
    params.maxPrice ?? -1,
    params.sort ?? 'popular',
    params.page ?? 1,
    params.pageSize ?? 24,
  )
}

/**
 * লিস্টিং — ক্যাশড (tag 'catalog-list')। হোম/ক্যাটাগরি/সার্চ বাটনে ক্লিক করলে
 * প্রতিবার TiDB ঘুরে আসে — এখন প্রথম বারের পর ক্যাশ থেকে তাত্ক্ষণিক। দাম/স্টক
 * ২ মিনিট stale-while-revalidate — অ্যাডমিন পরিবর্তনে revalidateTag সাথে সাথে।
 */
async function listProductsCached(
  q: string,
  categorySlug: string,
  brand: string,
  minPrice: number,
  maxPrice: number,
  sort: SortKey,
  page: number,
  pageSize: number,
): Promise<ListResult> {
  'use cache'
  cacheTag('catalog-list')
  // ULTRA-FAST: stale ২ মিনিট + revalidate ৫ মিনিট — বারবার ক্লিকে TiDB ঘুরে
  // আসে না, এজ ক্যাশ থেকে তাত্ক্ষণিক। অ্যাডমিন পরিবর্তনে revalidateTag সাথে সাথে।
  cacheLife({ stale: 60, revalidate: 120, expire: 600 })

  // NaN-সেফ পেজ — ?page=abc পাঠালে আগে Math.max(1, NaN)=NaN → Prisma skip:NaN → 500 ক্র্যাশ
  page = Number.isFinite(page) ? Math.max(1, Math.trunc(page)) : 1
  pageSize = Math.min(60, Math.max(6, Math.trunc(pageSize)))
  const hasMin = minPrice != null && minPrice >= 0
  const hasMax = maxPrice != null && maxPrice >= 0

  // ক্যাটাগরি — slug থেকে id; চাইলে চাইল্ড-ক্যাটাগরিসহ
  let categoryIds: string[] | undefined
  if (categorySlug) {
    const cat = await prisma.category.findUnique({ where: { slug: categorySlug }, select: { id: true } })
    if (!cat) {
      return { items: [], total: 0, page, pageSize, pages: 0, brands: [], priceBounds: { min: 0, max: 0 } }
    }
    const children = await prisma.category.findMany({ where: { parentId: cat.id }, select: { id: true } })
    categoryIds = [cat.id, ...children.map((c) => c.id)]
  }

  const where: Prisma.ProductWhereInput = {
    isActive: true,
    ...(categoryIds ? { categoryId: { in: categoryIds } } : {}),
    ...(brand ? { brand } : {}),
    ...(hasMin || hasMax
      ? { currentPrice: { ...(hasMin ? { gte: minPrice } : {}), ...(hasMax ? { lte: maxPrice } : {}) } }
      : {}),
    ...(q ? { OR: searchOr(q) } : {}),
  }

  const needsJsSort = sort === 'discount' || sort === 'rating'
  const [total, rows] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({
      where,
      select: CARD_SELECT,
      orderBy: sortOrderBy(sort),
      // ছাড়/রেটিং সর্ট — কম্পোজিট হিসাব JS-এ (MySQL এক্সপ্রেশন orderBy নেই)
      ...(needsJsSort ? { take: 200 } : {}),
      skip: needsJsSort ? 0 : (page - 1) * pageSize,
      ...(needsJsSort ? {} : { take: pageSize }),
    }),
  ])

  // ফেসেট — নিজের ব্র্যান্ড-ফিল্টার ছাড়া (রেটিং+ব্র্যান্ড+বাউন্ড একসাথে সমান্তরাল —
  // আগে ধাপে ধাপে ৪ RTT লাগত, এখন ২ — Vercel(US)→TiDB(SG) লেটেন্সিতে বড় লাভ)
  const facetWhere: Prisma.ProductWhereInput = { ...where }
  delete facetWhere.brand
  const [ratings, brandRows, bounds, dealMap] = await Promise.all([
    ratingMap(rows.map((r) => r.id)),
    prisma.product.groupBy({
      by: ['brand'],
      where: { ...facetWhere, brand: { not: null } },
      _count: { _all: true },
    }),
    prisma.product.aggregate({
      where: facetWhere,
      _min: { currentPrice: true },
      _max: { currentPrice: true },
    }),
    activeDealMap(),
  ])
  const brands = brandRows
    .filter((b) => b.brand)
    .sort((a, b) => b._count._all - a._count._all)
    .slice(0, 20)
    .map((b) => b.brand as string)

  // JS-সাইড সর্ট + পেজিনেশন (discount = save/retail, rating = avg review)
  let ordered = rows
  if (needsJsSort) {
    ordered = [...rows].sort((a, b) => {
      if (sort === 'discount') {
        const da = Number(a.retailPrice) > 0 ? (Number(a.retailPrice) - Number(a.currentPrice)) / Number(a.retailPrice) : 0
        const db = Number(b.retailPrice) > 0 ? (Number(b.retailPrice) - Number(b.currentPrice)) / Number(b.retailPrice) : 0
        return db - da
      }
      return (ratings.get(b.id)?.avg ?? 0) - (ratings.get(a.id)?.avg ?? 0)
    })
    const start = (page - 1) * pageSize
    ordered = ordered.slice(start, start + pageSize)
  }

  return {
    items: ordered.map((r) => toCardVM(r, ratings.get(r.id), dealMap.get(r.id))),
    total,
    page,
    pageSize,
    pages: Math.ceil(total / pageSize),
    brands,
    priceBounds: {
      min: Math.floor(Number(bounds._min.currentPrice ?? 0)),
      max: Math.ceil(Number(bounds._max.currentPrice ?? 0)),
    },
  }
}

function sortOrderBy(sort: SortKey): Prisma.ProductOrderByWithRelationInput[] {
  switch (sort) {
    case 'newest':
      return [{ createdAt: 'desc' }]
    case 'price_asc':
      return [{ currentPrice: 'asc' }]
    case 'price_desc':
      return [{ currentPrice: 'desc' }]
    case 'discount':
      return [{ soldCount: 'desc' }, { createdAt: 'desc' }] // ডিস্কাউন্ট ক্লায়েন্ট-সাইডে re-sort
    case 'rating':
      return [{ soldCount: 'desc' }, { createdAt: 'desc' }]
    case 'popular':
    default:
      return [{ soldCount: 'desc' }, { createdAt: 'desc' }]
  }
}

// ─── প্রোডাক্ট বিস্তারিত ───────────────────────────────────────────────────────

export async function getProductBySlug(slug: string): Promise<ProductDetailVM | null> {
  // ক্যাশড (tag 'catalog-list') — অ্যাডমিন দাম/ছবি/স্টক বদলালে revalidateTag-এ সাথে সাথে ফ্রেশ
  return getProductBySlugCached(slug)
}

async function getProductBySlugCached(slug: string): Promise<ProductDetailVM | null> {
  'use cache'
  cacheTag('catalog-list')
  cacheLife({ stale: 60, revalidate: 120, expire: 600 })

  const p = await prisma.product.findUnique({
    where: { slug },
    select: PRODUCT_SELECT,
  })
  if (!p || !p.isActive) return null
  // ULTRA-FAST: রেটিং + ডিল-ম্যাপ + প্রাইস-হিস্টোরি একসাথে (আগে ৩টি সিকুয়েন্সিয়াল RTT)
  const [ratings, dealMap, hist] = await Promise.all([
    ratingMap([p.id]),
    activeDealMap(),
    prisma.priceHistory.findMany({
      where: { productId: p.id },
      orderBy: { changedAt: 'desc' },
      take: 10,
      select: { previousPrice: true, price: true, changedAt: true, reason: true },
    }),
  ])
  const rating = ratings.get(p.id)
  const priceDrops = hist.filter((h) => Number(h.price) < Number(h.previousPrice ?? 0)).length
  const lastChange = hist[0]
    ? {
        previousPrice: Number(hist[0].previousPrice ?? 0),
        price: Number(hist[0].price),
        changedAt: hist[0].changedAt.toISOString(),
        reason: hist[0].reason,
      }
    : null

  return toDetailVM(p, rating, priceDrops, lastChange, dealMap.get(p.id))
}

export async function relatedProducts(product: ProductCardVM, limit = 8): Promise<ProductCardVM[]> {
  // ক্যাটাগরি-আইডি VM-এই থাকে — আগের slug→id লুকআপ RTT বাদ
  return relatedProductsCached(product.id, product.categoryId, limit)
}

async function relatedProductsCached(productId: string, categoryId: string | null, limit: number): Promise<ProductCardVM[]> {
  'use cache'
  cacheTag('catalog-list')
  cacheLife({ stale: 60, revalidate: 180, expire: 900 })

  const rows = await prisma.product.findMany({
    where: { isActive: true, id: { not: productId }, ...(categoryId ? { categoryId } : {}) },
    select: CARD_SELECT,
    orderBy: [{ soldCount: 'desc' }, { createdAt: 'desc' }],
    take: limit,
  })
  const [ratings, dealMap] = await Promise.all([ratingMap(rows.map((r) => r.id)), activeDealMap()])
  return rows.map((r) => toCardVM(r, ratings.get(r.id), dealMap.get(r.id)))
}

// ─── হোম-ডাটা ────────────────────────────────────────────────────────────────

export interface HomeData {
  banners: { id: string; title: string; image: string; deepLink: string | null }[]
  offers: { id: string; title: string; titleBn: string | null; description: string | null; type: string; value: number | null; endsAt: string | null }[]
  categories: { id: string; name: string; slug: string; productCount: number }[]
  flashDeals: ProductCardVM[]
  dealSections: FlashDealSection[] // অ্যাডমিন-নির্মিত চালু ডিল (হোমের ফ্ল্যাশ-সেকশনে আগে দেখায়)
  bestSellers: ProductCardVM[]
  newArrivals: ProductCardVM[]
  /** চালু পাবলিক কুপন — Daraz-স্টাইল 'কুপন সংগ্রহ করুন' স্ট্রিপ (কোড-কপি করে চেকআউটে বসানো যায়) */
  coupons: { code: string; type: 'PERCENT' | 'FLAT' | 'FREE_DELIVERY'; value: number; minOrder: number; maxDiscount: number | null }[]
  /** সোশ্যাল-প্রুফ — সত্যিকার ৪★+ ক্রেতা-রিভিউ (বানানো নয়) */
  testimonials: { id: string; rating: number; comment: string; authorName: string; isVerifiedPurchase: boolean; productTitle: string | null; productSlug: string | null; createdAt: string }[]
  counts: { products: number; customers: number; orders: number }
}

export async function homeData(): Promise<HomeData> {
  // হোমের সব ডাটা এক ক্যাশে (tag 'home-data') — ব্যানার/অফার/ফ্ল্যাশ-ডিল/বেস্ট-সেলার।
  // আগে প্রতি ভিজিটে ১০টি কুয়েরি ভের্সেল→TiDB ঘুরে আসত — এখন ২ মিনিট পরপর একবার।
  return homeDataCached()
}

/** /flash-sale পেজের ডাটা — অ্যাডমিন-নির্মিত চালু ডিল-সেকশন + ইমপ্লিসিট ছাড়-পণ্য (ফলব্যাক) */
export interface FlashDealSection extends DealInfo {
  products: ProductCardVM[]
}

export interface FlashSaleData {
  deals: ProductCardVM[]
  activeProducts: number
  sections: FlashDealSection[] // অ্যাডমিন 'ফ্ল্যাশ ডিল' ট্যাবে তৈরি ক্যাম্পেইন (প্রায়োরিটি)
}

export async function flashSaleData(): Promise<FlashSaleData> {
  return flashSaleDataCached()
}

async function flashSaleDataCached(): Promise<FlashSaleData> {
  'use cache'
  // হোমের সাথে একই ট্যাগ — দাম/পণ্য বদলালে হোম ও ফ্ল্যাশ-সেল দুটোই একসাথে ফ্রেশ
  cacheTag('home-data')
  cacheLife({ stale: 60, revalidate: 300, expire: 1800 })

  const [rows, activeProducts, sections] = await Promise.all([
    prisma.product.findMany({
      where: { isActive: true, retailPrice: { gt: 0 } },
      select: CARD_SELECT,
      orderBy: { createdAt: 'desc' },
      take: 180,
    }),
    prisma.product.count({ where: { isActive: true } }),
    buildFlashSections(),
  ])
  const ratings = await ratingMap(rows.map((r) => r.id))
  const dealMap = await activeDealMap()
  const deals = rows
    .map((r) => toCardVM(r, ratings.get(r.id), dealMap.get(r.id)))
    .filter((c) => c.discountPct > 0)
    .sort((a, b) => b.discountPct - a.discountPct)
    .slice(0, 48)
  return { deals, activeProducts, sections }
}

/** অ্যাডমিন-নির্মিত চালু ফ্ল্যাশ ডিল-সেকশন — প্রতিটাতে নিজের অফার/নোট/গিফট/কাউন্টডাউন
 *  ULTRA-FAST: আগে প্রতি-ডিলে ২টি করে সিকুয়েন্সিয়াল কুয়েরি (N+1) হত — এখন সব ডিলের
 *  পণ্য এক findMany-তে + এক ratingMap; প্রতি-ডিল N RTT → মোট ২ RTT। */
async function buildFlashSections(): Promise<FlashDealSection[]> {
  const deals = await prisma.flashDeal.findMany({
    where: { isActive: true },
    include: { items: { select: { productId: true } } },
    orderBy: { updatedAt: 'desc' },
  })
  const now = new Date()
  const active = deals.filter((d) => dealAppliesNow(d, now)).slice(0, 10)
  if (!active.length) return []
  // সব ডিলের প্রোডাক্ট-আইডি একত্রে — এক findMany
  const idsByDeal = active.map((d) => ({ deal: d, ids: d.items.map((i) => i.productId).slice(0, 48) }))
  const allIds = Array.from(new Set(idsByDeal.flatMap((g) => g.ids)))
  if (!allIds.length) return []
  const [rows, ratings] = await Promise.all([
    prisma.product.findMany({ where: { id: { in: allIds }, isActive: true }, select: CARD_SELECT }),
    ratingMap(allIds),
  ])
  const rowById = new Map(rows.map((r) => [r.id, r]))
  const sections: FlashDealSection[] = []
  for (const { deal: d, ids } of idsByDeal) {
    const dealRows = ids.map((id) => rowById.get(id)).filter((r): r is CardRow => r != null) // অ্যাডমিন নির্বাচনের ক্রম ধরে রাখি
    if (!dealRows.length) continue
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
    // ডিল-এরিয়ায় শুধু ক্লোন-ফর্ম — টোকেন-ডিলের পণ্য এখানে টোকেন-দামে (ক্লোন),
    // টাকা-ডিলে ডিল-দামে (টাকায়) — অরিজিনাল সবসময় স্বাভাবিক লিস্টিংয়ে থাকে
    sections.push({ ...info, products: dealRows.map((r) => toCardVM(r, ratings.get(r.id), info, info.tokenOnly)) })
  }
  return sections.slice(0, 10)
}

async function homeDataCached(): Promise<HomeData> {
  'use cache'
  cacheTag('home-data')
  cacheLife({ stale: 60, revalidate: 300, expire: 1800 })

  const now = new Date()

  const [banners, offers, cats, flashRows, bestRows, newRows, testimonialRows, productCount, customerCount, orderCount, couponRows] = await Promise.all([
    prisma.banner.findMany({
      where: {
        isActive: true,
        position: 'HOME_TOP',
        OR: [{ startsAt: null }, { startsAt: { lte: now } }],
        AND: [{ OR: [{ endsAt: null }, { endsAt: { gte: now } }] }],
      },
      orderBy: { sortOrder: 'asc' },
      take: 6,
      select: { id: true, title: true, image: true, deepLink: true },
    }),
    prisma.offer.findMany({
      where: {
        isActive: true,
        OR: [{ startsAt: null }, { startsAt: { lte: now } }],
        AND: [{ OR: [{ endsAt: null }, { endsAt: { gte: now } }] }],
      },
      orderBy: { updatedAt: 'desc' },
      take: 5,
      select: { id: true, title: true, titleBn: true, description: true, type: true, value: true, endsAt: true },
    }),
    prisma.category.findMany({
      where: { isActive: true, parentId: null },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, name: true, nameBn: true, slug: true, _count: { select: { products: { where: { isActive: true } } } } },
    }),
    prisma.product.findMany({
      where: { isActive: true, retailPrice: { gt: 0 } },
      select: CARD_SELECT,
      orderBy: { createdAt: 'desc' },
      take: 180,
    }),
    prisma.product.findMany({
      where: { isActive: true },
      select: CARD_SELECT,
      orderBy: { soldCount: 'desc' },
      take: 12,
    }),
    prisma.product.findMany({
      where: { isActive: true },
      select: CARD_SELECT,
      orderBy: { createdAt: 'desc' },
      take: 12,
    }),
    // টেস্টিমোনিয়াল — সত্যিকারের ৪★+ রিভিউ (সোশ্যাল-প্রুফ স্ট্রিপ; বানানো নয়)
    prisma.review.findMany({
      where: { isActive: true, rating: { gte: 4 }, comment: { not: null } },
      orderBy: [{ isVerifiedPurchase: 'desc' }, { createdAt: 'desc' }],
      take: 8,
      select: { id: true, rating: true, comment: true, isVerifiedPurchase: true, createdAt: true, user: { select: { name: true, phone: true } }, product: { select: { title: true, slug: true } } },
    }),
    // স্টক-সচেতন গোনা — TRACKED কিন্তু stockQty ০ এমন পণ্য 'স্টকে আছে' গোনা হয় না
    prisma.product.count({ where: { isActive: true, OR: [{ stockMode: { not: 'TRACKED' } }, { stockQty: { gt: 0 } }] } }),
    prisma.user.count({ where: { role: 'customer', isActive: true } }),
    prisma.order.count({ where: { status: { notIn: ['CANCELLED'] } } }),
    // চালু কুপন — Daraz-স্টাইল ভাউচার-স্ট্রিপ; সময়-জানালা/লিমিট জেএস-সাইডে ফিল্টার
    prisma.coupon.findMany({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' },
      take: 12,
      select: { code: true, type: true, value: true, minOrder: true, maxDiscount: true, startsAt: true, endsAt: true, usageLimit: true, usedCount: true },
    }),
  ])

  // ফ্ল্যাশ-ডিল — সবচেয়ে বেশি ছাড় (% হিসাব) প্রথমে — চালু ডিল-ম্যাপ সাথে আনি
  // ULTRA-FAST: ratingMap এই ওয়েভেই (best/new আইডি ওয়েভ-১-এ জানা) — এক RTT-ওয়েভ কম
  const [dealMap, dealSections, ratings] = await Promise.all([
    activeDealMap(),
    buildFlashSections(),
    ratingMap([...bestRows.map((r) => r.id), ...newRows.map((r) => r.id)]),
  ])
  const flash = flashRows
    .map((r) => toCardVM(r, undefined, dealMap.get(r.id)))
    .filter((c) => c.discountPct > 0 || c.saveAmount > 0)
    .sort((a, b) => b.discountPct - a.discountPct)
    .slice(0, 12)

  return {
    banners: banners.map((b) => ({ id: b.id, title: b.title, image: b.image, deepLink: b.deepLink })),
    offers: offers.map((o) => ({
      id: o.id,
      title: o.title,
      titleBn: o.titleBn,
      description: o.description,
      type: o.type,
      value: o.value == null ? null : Number(o.value),
      endsAt: o.endsAt?.toISOString() ?? null,
    })),
    categories: cats.map((c) => ({
      id: c.id,
      name: c.nameBn ?? c.name,
      slug: c.slug,
      productCount: c._count.products,
    })),
    flashDeals: flash,
    dealSections,
    // চালু কুপন — সময়-জানালা + লিমিট-শেষ বাদ দিয়ে সর্বোচ্চ ৪টি (হোমের ভাউচার-স্ট্রিপ)
    coupons: couponRows
      .filter((c) => {
        const t = now.getTime()
        if (c.startsAt && c.startsAt.getTime() > t) return false
        if (c.endsAt && c.endsAt.getTime() < t) return false
        if (c.usageLimit != null && c.usedCount >= c.usageLimit) return false
        return true
      })
      .slice(0, 4)
      .map((c) => ({
        code: c.code,
        type: (c.type === 'FLAT' || c.type === 'FREE_DELIVERY' ? c.type : 'PERCENT') as 'PERCENT' | 'FLAT' | 'FREE_DELIVERY',
        value: Number(c.value),
        minOrder: Number(c.minOrder),
        maxDiscount: c.maxDiscount == null ? null : Number(c.maxDiscount),
      })),
    bestSellers: bestRows.map((r) => toCardVM(r, ratings.get(r.id), dealMap.get(r.id))),
    newArrivals: newRows.map((r) => toCardVM(r, ratings.get(r.id), dealMap.get(r.id))),
    testimonials: testimonialRows.map((t) => ({
      id: t.id,
      rating: t.rating,
      comment: String(t.comment ?? ''),
      authorName: t.user?.name?.trim() || maskPhone(t.user?.phone ?? ''),
      isVerifiedPurchase: t.isVerifiedPurchase,
      productTitle: t.product?.title ?? null,
      productSlug: t.product?.slug ?? null,
      createdAt: t.createdAt.toISOString(),
    })),
    counts: { products: productCount, customers: customerCount, orders: orderCount },
  }
}

// ─── কাস্টম হোম-সেকশনের পণ্য-সোর্স ──────────────────────────────────────────────

export type { ProductSourceMode } from './home-sections'

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j] as T, a[i] as T]
  }
  return a
}

function dealInfoOf(d: {
  id: string; title: string; subtitle: string | null; note: string | null; gift: string | null; message: string | null
  discountType: string; discountValue: unknown; freeDelivery: boolean; tokenOnly: boolean
  startsAt: Date | null; endsAt: Date | null
}): DealInfo {
  return {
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
}

/**
 * কাস্টম হোম-সেকশনের পণ্য-তালিকা — সোর্স-মোড অনুযায়ী (সব কুয়েরি হালকা CARD_SELECT-এ)।
 * র‍্যান্ডম মোড ক্যাশ-উইন্ডোতে স্থির (home-data revalidate-এ নতুন র‍্যান্ডম)।
 */
export async function sectionProducts(
  sourceMode: ProductSourceMode,
  productIds: string[],
  dealId: string,
  categorySlugs: string[],
  limit: number,
): Promise<ProductCardVM[]> {
  return sectionProductsCached(sourceMode, productIds, dealId, categorySlugs, limit)
}

async function sectionProductsCached(
  sourceMode: ProductSourceMode,
  productIds: string[],
  dealId: string,
  categorySlugs: string[],
  limit: number,
): Promise<ProductCardVM[]> {
  'use cache'
  cacheTag('home-data')
  cacheLife({ stale: 60, revalidate: 300, expire: 1800 })
  const take = Math.max(2, Math.min(48, Math.trunc(limit) || 12))

  const withRatings = async (rows: CardRow[], deals?: (DealInfo | null)[]): Promise<ProductCardVM[]> => {
    const ratingsP = ratingMap(rows.map((r) => r.id))
    const dealMap = deals ? null : await activeDealMap()
    const ratings = await ratingsP
    return rows.map((r, i) => toCardVM(r, ratings.get(r.id), deals ? deals[i] ?? null : dealMap?.get(r.id) ?? null))
  }

  switch (sourceMode) {
    case 'manual': {
      const ids = productIds.slice(0, 100)
      if (!ids.length) return []
      const rows = await prisma.product.findMany({ where: { id: { in: ids }, isActive: true }, select: CARD_SELECT })
      const byId = new Map(rows.map((r) => [r.id, r]))
      const ordered = ids.map((id) => byId.get(id)).filter((r): r is CardRow => r != null).slice(0, take)
      return withRatings(ordered)
    }
    case 'deal': {
      if (!dealId) return []
      const deal = await prisma.flashDeal.findUnique({ where: { id: dealId }, include: { items: { select: { productId: true } } } })
      if (!deal || !dealAppliesNow(deal, new Date())) return []
      const ids = deal.items.map((i) => i.productId).slice(0, take)
      const rows = await prisma.product.findMany({ where: { id: { in: ids }, isActive: true }, select: CARD_SELECT })
      const byId = new Map(rows.map((r) => [r.id, r]))
      const ordered = ids.map((id) => byId.get(id)).filter((r): r is CardRow => r != null)
      const info = dealInfoOf(deal)
      // ডিল-সেকশন = ডিল-ফর্ম — টোকেন-ডিল হলে ক্লোন-ফর্ম (টোকেন-দাম), নইলে ডিল-দাম
      const ratings = await ratingMap(ordered.map((r) => r.id))
      return ordered.map((r) => toCardVM(r, ratings.get(r.id), info, info.tokenOnly))
    }
    case 'categories': {
      if (!categorySlugs.length) return []
      const rows = await prisma.product.findMany({
        where: { isActive: true, category: { slug: { in: categorySlugs } } },
        select: CARD_SELECT,
        orderBy: [{ soldCount: 'desc' }, { createdAt: 'desc' }],
        take,
      })
      return withRatings(rows)
    }
    case 'randomCategories': {
      if (!categorySlugs.length) return []
      const rows = await prisma.product.findMany({
        where: { isActive: true, category: { slug: { in: categorySlugs } } },
        select: CARD_SELECT,
        orderBy: { createdAt: 'desc' },
        take: Math.min(150, take * 6),
      })
      return withRatings(shuffle(rows).slice(0, take))
    }
    case 'randomDeals': {
      const deals = await prisma.flashDeal.findMany({ where: { isActive: true }, include: { items: { select: { productId: true } } } })
      const now = new Date()
      const active = deals.filter((d) => dealAppliesNow(d, now))
      const ids = shuffle(Array.from(new Set(active.flatMap((d) => d.items.map((i) => i.productId))))).slice(0, take)
      if (!ids.length) return []
      const rows = await prisma.product.findMany({ where: { id: { in: ids }, isActive: true }, select: CARD_SELECT })
      return withRatings(rows)
    }
    case 'bestSellers': {
      const rows = await prisma.product.findMany({ where: { isActive: true }, select: CARD_SELECT, orderBy: [{ soldCount: 'desc' }, { createdAt: 'desc' }], take })
      return withRatings(rows)
    }
    case 'newArrivals': {
      const rows = await prisma.product.findMany({ where: { isActive: true }, select: CARD_SELECT, orderBy: { createdAt: 'desc' }, take })
      return withRatings(rows)
    }
    case 'discount': {
      const rows = await prisma.product.findMany({
        where: { isActive: true, retailPrice: { gt: 0 } },
        select: CARD_SELECT,
        orderBy: { createdAt: 'desc' },
        take: Math.min(150, take * 6),
      })
      const cards = rows.map((r) => toCardVM(r))
      return cards.filter((c) => c.discountPct > 0).sort((a, b) => b.discountPct - a.discountPct).slice(0, take)
    }
    default:
      return []
  }
}

// ─── ক্যাটাগরি ট্রি (হেডার মেগা-মেনু) ──────────────────────────────────────────

/** লেআউট/ফুটারের জন্য হালকা গোনা — প্রতি পেজে চলে বলে মিনিমাল কুয়েরি */
export async function storeCounts(): Promise<{ products: number; customers: number; orders: number }> {
  'use cache'
  // ফুটার/হোমের সামাজিক-প্রমাণ গোনা — সামান্য পুরনো হলেও দ্রুত (ক্যাশড)
  cacheTag('store-counts')
  cacheLife({ stale: 30, revalidate: 60, expire: 300 })
  const [products, customers, orders] = await Promise.all([
    prisma.product.count({ where: { isActive: true, OR: [{ stockMode: { not: 'TRACKED' } }, { stockQty: { gt: 0 } }] } }),
    prisma.user.count({ where: { role: 'customer', isActive: true } }),
    prisma.order.count({ where: { status: { notIn: ['CANCELLED'] } } }),
  ])
  return { products, customers, orders }
}


export interface CategoryNode {
  id: string
  name: string
  slug: string
  productCount: number
  children: { id: string; name: string; slug: string; productCount: number }[]
}

export async function categoryTree(): Promise<CategoryNode[]> {
  'use cache'
  // লেআউট/মেগা-নেভ প্রতি পেজে এটা চালায় — TiDB ঘুরপাক বাঁচাতে ক্যাশ।
  // ক্যাটাগরি বদলায় বিরল — ২ মিনিট stale-while-revalidate যথেষ্ট তাজা।
  cacheTag('catalog-tree')
  cacheLife({ stale: 60, revalidate: 120, expire: 600 })
  const [parents, children] = await Promise.all([
    prisma.category.findMany({
      where: { isActive: true, parentId: null },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, name: true, nameBn: true, slug: true, _count: { select: { products: { where: { isActive: true } } } } },
    }),
    prisma.category.findMany({
      where: { isActive: true, parentId: { not: null } },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, name: true, nameBn: true, slug: true, parentId: true, _count: { select: { products: { where: { isActive: true } } } } },
    }),
  ])
  return parents.map((p) => ({
    id: p.id,
    name: p.nameBn ?? p.name,
    slug: p.slug,
    productCount: p._count.products,
    children: children
      .filter((c) => c.parentId === p.id)
      .map((c) => ({ id: c.id, name: c.nameBn ?? c.name, slug: c.slug, productCount: c._count.products })),
  }))
}

// ─── রিভিউ ──────────────────────────────────────────────────────────────────

export interface ReviewVM {
  id: string
  rating: number
  title: string | null
  comment: string | null
  /** ছবি-সহ রিভিউ — ImgBB URL-গুলো */
  images: string[]
  authorName: string
  isVerifiedPurchase: boolean
  /** false = অ্যাডমিন লুকিয়েছে — শুধু লেখক নিজে দেখছে */
  isActive: boolean
  createdAt: string
}

/**
 * রিভিউ তালিকা। visibility নিয়ম (§মডারেশন):
 *  - isActive=true → সবাই দেখে
 *  - isActive=false (অ্যাডমিন লুকিয়েছে) → শুধু রিভিউ-লেখক নিজে দেখে, লুকানো ব্যাজসহ;
 *    অন্য কাস্টমার/অতিথি দেখবে না। রেটিং সামারিতেও লুকানোটা গোনা হয় না।
 */
export async function productReviews(productId: string, page = 1, pageSize = 10, viewerId?: string): Promise<{
  items: ReviewVM[]
  total: number
  avg: number
  stars: Record<1 | 2 | 3 | 4 | 5, number>
}> {
  // ULTRA-FAST: গেস্ট-পাথ (প্রোডাক্ট পেজ-এর SSR) ক্যাশড — প্রতি ভিজিটে ৪-৫টি TiDB
  // রাউন্ড-ট্রিপ না হয়ে এজ-ক্যাশ থেকে তাত্ক্ষণিক (রিভিউ লিখলে revalidateTag ফ্রেশ করে)।
  // লগইন-ভিউয়ার-পাথ (নিজের লুকানো রিভিউ) ক্যাশ-বহির্ভূত — ব্যক্তিগত।
  if (!viewerId) return productReviewsCached(productId, page, pageSize)
  return productReviewsUncached(productId, page, pageSize, viewerId)
}

async function productReviewsCached(productId: string, page: number, pageSize: number): Promise<{
  items: ReviewVM[]; total: number; avg: number; stars: Record<1 | 2 | 3 | 4 | 5, number>
}> {
  'use cache'
  cacheTag('catalog-list')
  cacheLife({ stale: 30, revalidate: 120, expire: 600 })
  return productReviewsUncached(productId, page, pageSize)
}

async function productReviewsUncached(productId: string, page = 1, pageSize = 10, viewerId?: string): Promise<{
  items: ReviewVM[]
  total: number
  avg: number
  stars: Record<1 | 2 | 3 | 4 | 5, number>
}> {
  const visibleWhere = { productId, OR: [{ isActive: true }, ...(viewerId ? [{ isActive: false, userId: viewerId }] : [])] }
  const [rows, total, agg] = await Promise.all([
    prisma.review.findMany({
      where: visibleWhere,
      orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true, rating: true, title: true, comment: true, imagesJson: true, isVerifiedPurchase: true, isActive: true, createdAt: true,
        user: { select: { name: true, phone: true } },
      },
    }),
    prisma.review.count({ where: visibleWhere }),
    prisma.review.aggregate({ where: { productId, isActive: true }, _avg: { rating: true } }),
  ])

  // স্টার-ব্রেকডাউন (৫টি বার-চার্টের জন্য) — শুধু দৃশ্যমান (active) গুলো
  const starRows = await prisma.review.groupBy({
    by: ['rating'],
    where: { productId, isActive: true },
    _count: { _all: true },
  })
  const stars: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  for (const r of starRows) {
    if (r.rating >= 1 && r.rating <= 5) stars[r.rating as 1 | 2 | 3 | 4 | 5] = r._count._all
  }

  return {
    items: rows.map((r) => ({
      id: r.id,
      rating: r.rating,
      title: r.title,
      comment: r.comment,
      images: parseReviewImages(r.imagesJson),
      authorName: r.user?.name?.trim() || maskPhone(r.user?.phone ?? ''),
      isVerifiedPurchase: r.isVerifiedPurchase,
      isActive: r.isActive,
      createdAt: r.createdAt.toISOString(),
    })),
    total,
    avg: Math.round((agg._avg.rating ?? 0) * 10) / 10,
    stars,
  }
}

/** ছবি-সহ রিভিউ — imagesJson (ImgBB URL array) পার্স; ভুল থাকলে খালি।
 *  শুধু ImgBB হোস্ট (i.ibb.co) — আগে যেকোনো http(s) URL চলত, স্প্যাম/হটলিংক-ভেক্টর ছিল */
export function parseReviewImages(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.startsWith('[')) return []
  try {
    const arr: unknown = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    return arr
      .filter((u): u is string => typeof u === 'string' && /^https:\/\/i\.ibb\.co\//i.test(u))
      .slice(0, 5)
  } catch { return [] }
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 6) return 'গ্রাহক'
  return `${digits.slice(0, 3)}***${digits.slice(-3)}`
}

/** রিভিউ দেওয়ার যোগ্যতা — DELIVERED/চলমান অর্ডারে প্রোডাক্ট ছিল কি না */
export async function hasVerifiedPurchase(userId: string, productId: string): Promise<boolean> {
  const count = await prisma.orderItem.count({
    where: {
      productId,
      order: { customerId: userId, status: { notIn: ['CANCELLED', 'RETURNED', 'PENDING'] } },
    },
  })
  return count > 0
}

// ─── সাজেশন (সার্চ অটোকমপ্লিট) ────────────────────────────────────────────────

export async function searchSuggest(q: string): Promise<{
  products: { slug: string; title: string; image: string | null; price: number }[]
  categories: { slug: string; name: string }[]
}> {
  const term = q.trim()
  if (!term) return { products: [], categories: [] }
  return searchSuggestCached(term)
}

async function searchSuggestCached(term: string): Promise<{
  products: { slug: string; title: string; image: string | null; price: number }[]
  categories: { slug: string; name: string }[]
}> {
  'use cache'
  cacheTag('catalog-list')
  cacheLife({ stale: 60, revalidate: 180, expire: 600 })

  const [rows, cats] = await Promise.all([
    prisma.product.findMany({
      where: { isActive: true, OR: searchOr(term) },
      orderBy: [{ soldCount: 'desc' }, { createdAt: 'desc' }],
      take: 8,
      select: { slug: true, title: true, imagesJson: true, currentPrice: true },
    }),
    prisma.category.findMany({
      where: { isActive: true, OR: [{ name: { contains: term } }, { nameBn: { contains: term } }] },
      take: 4,
      select: { slug: true, name: true, nameBn: true },
    }),
  ])
  return {
    products: rows.map((r) => ({
      slug: r.slug,
      title: r.title,
      image: imagesOf(r)[0] ?? null,
      price: Number(r.currentPrice),
    })),
    categories: cats.map((c) => ({ slug: c.slug, name: c.nameBn ?? c.name })),
  }
}
// ─── প্রশ্ন-উত্তর (Daraz-স্টাইল Q&A) ──────────────────────────────────────────

export interface QuestionVM {
  id: string
  question: string
  askerName: string
  isActive: boolean // false = শুধু প্রশ্নকর্তা নিজে দেখবে (লুকানো)
  createdAt: string
  answers: { id: string; answer: string; authorName: string; authorRole: string | null; createdAt: string }[]
}

/**
 * পণ্যের প্রশ্ন-উত্তর। visibility নিয়ম:
 *  - isActive=true → সবাই দেখে
 *  - isActive=false → শুধু প্রশ্নকর্তা (viewerId) দেখে — লুকানো ব্যাজসহ
 */
export async function productQuestions(productId: string, viewerId?: string, limit = 50): Promise<QuestionVM[]> {
  // ULTRA-FAST: গেস্ট-পাথ ক্যাশড (রিভিউর মতোই) — লগইন-ভিউয়ার ব্যক্তিগত লুকানো প্রশ্ন দেখে
  if (!viewerId) return productQuestionsCached(productId, limit)
  return productQuestionsUncached(productId, viewerId, limit)
}

async function productQuestionsCached(productId: string, limit: number): Promise<QuestionVM[]> {
  'use cache'
  cacheTag('catalog-list')
  cacheLife({ stale: 30, revalidate: 120, expire: 600 })
  return productQuestionsUncached(productId, undefined, limit)
}

async function productQuestionsUncached(productId: string, viewerId?: string, limit = 50): Promise<QuestionVM[]> {
  const rows = await prisma.productQuestion.findMany({
    where: { productId, OR: [{ isActive: true }, ...(viewerId ? [{ isActive: false, userId: viewerId }] : [])] },
    orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
    take: limit,
    select: {
      id: true, question: true, isActive: true, createdAt: true,
      user: { select: { name: true, phone: true } },
      answers: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true, answer: true, createdAt: true,
          user: { select: { name: true, phone: true, role: true } },
        },
      },
    },
  })
  return rows.map((q) => ({
    id: q.id,
    question: q.question,
    askerName: q.user?.name?.trim() || maskPhone(q.user?.phone ?? ''),
    isActive: q.isActive,
    createdAt: q.createdAt.toISOString(),
    answers: q.answers.map((a) => ({
      id: a.id,
      answer: a.answer,
      authorName: a.user?.name?.trim() || maskPhone(a.user?.phone ?? ''),
      authorRole: a.user?.role ?? null,
      createdAt: a.createdAt.toISOString(),
    })),
  }))
}
