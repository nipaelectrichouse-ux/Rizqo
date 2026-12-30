'use client'

/**
 * রিজকো — /wishlist — পছন্দের তালিকা (অনলাইন REST /api/wishlist)
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/stores/auth'
import { useWishlistStore } from '@/stores/wishlist'
import { apiFetch } from '@/lib/api-client'
import type { ProductCardVM } from '@/lib/catalog'
import { ProductCard } from '@/components/shop/ProductCard'

export default function WishlistPage() {
  const router = useRouter()
  const { status } = useAuthStore()
  const [items, setItems] = useState<ProductCardVM[]>([])
  const [loaded, setLoaded] = useState(false)
  const [tokenRate, setTokenRate] = useState(10)

  // টোকেন-অনলি পণ্যের সঠিক টোকেন-দামের রেট (ক্যাশড এন্ডপয়েন্ট — প্রায় ফ্রি)
  useEffect(() => {
    apiFetch<{ growth?: { points?: { pointsPerTaka?: number } } }>('/api/growth', { timeoutMs: 8000 })
      .then((g) => {
        const r = Number(g.growth?.points?.pointsPerTaka)
        if (Number.isFinite(r) && r >= 1) setTokenRate(r)
      })
      .catch(() => {})
  }, [])

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ items?: (ProductCardVM & { wishId: string })[] }>('/api/wishlist', { auth: true, timeoutMs: 10000 })
      setItems(res.items ?? [])
      // স্টোরের ids আপডেট — হার্ট-ব্যাজ সিঙ্ক থাকে
      useWishlistStore.setState({ ids: new Set((res.items ?? []).map((i) => i.id)), loaded: true })
    } catch { /* অফলাইন */ }
    setLoaded(true)
  }, [])

  useEffect(() => {
    if (status === 'guest') { router.replace('/login?next=/wishlist'); return }
    if (status === 'authenticated') {
      const t = setTimeout(() => { void load() }, 0)
      return () => clearTimeout(t)
    }
  }, [status, router, load])

  // হার্ট টগল হলে তালিকা রিফ্রেশ (ProductCard স্টোরে ids বদলায়)
  const idsSize = useWishlistStore((s) => s.ids.size)
  const prevSizeRef = useRef<number | null>(null)
  useEffect(() => {
    const prev = prevSizeRef.current
    prevSizeRef.current = idsSize
    if (prev != null && idsSize < prev && loaded) void load()
  }, [idsSize, loaded, load])

  if (status !== 'authenticated') {
    return <p className="animate-pulse py-16 text-center text-sm text-neutral-500">লোড হচ্ছে…</p>
  }

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-extrabold text-neutral-800">পছন্দের তালিকা <span className="text-sm font-normal text-neutral-400">({items.length.toLocaleString('bn-BD')})</span></h1>

      {!loaded ? (
        <p className="animate-pulse py-10 text-center text-sm text-neutral-500">লোড হচ্ছে…</p>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-300 p-10 text-center">
          <p className="text-4xl">❤️</p>
          <p className="mt-2 text-sm font-semibold text-neutral-600">পছন্দের তালিকা খালি</p>
          <p className="mt-1 text-xs text-neutral-400">পণ্যের হার্ট বাটনে চাপ দিয়ে এখানে সেভ করুন</p>
          <Link href="/products" className="mt-4 inline-block rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-700">পণ্য ব্রাউজ করুন</Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-5">
          {items.map((p) => (
            <ProductCard key={p.id} p={p} tokenRate={tokenRate} />
          ))}
        </div>
      )}
    </div>
  )
}
