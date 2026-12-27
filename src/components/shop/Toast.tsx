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
  show: (m: string, kind?: 'ok' | 'err') => void
}

export const useToastStore = create<ToastState>()((set) => ({
  msg: null,
  kind: 'ok',
  show: (m, kind = 'ok') => {
    set({ msg: m, kind })
  },
}))

export function toast(m: string, kind: 'ok' | 'err' = 'ok'): void {
  useToastStore.getState().show(m, kind)
}

export function ToastHost(): React.ReactElement | null {
  const msg = useToastStore((s) => s.msg)
  const kind = useToastStore((s) => s.kind)
  useEffect(() => {
    if (!msg) return
    const t = setTimeout(() => useToastStore.getState().show(''), 2400)
    return () => clearTimeout(t)
  }, [msg])
  if (!msg) return null
  return (
    <div className="pointer-events-none fixed left-1/2 top-16 z-[60] -translate-x-1/2 px-4">
      <p className={`rounded-lg px-4 py-2.5 text-sm font-medium text-white shadow-lg ${kind === 'ok' ? 'bg-teal-700' : 'bg-red-600'}`}>
        {msg}
      </p>
    </div>
  )
}
