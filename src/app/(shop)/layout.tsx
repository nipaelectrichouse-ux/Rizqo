/**
 * রিজকো — শপ লেআউট ((shop) রুট গ্রুপ)
 * হেডার + মেগা-নেভ + ফুটার + মোবাইল বটম-নেভ + টোস্ট — শুধু কাস্টমার পেজে।
 * admin/rider/warehouse/login এই গ্রুপের বাইরে — তাদের নিজস্ব লেআউট।
 */
import { Suspense } from 'react'
import { connection } from 'next/server'
import { Header } from '@/components/shop/Header'
import { CategoryMegaNav } from '@/components/shop/CategoryMegaNav'
import { Footer } from '@/components/shop/Footer'
import { MobileBottomNav } from '@/components/shop/MobileBottomNav'
import { ToastHost } from '@/components/shop/Toast'
import { categoryTree, storeCounts } from '@/lib/catalog'
import { getGrowth } from '@/lib/growth'

// লাইভ দাম/স্টক/ক্যাটালগ — সব শপ-পেজ ব্লকিং-ডাইনামিক (cacheComponents-এর instant prerender বন্ধ)
export const instant = false

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  await connection() // প্রতি রিকুয়েস্টে — লাইভ দাম/স্টক
  const [categories, counts, growth] = await Promise.all([categoryTree(), storeCounts(), getGrowth()])

  return (
    <div className="flex min-h-screen flex-col">
      <Header tagline={growth.taglines.secondary} />
      <Suspense fallback={<div className="h-11 border-b border-neutral-200 bg-white" />}>
        <CategoryMegaNav categories={categories} />
      </Suspense>
      <main className="mx-auto w-full max-w-7xl flex-1 px-3 pb-20 pt-4 md:px-4 md:pb-8">{children}</main>
      <Footer categories={categories} counts={counts} taglines={growth.taglines} />
      <MobileBottomNav />
      <ToastHost />
      {/* বটম-নেভের উচ্চতা মোবাইলে */}
      <div className="h-[calc(3.5rem+env(safe-area-inset-bottom))] md:hidden" />
    </div>
  )
}
