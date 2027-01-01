'use client'

/**
 * রিজকো — টোস্ট (zustand + সিঙ্গেল হোস্ট)
 * ব্যবহার: toast('কার্টে যোগ হয়েছে') — shop layout-এ <ToastHost/> আছে।
 */
import { create } from 'zustand'
import { useEffect } from 'react'

interface ToastState {
  msg: string | null
  kind: 'ok' | 'err'
  /** নন্স — একই মেসেজ পরপর দিলেও দ্বিতীয়বার দেখায় (আগে Object.is সমান → টোস্ট চুপ) */
  nonce: number
  show: (m: string, kind?: 'ok' | 'err') => void
}

export const useToastStore = create<ToastState>()((set) => ({
  msg: null,
  kind: 'ok',
  nonce: 0,
  show: (m, kind = 'ok') => {
    set((prev) => ({ msg: m, kind, nonce: prev.nonce + 1 }))
  },
}))

export function toast(m: string, kind: 'ok' | 'err' = 'ok'): void {
  useToastStore.getState().show(m, kind)
}

export function ToastHost(): React.ReactElement | null {
  const msg = useToastStore((s) => s.msg)
  const kind = useToastStore((s) => s.kind)
  const nonce = useToastStore((s) => s.nonce)
  useEffect(() => {
    if (!msg) return
    const t = setTimeout(() => useToastStore.getState().show(''), 2400)
    return () => clearTimeout(t)
  }, [msg, nonce])
  if (!msg) return null
  return (
    <div className="pointer-events-none fixed left-1/2 top-[calc(env(safe-area-inset-top)+3.5rem)] z-[60] -translate-x-1/2 px-4">
      {/* max-w — লম্বা টোস্ট (পণ্যের নামসহ) মোবাইলে সরু কলামে ভেঙে পড়ত; rzq-toast-in — মসৃণ এন্ট্রি */}
      <p className={`rzq-toast-in max-w-[92vw] break-words rounded-lg px-4 py-2.5 text-sm font-medium text-white shadow-lg sm:max-w-md ${kind === 'ok' ? 'bg-teal-700' : 'bg-red-600'}`}>
        {kind === 'ok' ? '✔ ' : '⚠ '}{msg}
      </p>
    </div>
  )
}
