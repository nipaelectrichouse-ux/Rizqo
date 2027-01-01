/**
 * রিজকো — ফুটার (Daraz-স্টাইল — কলাম + পেমেন্ট ব্যাজ)
 * ট্রাস্ট-লাইনগুলো ERP 'হরমোজি গ্রোথ' ট্যাবের ফুটার-সেকশন থেকে আসে —
 * অ্যাডমিন যেকোনো লাইন বদলাতে/মুছতে পারেন (আগে হার্ডকোড ছিল)।
 */
import Link from 'next/link'
import type { CategoryNode } from '@/lib/catalog'
import { getGrowth } from '@/lib/growth'
import { CurrentYear } from '@/components/shop/CurrentYear'

export async function Footer({ categories, counts, taglines }: { categories: CategoryNode[]; counts: { products: number; customers: number; orders: number }; taglines?: { primary: string; secondary: string } }) {
  const growth = await getGrowth()
  const tg = taglines ?? growth.taglines
  const footerBadges = growth.footer.enabled ? growth.footer.badges : []
  return (
    <footer className="mt-10 border-t border-neutral-800 bg-neutral-900 text-neutral-300">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-4">
        {/* কাস্টমার কেয়ার */}
        <div>
          <h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-white">কাস্টমার সেবা</h3>
          <ul className="space-y-2 text-sm">
            <li><Link href="/orders" className="hover:text-white">অর্ডার ট্র্যাকিং</Link></li>
            <li><Link href="/account" className="hover:text-white">আমার অ্যাকাউন্ট</Link></li>
            <li><Link href="/wishlist" className="hover:text-white">পছন্দের তালিকা</Link></li>
            <li><Link href="/login" className="hover:text-white">লগইন / রেজিস্ট্রেশন</Link></li>
          </ul>
        </div>
        {/* ক্যাটাগরি */}
        <div>
          <h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-white">ক্যাটাগরি</h3>
          <ul className="space-y-2 text-sm">
            {categories.slice(0, 6).map((c) => (
              <li key={c.id}><Link href={`/category/${c.slug}`} className="hover:text-white">{c.name}</Link></li>
            ))}
            <li><Link href="/products" className="text-teal-400 hover:text-teal-300">সব পণ্য দেখুন →</Link></li>
          </ul>
        </div>
        {/* রিজকো সম্পর্কে */}
        <div>
          <h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-white">রিজকো সম্পর্কে</h3>
          <p className="text-sm leading-relaxed">
            <b className="text-teal-300">{tg.primary}</b> — পাইকারি গোডাউন থেকে সরাসরি আপনার ঘরে।
            <b className="text-teal-300">{tg.secondary}</b>। প্রতিটি অর্ডারে বাজার-দামের তুলনায় কত সাশ্রয় হলো, সেটাই আমরা গুনে দেখাই।
          </p>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-neutral-800 p-2">
              <p className="text-base font-bold text-teal-400">{counts.products.toLocaleString('bn-BD')}</p>
              <p className="text-[10px]">পণ্য</p>
            </div>
            <div className="rounded-lg bg-neutral-800 p-2">
              <p className="text-base font-bold text-teal-400">{counts.customers.toLocaleString('bn-BD')}</p>
              <p className="text-[10px]">গ্রাহক</p>
            </div>
            <div className="rounded-lg bg-neutral-800 p-2">
              <p className="text-base font-bold text-teal-400">{counts.orders.toLocaleString('bn-BD')}</p>
              <p className="text-[10px]">অর্ডার</p>
            </div>
          </div>
        </div>
        {/* পেমেন্ট */}
        <div>
          <h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-white">পেমেন্ট ও ডেলিভারি</h3>
          <div className="flex flex-wrap gap-2">
            <span className="rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-xs font-semibold">ক্যাশ অন ডেলিভারি</span>
            <span className="rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-xs font-semibold">টোকেন রিওয়ার্ড</span>
          </div>
          {footerBadges.length > 0 && (
            <ul className="mt-4 space-y-1.5 text-xs text-neutral-400">
              {footerBadges.map((b) => <li key={b}>{b}</li>)}
            </ul>
          )}
        </div>
      </div>
      <div className="border-t border-neutral-800">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-4 text-xs text-neutral-500 sm:flex-row">
          <p>© <CurrentYear /> রিজকো — সর্বস্বত্ব সংরক্ষিত</p>
          <p>Next.js · TiDB · Vercel দিয়ে তৈরি</p>
        </div>
      </div>
    </footer>
  )
}
