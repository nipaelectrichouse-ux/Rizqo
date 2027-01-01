/**
 * রিজকো — শপ লেআউট ((shop) রুট গ্রুপ)
 * হেডার + মেগা-নেভ + ফুটার + মোবাইল বটম-নেভ + টোস্ট — শুধু কাস্টমার পেজে।
 * admin/rider/warehouse/login এই গ্রুপের বাইরে — তাদের নিজস্ব লেআউট।
 */
import { Suspense } from 'react'
import { Header } from '@/components/shop/Header'
import { CategoryMegaNav } from '@/components/shop/CategoryMegaNav'
import { Footer } from '@/components/shop/Footer'
import { MobileBottomNav } from '@/components/shop/MobileBottomNav'
import { ToastHost } from '@/components/shop/Toast'
import { categoryTree, storeCounts } from '@/lib/catalog'
import { getGrowth } from '@/lib/growth'

// ULTRA-FAST: layout আর ব্লকিং-ডাইনামিক নয় — connection() বাদ। ক্যাটালগ/কাউন্ট/গ্রোথ
// সবাই 'use cache'-কভার (stale ৩০-৬০সে), তাই শপ-শেল এখন প্রিরেন্ডার/এজ-ক্যাশ হয় —
// প্রতি ভিজিটে সার্ভার-ইনভোক + ফুল SSR-এর বিলম্ব নেই। ডাইনামিক অংশ (সার্চ-প্যারাম গ্রিড,
// রিভিউ) পেজের নিজের Suspense-এ স্ট্রিম হয়।
export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const [categories, counts, growth] = await Promise.all([categoryTree(), storeCounts(), getGrowth()])

  return (
    <div className="flex min-h-screen flex-col">
      <Header shopName={growth.site.name} tagline={growth.taglines.secondary} logoUrl={growth.site.logoUrl} />
      <Suspense fallback={<div className="h-11 border-b border-neutral-200 bg-white" />}>
        <CategoryMegaNav categories={categories} />
      </Suspense>
      {/* pb-4 — বটম-নেভ ক্লিয়ারেন্স নিচের spacer দেয়; pb-20 দ্বিতীয়বার দিলে মৃত-ফাঁকা জায়গা হত */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-3 pb-4 pt-4 md:px-4 md:pb-8">{children}</main>
      <Footer categories={categories} counts={counts} taglines={growth.taglines} />
      {/* usePathname রানটাইম-মান — Suspense-এ মোড়া, প্রিরেন্ডার-শেল আটকায় না */}
      <Suspense fallback={null}>
        <MobileBottomNav />
      </Suspense>
      <ToastHost />
      {/* বটম-নেভের উচ্চতা মোবাইলে */}
      <div className="h-[calc(3.5rem+env(safe-area-inset-bottom))] md:hidden" />
    </div>
  )
}
