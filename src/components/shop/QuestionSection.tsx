'use client'

/**
 * রিজকো — প্রশ্ন-উত্তর সেকশন (Daraz-স্টাইল Q&A)
 * কাস্টমার প্রশ্ন করে, স্টাফ/অ্যাডমিন পেজেই উত্তর দেয়।
 * অ্যাডমিন কোনো প্রশ্ন লুকালে (isActive=false) সেটা শুধু প্রশ্নকর্তা
 * নিজে দেখবে — লুকানো ব্যাজসহ; অন্য কাস্টমার/অতিথি দেখবে না।
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/components/shop/Toast'
import { bnTime } from '@/lib/format'
import type { QuestionVM } from '@/lib/catalog'

const STAFF_ROLES = ['super_admin', 'admin', 'manager', 'staff_sales', 'staff_warehouse']

export function QuestionSection({ productId, initial }: { productId: string; initial: QuestionVM[] }) {
  const { status, user } = useAuthStore()
  const [items, setItems] = useState<QuestionVM[]>(initial)
  const [askOpen, setAskOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState(false)
  const [answerDraft, setAnswerDraft] = useState<Record<string, string>>({})
  const [answeringId, setAnsweringId] = useState<string | null>(null)

  const isStaff = STAFF_ROLES.includes(user?.role ?? '')

  const refresh = useCallback(async () => {
    try {
      const { getMeta } = await import('@/lib/db')
      const token = await getMeta<string>('session_token')
      const res = await fetch(`/api/catalog/questions?productId=${encodeURIComponent(productId)}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
      const json = (await res.json()) as { ok?: boolean; questions?: QuestionVM[] }
      if (json.ok && json.questions) setItems(json.questions)
    } catch { /* অফলাইন — সার্ভার-প্রাপ্ত লিস্টই থাকবে */ }
  }, [productId])

  // লগইন/লগআউট হলে পুনরায় নিন — লগইনে নিজের লুকানো প্রশ্নও আসবে
  // (মাইক্রোটাস্কে — effect-বডিতে সরাসরি setState নয়)
  useEffect(() => {
    if (status !== 'authenticated') return
    const t = setTimeout(() => void refresh(), 0)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status])

  const ask = async (): Promise<void> => {
    if (question.trim().length < 3) { toast('প্রশ্ন অন্তত ৩ অক্ষরের লিখুন', 'err'); return }
    setAsking(true)
    try {
      const { getMeta } = await import('@/lib/db')
      const token = await getMeta<string>('session_token')
      const res = await fetch('/api/catalog/questions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ productId, question: question.trim() }),
      })
      const json = (await res.json()) as { ok?: boolean; questions?: QuestionVM[]; error?: { message: string } }
      if (json.ok) {
        if (json.questions) setItems(json.questions)
        setQuestion(''); setAskOpen(false)
        toast('প্রশ্ন জমা হয়েছে — টিম উত্তর দেবে')
      } else {
        toast(json.error?.message ?? 'প্রশ্ন জমা ব্যর্থ', 'err')
      }
    } catch {
      toast('নেটওয়ার্ক সমস্যা — আবার চেষ্টা করুন', 'err')
    }
    setAsking(false)
  }

  const answer = async (qid: string): Promise<void> => {
    const text = (answerDraft[qid] ?? '').trim()
    if (!text) { toast('উত্তর লিখুন', 'err'); return }
    setAnsweringId(qid)
    try {
      const { getMeta } = await import('@/lib/db')
      const token = await getMeta<string>('session_token')
      const res = await fetch('/api/catalog/questions/answer', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ questionId: qid, answer: text }),
      })
      const json = (await res.json()) as { ok?: boolean; error?: { message: string } }
      if (json.ok) {
        setAnswerDraft((d) => ({ ...d, [qid]: '' }))
        await refresh()
        toast('উত্তর প্রকাশিত হয়েছে ✔')
      } else {
        toast(json.error?.message ?? 'উত্তর ব্যর্থ', 'err')
      }
    } catch {
      toast('নেটওয়ার্ক সমস্যা — আবার চেষ্টা করুন', 'err')
    }
    setAnsweringId(null)
  }

  return (
    <section id="questions" className="rounded-xl border border-neutral-200 bg-white shadow-sm scroll-mt-32">
      <div className="flex items-center justify-between border-b border-neutral-100 px-4 py-3">
        <h2 className="text-base font-bold">প্রশ্ন-উত্তর <span className="text-sm font-normal text-neutral-400">({items.length.toLocaleString('bn-BD')})</span></h2>
        {status === 'authenticated' ? (
          <button
            onClick={() => setAskOpen((v) => !v)}
            className="rounded-lg border-2 border-teal-600 px-3 py-1.5 text-xs font-bold text-teal-700 transition hover:bg-teal-600 hover:text-white"
          >
            {askOpen ? 'বন্ধ করুন' : 'প্রশ্ন করুন'}
          </button>
        ) : (
          <span className="text-xs text-neutral-400">প্রশ্ন করতে <Link href="/login" className="font-semibold text-teal-700 underline">লগইন</Link> করুন</span>
        )}
      </div>

      {askOpen && status === 'authenticated' && (
        <div className="mx-4 mt-3 rounded-xl border border-teal-200 bg-teal-50/50 p-3">
          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            rows={2}
            maxLength={1000}
            placeholder="পণ্য সম্পর্কে আপনার প্রশ্ন লিখুন — যেমন: গ্যারান্টি কতদিন? ঢাকার বাইরে ডেলিভারি হয়?"
            className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-teal-500"
          />
          <button
            onClick={() => void ask()}
            disabled={asking}
            className="mt-2 rounded-lg bg-teal-600 px-5 py-2 text-sm font-bold text-white transition hover:bg-teal-700 disabled:opacity-50"
          >
            {asking ? 'জমা হচ্ছে…' : 'প্রশ্ন জমা দিন'}
          </button>
        </div>
      )}

      <ul className="divide-y divide-neutral-100 px-4 pb-2">
        {items.length === 0 && (
          <li className="py-6 text-center text-sm text-neutral-400">
            এখনো কোনো প্রশ্ন নেই — প্রথম প্রশ্নটি আপনিই করুন! টিম দ্রুত উত্তর দেয়।
          </li>
        )}
        {items.map((q) => (
          <li key={q.id} className={`py-3 ${q.isActive ? '' : 'opacity-90'}`}>
            <div className="flex items-start gap-2">
              <span className="mt-0.5 flex h-7 w-7 flex-none items-center justify-center rounded-full bg-neutral-100 text-xs font-bold text-neutral-500">প্র</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-neutral-800">
                  {q.question}
                  {!q.isActive && (
                    <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">লুকানো — শুধু আপনি দেখছেন</span>
                  )}
                </p>
                <p className="mt-0.5 text-[11px] text-neutral-400">{q.askerName} · {bnTime(q.createdAt)}</p>
              </div>
            </div>

            {/* উত্তরগুলো */}
            {q.answers.length > 0 && (
              <div className="mt-2 space-y-2 border-l-2 border-teal-200 pl-3 ml-3.5">
                {q.answers.map((a) => (
                  <div key={a.id} className="rounded-lg bg-teal-50/70 px-3 py-2">
                    <p className="text-sm text-neutral-700">{a.answer}</p>
                    {/* কে উত্তর দিয়েছে তার নাম/পদ দেখানো হয় না — শুধু "রিজকো স্টাফ উত্তর দিয়েছে" */}
                    <p className="mt-1 text-[11px] text-neutral-500">
                      {a.authorRole && a.authorRole !== 'customer' ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-teal-700">
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
                          রিজকো স্টাফ উত্তর দিয়েছে
                        </span>
                      ) : (
                        <b>{a.authorName}</b>
                      )}
                      <span className="ml-1">· {bnTime(a.createdAt)}</span>
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* স্টাফ উত্তর বক্স */}
            {isStaff && (
              <div className="mt-2 flex gap-1.5 ml-3.5">
                <input
                  value={answerDraft[q.id] ?? ''}
                  onChange={(e) => setAnswerDraft((d) => ({ ...d, [q.id]: e.target.value }))}
                  onKeyDown={(e) => { if (e.key === 'Enter') void answer(q.id) }}
                  placeholder="স্টাফ উত্তর — এখানে লিখে Enter দিন"
                  className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-3 py-1.5 text-xs outline-none focus:border-teal-500"
                />
                <button
                  onClick={() => void answer(q.id)}
                  disabled={answeringId === q.id}
                  className="flex-none rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {answeringId === q.id ? '…' : 'উত্তর দিন'}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
