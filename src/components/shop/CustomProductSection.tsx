/**
 * রিজকো — কাস্টম পণ্য-সেকশন (হোম বিল্ডারের 'products' টাইপ)
 * ভ্যারিয়েন্ট:
 *  - grid: গ্রিড (২/৩/৪ কলাম)
 *  - row: অনুভূমিক স্ন্যাপ-স্ক্রল (ProductRow)
 *  - spotlight: প্রথম পণ্য বড় (২×২) + বাকি গ্রিডে — 'আজকের সেরা ডিল'-স্টাইল
 *  - list: কম্প্যাক্ট তালিকা-রো (হালকা — ইমেজ+নাম+দাম)
 * সার্ভার-কম্পোনেন্ট — পণ্য-কার্ড ইতিমধ্যে ক্লায়েন্ট-আইল্যান্ড।
 */
import Link from 'next/link'
import Image from 'next/image'
import type { ProductCardVM } from '@/lib/catalog'
import type { ProductSectionLayout } from '@/lib/home-sections'
import { ProductCard, ProductRow } from './ProductCard'
import { taka, soldLabel, bnNum } from '@/lib/format'

export function CustomProductSection({
  title,
  subtitle,
  items,
  layout,
  limit,
  href,
  accent = 'bg-teal-50/60',
}: {
  title: string
  subtitle?: string
  items: ProductCardVM[]
  layout: ProductSectionLayout
  limit: number
  href?: string
  accent?: string
}) {
  if (!items.length) return null
  const shown = items.slice(0, limit)

  // রো — অনুভূমিক স্ক্রল (ProductRow = একই চেহারা)
  if (layout === 'row') {
    return <ProductRow title={title} subtitle={subtitle} items={shown} href={href} accent={accent} />
  }

  // লিস্ট — কম্প্যাক্ট রো (ট্যাপে পণ্য-পেজ; হালকা পেলোড)
  if (layout === 'list') {
    return (
      <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
        <SectionHeader title={title} subtitle={subtitle} href={href} accent={accent} />
        <ul className="divide-y divide-neutral-100">
          {shown.map((p) => (
            <li key={p.id}>
              <Link href={`/product/${p.slug}`} className="flex items-center gap-3 px-3 py-2.5 transition hover:bg-neutral-50">
                <span className="relative h-14 w-14 flex-none overflow-hidden rounded-lg bg-neutral-100">
                  {p.image ? (
                    <Image src={p.image} alt={p.title} fill sizes="56px" className="object-cover" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-lg font-bold text-neutral-400">{p.title.charAt(0)}</span>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-1 block text-sm font-semibold text-neutral-800">{p.title}</span>
                  <span className="mt-0.5 flex items-center gap-2 text-[11px] text-neutral-500">
                    {p.categoryName && <span className="truncate">{p.categoryName}</span>}
                    {soldLabel(p.soldCount) && <span className="flex-none font-semibold text-orange-600">{soldLabel(p.soldCount)}</span>}
                  </span>
                </span>
                <span className="flex-none text-right">
                  <span className="block text-sm font-bold text-teal-700">{taka(p.price)}</span>
                  {p.discountPct > 0 && <span className="block text-[10px] font-bold text-red-500">-{bnNum(p.discountPct)}%</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    )
  }

  // স্পটলাইট — প্রথম পণ্য ২×২ বড় + বাকি গ্রিডে (Daraz 'Spotlight'-ধাঁচ)
  if (layout === 'spotlight' && shown.length > 2) {
    const [first, ...rest] = shown
    return (
      <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
        <SectionHeader title={title} subtitle={subtitle} href={href} accent={accent} />
        <div className="grid grid-cols-2 gap-2.5 p-3 sm:grid-cols-3 lg:grid-cols-4">
          <div className="col-span-2 row-span-2 [&_a]:h-full">
            <ProductCard p={first} />
          </div>
          {rest.slice(0, 7).map((p) => (
            <ProductCard key={p.id} p={p} />
          ))}
        </div>
      </section>
    )
  }

  // গ্রিড (ডিফল্ট)
  return (
    <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
      <SectionHeader title={title} subtitle={subtitle} href={href} accent={accent} />
      <div className="grid grid-cols-2 gap-2.5 p-3 sm:grid-cols-3 lg:grid-cols-4">
        {shown.map((p) => (
          <ProductCard key={p.id} p={p} />
        ))}
      </div>
    </section>
  )
}

function SectionHeader({ title, subtitle, href, accent }: { title: string; subtitle?: string; href?: string; accent: string }) {
  return (
    <div className={`flex items-center justify-between gap-2 px-4 py-3 ${accent}`}>
      <div className="min-w-0">
        <h2 className="truncate text-base font-bold text-neutral-800">{title}</h2>
        {subtitle && <p className="truncate text-xs text-neutral-500">{subtitle}</p>}
      </div>
      {href && (
        <Link href={href} className="flex-none rounded-lg border border-teal-600 px-3 py-1.5 text-xs font-semibold text-teal-700 transition hover:bg-teal-600 hover:text-white">
          সব দেখুন
        </Link>
      )}
    </div>
  )
}
