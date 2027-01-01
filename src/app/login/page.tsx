'use client'

/**
 * রিজকো — লগইন/রেজিস্ট্রেশন (OTP নেই — ফোন + পাসওয়ার্ড §৩)
 * ?ref=RZQ-XXXXXX — রেফারেল কোডসহ ডিপ-লিংক (§৫.৯)
 */
import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useAuthStore } from '@/stores/auth'
import { useRouter, useSearchParams } from 'next/navigation'

const inputCls = 'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-base outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100 sm:text-sm'
const btnCls = 'w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:opacity-50'

const SEC_QUESTIONS = [
  'আপনার প্রথম স্কুলের নাম?',
  'শৈশবের প্রিয় খেলা কী ছিল?',
  'মায়ের জন্ম এলাকার নাম?',
  'প্রথম মোবাইলের মডেল?',
  'প্রিয় শিক্ষকের নাম?',
]

function LoginInner() {
  const router = useRouter()
  const { status, error, busy, init, login, register } = useAuthStore()
  const params = useSearchParams()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [giftTk, setGiftTk] = useState(50)
  const [giftRate, setGiftRate] = useState(1) // টোকেন→টাকা রেট — 'N টোকেন = M টাকা' মার্কেটিং-কপি সত্য রাখতে
  const [noRefNote, setNoRefNote] = useState('')
  const [f, setF] = useState({ name: '', phone: '', password: '', referralCode: '', secQuestion: SEC_QUESTIONS[0], secAnswer: '' })

  // সাইনআপ উপহারের পরিমাণ ERP-র হরমোজি কনফিগ থেকে (রেফারেল ছাড়া = ০; উপহার টোকেনে)
  useEffect(() => {
    fetch('/api/growth').then((r) => r.json()).then((j: { ok?: boolean; growth?: { signup?: { welcomeGiftPoints?: number; noReferralNote?: string }; points?: { pointsPerTaka?: number } } }) => {
      if (j.ok && j.growth?.signup) {
        if (typeof j.growth.signup.welcomeGiftPoints === 'number') setGiftTk(Math.max(0, j.growth.signup.welcomeGiftPoints))
        if (j.growth.signup.noReferralNote) setNoRefNote(j.growth.signup.noReferralNote)
      }
      if (j.ok && typeof j.growth?.points?.pointsPerTaka === 'number') setGiftRate(Math.max(1, j.growth.points.pointsPerTaka))
    }).catch(() => undefined)
  }, [])

  useEffect(() => {
    void init()
    const ref = params.get('ref')
    if (ref) {
      const t = setTimeout(() => {
        setMode('register')
        setF((p) => ({ ...p, referralCode: ref }))
      }, 0)
      return () => clearTimeout(t)
    }
  }, [init, params])

  // লগইন থাকলে অ্যাপে (?next= থাকলে সেখানে — চেকআউট/অর্ডার/উইশলিস্ট ফ্লো)
  useEffect(() => {
    if (status === 'authenticated') {
      const next = params.get('next')
      router.push(next && next.startsWith('/') ? next : '/')
    }
  }, [status, router, params])

  if (status === 'loading' || status === 'authenticated') {
    return <main className="flex flex-1 items-center justify-center p-8"><p className="animate-pulse text-neutral-500">রিজকো লোড হচ্ছে…</p></main>
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center p-4">
      <div className="mb-6 text-center">
        <h1 className="text-3xl font-bold text-teal-700">রিজকো</h1>
        <p className="text-sm font-semibold text-neutral-600">রিজকের ভাণ্ডার, সবকিছু কম দামে</p>
        <p className="text-xs text-neutral-500">রিজকো ভান্ডারে সবকিছু পাইকারি দামে</p>
      </div>

      <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex rounded-lg bg-neutral-100 p-1">
          {(['login', 'register'] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium ${mode === m ? 'bg-white text-teal-700 shadow' : 'text-neutral-500'}`}>
              {m === 'login' ? 'লগইন' : 'নতুন অ্যাকাউন্ট'}
            </button>
          ))}
        </div>

        {error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="space-y-3">
          {mode === 'register' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-600">নাম</label>
              <input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="আপনার নাম" />
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">ফোন নম্বর</label>
            <input className={inputCls} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="01712345678" inputMode="numeric" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">পাসওয়ার্ড</label>
            <input type="password" className={inputCls} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} placeholder="৮+ অক্ষর" />
          </div>
          {mode === 'register' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-600">{giftTk > 0 ? `রেফারেল কোড (ঐচ্ছিক) — কোড দিলে সাথে সাথেই উপহার 🎁 ${giftTk.toLocaleString('bn-BD')} টোকেন = ${Math.round(giftTk / giftRate).toLocaleString('bn-BD')} টাকা! ছাড়া খুললে উপহার ০` : 'রেফারেল কোড (ঐচ্ছিক)'}</label>
              <input className={inputCls} value={f.referralCode} onChange={(e) => setF({ ...f, referralCode: e.target.value.toUpperCase() })} placeholder="RZQ-XXXXXX" />
              {giftTk > 0 && noRefNote ? <p className="mt-1 text-[11px] text-neutral-400">{noRefNote}</p> : null}
            </div>
          )}
          {mode === 'register' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-600">সিকিউরিটি প্রশ্ন (পাসওয়ার্ড ভুলে গেলে / প্রথম অর্ডার ভেরিফিকেশনে লাগবে — OTP নেই)</label>
              <select className={inputCls} value={f.secQuestion} onChange={(e) => setF({ ...f, secQuestion: e.target.value })}>
                {SEC_QUESTIONS.map((qn) => <option key={qn} value={qn}>{qn}</option>)}
              </select>
              <input className={`${inputCls} mt-2`} placeholder="প্রশ্নের উত্তর (মনে রাখবেন!)" value={f.secAnswer} onChange={(e) => setF({ ...f, secAnswer: e.target.value })} />
            </div>
          )}

          <button
            className={btnCls}
            disabled={busy}
            onClick={() => void (mode === 'login'
              ? login({ phone: f.phone, password: f.password })
              : (async () => {
                  const okReg = await register({ name: f.name, phone: f.phone, password: f.password, referralCode: f.referralCode || undefined })
                  // রেজিস্ট্রেশন সফল হলে সিকিউরিটি প্রশ্ন সেট (ভেরিফিকেশন + রিসেটের জন্য)
                  if (okReg && f.secAnswer.trim()) {
                    try {
                      const { apiFetch } = await import('@/lib/api-client')
                      await apiFetch('/api/auth/security-questions', { body: { questions: [{ question: f.secQuestion, answer: f.secAnswer.trim() }] } })
                    } catch { /* পরে প্রোফাইল থেকেও সেট করা যাবে */ }
                  }
                })())}
          >
            {busy ? 'অপেক্ষা করুন…' : mode === 'login' ? 'লগইন করুন' : giftTk > 0 ? `অ্যাকাউন্ট খুলুন — রেফারেল দিলেই 🎁 ${giftTk.toLocaleString('bn-BD')} টোকেন = ${Math.round(giftTk / giftRate).toLocaleString('bn-BD')} টাকা বোনাস!` : 'অ্যাকাউন্ট খুলুন'}
          </button>

          <p className="text-center text-xs text-neutral-400">
            OTP নেই — ফোন + পাসওয়ার্ডেই ঢুকুন। পাসওয়ার্ড ভুলে গেলে লগইনের পর সিকিউরিটি প্রশ্ন সেট করুন।
          </p>
        </div>
      </div>

      <p className="mt-4 text-center text-xs text-neutral-400">
        <Link href="/" className="underline">অ্যাপে ফিরে যান</Link>
      </p>
    </main>
  )
}


export default function LoginPage() {
  return (
    <Suspense fallback={<main className="flex flex-1 items-center justify-center p-8"><p className="animate-pulse text-neutral-500">লোড হচ্ছে…</p></main>}>
      <LoginInner />
    </Suspense>
  )
}
