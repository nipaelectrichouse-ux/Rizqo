'use client'

/**
 * রিজকো — সম্প্রতি-দেখা পণ্য (Recently Viewed)
 * localStorage-এ সর্বশেষ ১২টি পণ্যের মিনি-VM জমা রাখে; PDP-তে রেকর্ড, হোম/PDP-তে রো।
 * কেনাকাটার মনস্তত্ত্ব: আগে দেখা পণ্য আবার চোখে এলে সিদ্ধান্ত দ্রুত হয় (recognition-সহজ)।
 */
import { useEffect, useState } from 'react'
import { ProductRow } from '@/components/shop/ProductCard'
import type { ProductCardVM } from '@/lib/catalog'

const KEY = 'rzq_recently_viewed_v1'
const MAX = 12

export interface RecentlyViewedItem {
  id: string
  slug: string
  title: string
  image: string | null
  price: number
  retailPrice: number
  soldCount: number
  rating: number
  reviewCount: number
  ts: number
}

function readList(): RecentlyViewedItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(raw) ? (raw as RecentlyViewedItem[]).filter((x) => x && typeof x.id === 'string') : []
  } catch { return [] }
}

function record(item: Omit<RecentlyViewedItem, 'ts'>): void {
  try {
    const list = readList().filter((x) => x.id !== item.id)
    list.unshift({ ...item, ts: Date.now() })
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)))
  } catch { /* private-mode ইত্যাদিতে localStorage বন্ধ থাকতে পারে — নিরীহ */ }
}

function toCardVM(it: RecentlyViewedItem): ProductCardVM {
  const retail = it.retailPrice > 0 ? it.retailPrice : it.price
  const save = Math.max(0, retail - it.price)
  return {
    id: it.id,
    slug: it.slug,
    title: it.title,
    titleBn: null,
    brand: null,
    image: it.image,
    images: it.image ? [it.image] : [],
    price: it.price,
    retailPrice: retail,
    discountPct: save > 0 && retail > 0 ? Math.round((save / retail) * 100) : 0,
    saveAmount: save,
    soldCount: it.soldCount,
    rating: it.rating,
    reviewCount: it.reviewCount,
    variantCount: 0,
    firstVariantId: null,
    stockLeft: null,
    stockUnlimited: true,
    categoryName: null,
    categorySlug: null,
    categoryId: null,
    tokenOnly: false,
    tokenOffer: false,
    deal: null,
  }
}

/** PDP থেকে কল — এই পণ্যটা তালিকায় জমা হয় (সবচেয়ে আগে) */
export function recordRecentlyViewed(item: Omit<RecentlyViewedItem, 'ts'>): void {
  if (typeof window === 'undefined') return
  record(item)
}

/**
 * রো-রেন্ডার — ঐচ্ছিক current দিলে প্রথমে রেকর্ড করে ও রো থেকে বাদ দেয় (PDP);
 * না দিলে শুধু তালিকা দেখায় (হোম)। খালি তালিকায় কিছুই রেন্ডার হয় না।
 */
export function RecentlyViewed({ current, tokenRate = 1 }: {
  current?: Omit<RecentlyViewedItem, 'ts'>
  tokenRate?: number
}) {
  const [items, setItems] = useState<ProductCardVM[] | null>(null)
  useEffect(() => {
    if (current) record(current)
    // setState effect-বডিতে সরাসরি নয় (cascading-render নিয়ম) — পরের ফ্রেমে পড়ি
    const raf = requestAnimationFrame(() => {
      const list = readList().filter((x) => !current || x.id !== current.id)
      setItems(list.slice(0, MAX).map(toCardVM))
    })
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id])
  if (items == null || items.length === 0) return null
  return <ProductRow title="আপনি সম্প্রতি দেখেছেন" subtitle="আবার দেখুন, সিদ্ধান্ত নিন" items={items} accent="bg-neutral-50" tokenRate={tokenRate} />
}
