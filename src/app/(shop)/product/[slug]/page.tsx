/**
 * রিজকো — /product/[slug] — প্রোডাক্ট বিস্তারিত (Daraz/Amazon-স্টাইল)
 * গ্যালারি + দাম-ব্লক + ভ্যারিয়েন্ট + CTA + ট্রাস্ট ব্যাজ + বর্ণনা +
 * দামের ইতিহাস + রিভিউ + সম্পর্কিত পণ্য। SEO: generateMetadata + JSON-LD।
 */
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { cacheTag } from 'next/cache'
import { prisma } from '@/lib/prisma'
import { getProductBySlug, relatedProducts, productReviews, productQuestions } from '@/lib/catalog'
import { getGrowth, fillTemplate } from '@/lib/growth'
import { Gallery } from '@/components/shop/Gallery'
import { AddToCartBox } from '@/components/shop/AddToCartBox'
import { StarRating } from '@/components/shop/StarRating'
// নিচের ফোল্ডের ভারী ইন্টার‌্যাকটিভ সেকশন dynamic import — আলাদা চাঙ্কে ভাগ হয়,
// PDP-র মূল চাঙ্ক হালকা থাকে (সার্ভার-কম্পোনেন্টে ssr:false নিষিদ্ধ — ডিফল্ট ssr-ই থাকে)
import dynamic from 'next/dynamic'
const ReviewSection = dynamic(() => import('@/components/shop/ReviewSection').then((m) => m.ReviewSection))
const QuestionSection = dynamic(() => import('@/components/shop/QuestionSection').then((m) => m.QuestionSection))
import { ProductRow } from '@/components/shop/ProductCard'
import { ShareButtons } from '@/components/shop/ShareButtons'
import { RecentlyViewed } from '@/components/shop/RecentlyViewed'
import { taka, soldLabel, bnNum, tokenAmt, dealUnitPrice } from '@/lib/format'
import { BnTime } from '@/components/shop/BnTime'

