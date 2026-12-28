'use client'

/**
 * রিজকো — Real-time UI হুক (§লাইভ)
 *
 * সিঙ্ক ইঞ্জিন ৮ সেকেন্ড অন্তর ডেল্টা-পুল করে; নতুন/বদলানো রো এলে
 * প্যানেলের `cb` চলে — ম্যানুয়াল রিফ্রেশ লাগে না।
 *
 * - minGapMs দিয়ে থ্রটল (প্যানেল নিজের লোড-খরচ অনুযায়ী); থ্রটলে পড়া ইভেন্ট
 *   ফেলে দেওয়া হয় না — গ্যাপ শেষ হলে পরেরটা চলে (নইলে স্ট্যাটাস-আপডেট চুপচাপ মিস হত)
 * - লুকানো ট্যাবে লিসনার চলে না (ব্যাটারি/ডেটা বাঁচাতে) — ফিরলেই সিঙ্ক+আপডেট
 */
import { useEffect } from 'react'
import { subscribeSyncApplied } from './sync/client'

/**
 * লাইভ আপডেট সাবস্ক্রিপশন — কম্পোনেন্ট আনমাউন্টে অটো unsubscribe।
 * deps বদলালে নতুন করে সাবস্ক্রাইব হয় (cb তাজা closure পায়)।
 */
export function useLiveSync(cb: (tables: string[]) => void, minGapMs = 5000, deps: unknown[] = []): void {
  useEffect(() => {
    let last = 0
    let pendingTables: string[] | null = null
    let timer: ReturnType<typeof setTimeout> | null = null

    const fire = (tables: string[]): void => {
      last = Date.now()
      pendingTables = null
      if (timer) { clearTimeout(timer); timer = null }
      cb(tables)
    }

    const unsub = subscribeSyncApplied((tables) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      const now = Date.now()
      if (now - last < minGapMs) {
        // থ্রটলে পড়লে জমিয়ে রাখো — গ্যাপ শেষ হলেই একবার চালাও
        pendingTables = Array.from(new Set([...(pendingTables ?? []), ...tables]))
        if (!timer) {
          timer = setTimeout(() => {
            timer = null
            if (pendingTables) fire(pendingTables)
          }, minGapMs - (now - last))
        }
        return
      }
      fire(tables)
    })

    return () => {
      unsub()
      if (timer) clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}
