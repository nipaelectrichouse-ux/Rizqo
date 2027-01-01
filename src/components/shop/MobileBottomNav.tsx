'use client'

/**
 * রিজকো — মোবাইল বটম নেভিগেশন (Daraz-স্টাইল ৫-ট্যাব)
 *
 * প্রতি ট্যাবের নিজস্ব রঙ — কোন বাটনে কী আছে প্রথম চোখেই বোঝা যায়:
 * হোম(সবুজ) · শপ(কমলা) · কার্ট(লাল-ব্যাজ) · অর্ডার(নীল) · প্রোফাইল(বেগুনি)।
 * 'ক্যাটাগরি' বদলে এখন 'শপ' — ব্যবহারকারীর ভাষায়।
 */
import { usePathname } from 'next/navigation'
import Link from 'next/link'
import { useCartStore, cartTotals } from '@/stores/cart'
import { useAuthStore } from '@/stores/auth'

const TABS = [
  { href: '/', label: 'হোম', icon: 'M3 10.5 12 3l9 7.5M5 9.5V21h14V9.5', on: 'text-emerald-600', chip: 'bg-emerald-50' },
  { href: '/products', label: 'শপ', icon: 'M4 6h16l-1.5 12.5a2 2 0 0 1-2 1.5h-9a2 2 0 0 1-2-1.5L4 6zM8 6V4a4 4 0 0 1 8 0v2', on: 'text-orange-600', chip: 'bg-orange-50' },
  { href: '/cart', label: 'কার্ট', icon: 'M2.5 3h2l2.6 12.5a1.5 1.5 0 0 0 1.5 1.2h9.4a1.5 1.5 0 0 0 1.5-1.2L21.5 7H6', on: 'text-rose-600', chip: 'bg-rose-50' },
  { href: '/orders', label: 'অর্ডার', icon: 'M9 5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2', on: 'text-blue-600', chip: 'bg-blue-50' },
  { href: '/account', label: 'প্রোফাইল', icon: 'M4 21c0-4 3.6-7 8-7s8 3 8 7M12 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8z', on: 'text-violet-600', chip: 'bg-violet-50' },
]

export function MobileBottomNav() {
  const pathname = usePathname()
  const { count } = cartTotals(useCartStore((s) => s.items))
  const { status } = useAuthStore()

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-30 flex border-t border-neutral-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
      {TABS.map((t) => {
        const active = t.href === '/' ? pathname === '/' : pathname.startsWith(t.href)
        return (
          <Link key={t.href} href={t.href} prefetch={true} className={`relative flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-bold transition-colors ${active ? `${t.on}` : 'text-neutral-600'}`}>
            <span className={`flex h-7 w-11 items-center justify-center rounded-full transition-colors ${active ? t.chip : ''}`}>
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={t.icon} /></svg>
            </span>
            {t.label}
            {t.href === '/cart' && count > 0 && (
              <span key={count} className="rzq-pop absolute right-[12%] top-0.5 rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">{count.toLocaleString('bn-BD')}</span>
            )}
            {t.href === '/account' && status === 'guest' && (
              <span className="absolute right-[22%] top-1 h-2 w-2 rounded-full bg-orange-500" />
            )}
          </Link>
        )
      })}
    </nav>
  )
}