// ULTRA-FAST: প্রোডাক্ট ডাটা ক্যাশড — প্রথম ভিজিটে এজ-ক্যাশে জমে, পরের ক্লিকে তাত্ক্ষণিক
// (অ্যাডমিন দাম/স্টক বদলালে revalidateTag সাথে সাথে ফ্রেশ করে)

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  'use cache' // মেটাডেটা ক্যাশ — cacheComponents-এ প্রিরেন্ডার-সেফ
  // ক্যাটালগ-ট্যাগে ট্যাগ করা — অ্যাডমিন দাম/ছবি বদলালে অ্যাপ-মেটাডেটাও ফ্রেশ হয়
  // (আগে ট্যাগহীন ছিল — OG মেটাডেটা স্থির হয়ে যেত)
  cacheTag('catalog-list')
  const { slug } = await params
  const p = await prisma.product.findUnique({
    where: { slug },
    select: { title: true, titleBn: true, description: true, imagesJson: true, brand: true, currentPrice: true, retailPrice: true },
  })
  if (!p) return { title: 'প্রোডাক্ট পাওয়া যায়নি — রিজকো' }
  const imgs = Array.isArray(p.imagesJson) ? (p.imagesJson as string[]) : []
  return {
    title: `${p.title} — রিজকো (${p.brand ?? 'পাইকারি দাম'})`,
    description: (p.description ?? `${p.title} — রিজকোতে পাইকারি দামে`).slice(0, 160),
    openGraph: {
      title: p.title,
      description: (p.description ?? `${p.title} — পাইকারি দামে ঘরে`).slice(0, 160),
      images: imgs.length ? [imgs[0]] : undefined,
      type: 'website',
    },
  }
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const p = await getProductBySlug(slug)
  if (!p) notFound()

  const [reviews, related, questions, growth] = await Promise.all([
    productReviews(p.id),
    relatedProducts(p),
    productQuestions(p.id),
    getGrowth(),
  ])
  const os = growth.offerStack
  const tokenRate = growth.points.pointsPerTaka

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.title,
    image: p.images,
    description: p.description ?? undefined,
    brand: p.brand ? { '@type': 'Brand', name: p.brand } : undefined,
    offers: {
      '@type': 'Offer',
      priceCurrency: 'BDT',
      price: p.price,
      availability: p.stockLeft === 0 && !p.stockUnlimited ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
    },
    ...(p.reviewCount > 0
      ? {
          aggregateRating: { '@type': 'AggregateRating', ratingValue: p.rating, reviewCount: p.reviewCount },
        }
      : {}),
  }

  return (
    <div className="space-y-5">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />

      {/* ব্রেডক্রাম্প */}
      <nav className="flex flex-wrap items-center gap-1 text-xs text-neutral-500" aria-label="ব্রেডক্রাম্ব">
        <Link href="/" className="hover:text-teal-700">হোম</Link>
        <span>/</span>
        {p.categorySlug && (
          <>
            <Link href={`/category/${p.categorySlug}`} className="hover:text-teal-700">{p.categoryName}</Link>
            <span>/</span>
          </>
        )}
        <span className="text-neutral-700">{p.title}</span>
      </nav>

      {/* মেইন গ্রিড */}
      <div className="grid gap-6 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm lg:grid-cols-[420px_1fr]">
        <Gallery images={p.images} title={p.title} />

        <div className="space-y-4">
          {/* টাইটেল + ব্র্যান্ড */}
          <div>
            <h1 className="text-lg font-extrabold leading-snug text-neutral-800 md:text-xl">{p.title}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              {p.brand && (
                <span className="text-neutral-500">
                  ব্র্যান্ড: <Link href={`/products?brand=${encodeURIComponent(p.brand)}`} className="font-semibold text-teal-700 hover:underline">{p.brand}</Link>
                </span>
              )}
              {p.reviewCount > 0 ? (
                <StarRating rating={p.rating} size={13} showValue count={p.reviewCount} />
              ) : (
                <span className="text-neutral-400">এখনো রেটিং নেই</span>
              )}
              {soldLabel(p.soldCount) && <span className="text-neutral-400">{soldLabel(p.soldCount)}</span>}
            </div>
          </div>

          {/* দাম ব্লক — অরিজিনাল-ফর্ম সবসময় টাকায় (টোকেন-ডিল চললেও স্বাভাবিক দাম);
              ক্লোন-ফর্ম চালু থাকলে (p.deal.tokenOnly) নিচে টোকেন-অফার প্যানেল */}
          <div className="rounded-xl bg-neutral-50 p-4">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-3xl font-extrabold text-teal-700">{taka(p.price)}</span>
              {p.saveAmount > 0 && (
                <>
                  <span className="text-lg text-neutral-400 line-through">{taka(p.retailPrice)}</span>
                  <span className="rounded-md bg-gradient-to-r from-red-500 to-orange-500 px-2 py-0.5 text-sm font-bold text-white">-{p.discountPct.toLocaleString('bn-BD')}%</span>
                </>
              )}
            </div>
            {p.saveAmount > 0 && (
              <p className="mt-1 text-sm font-semibold text-green-700">
                বাজার দামের তুলনায় সাশ্রয় {taka(p.saveAmount)} — যত বেশি নেবেন, তত সাশ্রয়
              </p>
            )}
            {/* ক্লোন-অফার — চালু টোকেন-ডিল থাকলে ডিল-দামে টোকেন-ফর্মও কেনা যায় (বাই-বক্সে ফর্ম-বাছাই) */}
            {p.deal?.tokenOnly && (
              <div className="mt-2 rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2">
                <p className="text-xs font-bold text-teal-800">
                  🎟 এই পণ্যের <b>টোকেন-অফার</b> চলছে — টোকেনে কিনলে মাত্র{' '}
                  <b className="text-teal-700">{tokenAmt(dealUnitPrice(p.currentPrice, p.deal) * tokenRate)}</b>{' '}
                  (১৳ = {bnNum(tokenRate)} টোকেন, ডিল-দামে)
                </p>
                <p className="mt-0.5 text-[11px] text-teal-600">নিচের বাই-বক্সে &apos;🎟 টোকেনে কিনুন&apos; বেছে নিন · ডিল শেষ হলে টোকেন-অফার অটো-গায়েব</p>
              </div>
            )}
            {p.lastPriceChange && (
              <p className="mt-1.5 text-xs text-neutral-500">
                সর্বশেষ দাম বদল: {taka(p.lastPriceChange.previousPrice)} → <b className="text-teal-700">{taka(p.lastPriceChange.price)}</b>
                <span className="ml-1">(<BnTime iso={p.lastPriceChange.changedAt} />)</span>
                {p.priceDrops > 0 && <span className="ml-1 font-semibold text-green-700">· রেকর্ডে {bnNum(p.priceDrops)} বার কমেছে</span>}
              </p>
            )}
          </div>

          {/* ট্রাস্ট ব্যাজ */}
          {p.trustBadges.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {p.trustBadges.map((b) => (
                <span key={b} className="rounded-lg border border-teal-100 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-700">✔ {b}</span>
              ))}
            </div>
          )}

          {/* বাই-বক্স */}
          <AddToCartBox p={p} initialTokenRate={tokenRate} />

          {/* শেয়ার-বার — বন্ধু/সোশ্যাল-মিডিয়ায় শেয়ার (word-of-mouth লুপ; SHARE ইনটেন্ট গোনা হয়) */}
          <ShareButtons productId={p.id} title={p.title} path={`/product/${p.slug}`} priceText={taka(p.price)} />

          {/* অফার স্ট্যাক — ভ্যালু-ইকুয়েশন (Hormozi): ERP 'হরমোজি গ্রোথ' ট্যাব থেকে নিয়ন্ত্রিত */}
          {os.enabled && (
            <div className="rounded-xl border border-dashed border-orange-300 bg-gradient-to-br from-orange-50/80 to-amber-50/60 p-4">
              <p className="text-sm font-extrabold text-orange-700">{os.headline}</p>
              <ul className="mt-2 space-y-1.5 text-sm">
                <li className="flex items-start gap-2">
                  <span className="text-green-600">✔</span>
                  <span>
                    {p.deal?.tokenOnly
                      ? <><b>🎟 {tokenAmt(dealUnitPrice(p.currentPrice, p.deal) * tokenRate)}</b> টোকেন-অফার দাম — টোকেন ব্যালেন্স থাকলেই ডিল-দামে কেনা যাবে</>
                      : <><b>{taka(p.price)}</b> পাইকারি দাম{p.saveAmount > 0 ? <> — বাজার দাম {taka(p.retailPrice)} থেকে <b className="text-green-700">{taka(p.saveAmount)} সাশ্রয় ({bnNum(p.discountPct)}%)</b></> : ''}</>}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-green-600">✔</span>
                  <span>{os.codLine}</span>
                </li>
                {os.returnLine.trim() && (
                  <li className="flex items-start gap-2">
                    <span className="text-green-600">✔</span>
                    <span>{os.returnLine}</span>
                  </li>
                )}
                <li className="flex items-start gap-2">
                  <span className="text-green-600">✔</span>
                  <span>
                    {os.walletLine}
                    <Link href="/account" className="ml-1 font-semibold text-teal-700 underline">টোকেন দেখুন</Link>
                  </span>
                </li>
              </ul>
              {/* স্কারসিটি/আর্জেন্সি — থ্রেশহোল্ড + মেসেজ ERP থেকে কাস্টমাইজেবল */}
              {p.stockLeft != null && !p.stockUnlimited && p.stockLeft > 0 && p.stockLeft <= os.stockThreshold && (
                <p className="mt-2.5 rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-600">
                  {fillTemplate(os.stockMessage, { count: bnNum(p.stockLeft) })}
                </p>
              )}
              {os.socialProofEnabled && p.soldCount > 0 && (
                <p className="mt-2 text-xs font-semibold text-neutral-600">
                  {fillTemplate(os.socialProofText, {
                    sold: soldLabel(p.soldCount) ?? '',
                    reviewsPart: p.reviewCount > 0 ? ` · ${bnNum(p.reviewCount)} জন রেটিং দিয়েছে (${p.rating.toLocaleString('bn-BD')}★)` : '',
                    rating: p.rating.toLocaleString('bn-BD'),
                  })}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* বর্ণনা */}
      {p.description && (
        <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          <h2 className="mb-2 text-base font-bold">পণ্যের বিবরণ</h2>
          <p className="whitespace-pre-line text-sm leading-relaxed text-neutral-600">{p.description}</p>
        </section>
      )}

      {/* প্রশ্ন-উত্তর (Daraz-স্টাইল) — স্টাফ/অ্যাডমিন এখানেই উত্তর দেয় */}
      <QuestionSection productId={p.id} initial={questions} />

      {/* রিভিউ */}
      <ReviewSection productId={p.id} initial={reviews} />

      {/* সম্প্রতি দেখা — এই পণ্যটা তালিকায় জমা হয়, রোতে অন্যগুলো দেখায় */}
      <RecentlyViewed
        tokenRate={tokenRate}
        current={{
          id: p.id,
          slug: p.slug,
          title: p.title,
          image: p.images[0] ?? null,
          price: p.price,
          retailPrice: p.retailPrice,
          soldCount: p.soldCount,
          rating: p.rating,
          reviewCount: p.reviewCount,
        }}
      />

      {/* সম্পর্কিত পণ্য */}
      <ProductRow title="সম্পর্কিত পণ্য" subtitle="এগুলোও দেখুন" items={related} href={p.categorySlug ? `/category/${p.categorySlug}` : '/products'} accent="bg-neutral-50" tokenRate={tokenRate} />
    </div>
  )
}
