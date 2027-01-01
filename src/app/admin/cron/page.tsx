'use client'

/**
 * রিজকো — ক্রন প্যানেল (/admin/cron) — admin+ রোল
 *
 * ভেরসেল ফ্রি (Hobby) প্ল্যানে ক্রন দিনে ১ বার চলে — প্রতি ১৫ মিনিটের শিডিউলড
 * পুশ ওটাতে সম্ভব নয়। সমাধান: এই প্যানেলের রেডি-টু-কপি ইউআরএলগুলো ফ্রি ক্রন
 * সার্ভিসে (cron-job.org, UptimeRobot…) বসিয়ে দিন — URL-কী (?key=$CRON_SECRET)
 * ও হেডার (Bearer) দুইভাবেই সুরক্ষিত। প্যানেল থেকেই "এখনই চালান" দিয়ে হাতে
 * টেস্ট করা যায়; প্রতিটি রান AuditLog-এ CRON_RUN লিখে — "শেষ রান" বক্সে দেখায়।
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/stores/auth'
import { apiFetch, ApiError } from '@/lib/api-client'
import { roleBn } from '@/lib/format'

interface CronJobDef {
  id: string
  path: string
  nameBn: string
  descBn: string
  vercelSchedule: string
  scheduleBn: string
  externalBn: string
  resultHintBn: string
}
interface LastRun {
  at: string
  meta: Record<string, unknown> | null
}
type CronStatus = {
  secretConfigured: boolean
  cronKey: string | null
  jobs: CronJobDef[]
  lastRuns: Record<string, LastRun>
  pendingScheduled: number
  scheduledFuture: number
  serverTime: string
}

const btn = 'rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-40'
const btn2 = 'rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100'
const input = 'rounded-lg border border-neutral-300 px-2.5 py-1.5 text-base sm:text-sm'

const bnTime = (iso: unknown): string => {
  const t = Date.parse(String(iso ?? ''))
  return Number.isNaN(t) ? '' : new Date(t).toLocaleString('bn-BD', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/** শেষ রানের মেটা → ছোট বাংলা সারাংশ */
function runSummary(meta: Record<string, unknown> | null): string {
  if (!meta) return ''
  if (typeof meta.error === 'string') return `ব্যর্থ: ${meta.error}`
  const parts: string[] = []
  if ('processed' in meta) parts.push(`processed ${String(meta.processed)}`)
  if ('sent' in meta) parts.push(`sent ${String(meta.sent)}`)
  if ('changed' in meta) parts.push(`changed ${String(meta.changed)}`)
  if ('dropped' in meta) parts.push(`dropped ${String(meta.dropped)}`)
  if ('durationMs' in meta) parts.push(`${String(meta.durationMs)}ms`)
  if ('via' in meta) parts.push(`via ${String(meta.via)}`)
  return parts.join(' · ')
}

export default function CronPanel() {
  const router = useRouter()
  const { status: authStatus, user, logout, init } = useAuthStore()
  const [status, setStatus] = useState<CronStatus | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busyJob, setBusyJob] = useState<string | null>(null)
  const [manualResult, setManualResult] = useState<Record<string, Record<string, unknown>>>({})
  const [copiedJob, setCopiedJob] = useState<string | null>(null)
  const [origin, setOrigin] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<CronStatus>('/api/cron/status')
      setStatus(res)
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'স্ট্যাটাস লোড ব্যর্থ')
    }
  }, [])

  useEffect(() => {
    setOrigin(window.location.origin)
    void init() // সরাসরি /admin/cron খুললেও সেশন হাইড্রেট হয় (নইলে loading-এ আটকায়)
    void load()
  }, [load, init])

  useEffect(() => {
    if (authStatus === 'guest') router.push('/login')
  }, [authStatus])

  /** প্যানেলের সেশন দিয়েই হাতে চালান — সার্ভার অ্যাডমিন র‍্যাঙ্ক দেখে অনুমতি দেয় */
  const runNow = async (job: CronJobDef) => {
    setBusyJob(job.id)
    try {
      const res = await apiFetch<Record<string, unknown>>(job.path, { method: 'POST' })
      setManualResult((m) => ({ ...m, [job.id]: res }))
      setMsg(`${job.nameBn} চলেছে — ফলাফল নিচে`)
      await load()
    } catch (e) {
      setManualResult((m) => ({ ...m, [job.id]: { error: e instanceof ApiError ? e.message : 'ব্যর্থ' } }))
      setMsg(e instanceof ApiError ? e.message : 'রান ব্যর্থ')
    }
    setBusyJob(null)
    setTimeout(() => setMsg(null), 3000)
  }

  const copyUrl = async (job: CronJobDef) => {
    const url = `${origin}${job.path}${status?.cronKey ? `?key=${status.cronKey}` : ''}`
    try {
      await navigator.clipboard.writeText(url)
      setCopiedJob(job.id)
      setTimeout(() => setCopiedJob(null), 2000)
    } catch {
      setMsg('কপি ব্যর্থ — ইউআরএল হাতে সিলেক্ট করে কপি করুন')
      setTimeout(() => setMsg(null), 3000)
    }
  }

  if (authStatus === 'loading' || authStatus === 'guest') {
    return <main className="flex flex-1 items-center justify-center p-8"><p className="animate-pulse text-neutral-500">লোড হচ্ছে…</p></main>
  }

  return (
    <main className="mx-auto w-full max-w-4xl flex-1 p-4 pb-16">
      <header className="mb-3 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-teal-700">রিজকো ক্রন প্যানেল</h1>
          <p className="text-xs text-neutral-500">{user?.name} · {roleBn(user?.role)} · সার্ভার টাইম {status ? bnTime(status.serverTime) : '…'}</p>
        </div>
        <div className="flex items-center gap-2">
          <button className={btn2} onClick={() => void load()}>রিফ্রেশ</button>
          <button className={btn2} onClick={() => void logout()}>লগআউট</button>
        </div>
      </header>

      <p className="mb-3 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900">
        ভেরসেল ফ্রি (Hobby) প্ল্যানে ক্রন <b>দিনে ১ বার</b> সীমিত — তাই নিচের ইউআরএলগুলো কপি করে যেকোনো ফ্রি ক্রন সার্ভিসে
        (cron-job.org, UptimeRobot…) সময় ধরে বসিয়ে দিন। প্রতিটি রান অডিট লগ হয়, শেষ রানের ফলাফল এখানেই দেখা যায়।
      </p>

      {msg && <p className="mb-3 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-800">{msg}</p>}

      {status && !status.secretConfigured && (
        <div className="mb-3 rounded-lg bg-red-50 px-3 py-2.5 text-xs text-red-800">
          <b>সতর্কতা: CRON_SECRET সেট নেই</b> — ক্রন ইউআরএলগুলো এখন কারো কলা চলে। Vercel → Project → Settings →
          Environment Variables-এ একটা লম্বা র‍্যান্ডম স্ট্রিং দিন (যেমন <code className="font-mono">openssl rand -hex 32</code> এর আউটপুট),
          তারপর এই প্যানেলের ইউআরএলগুলোতে সেটা স্বয়ংক্রিয়ভাবে যুক্ত হবে। রিডিপ্লয় নিতে ভুলবেন না।
        </div>
      )}

      {status && (
        <div className="mb-4 grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-neutral-200 bg-white p-3 shadow-sm">
            <p className="text-[11px] text-neutral-400">ওভারডিউ শিডিউলড পুশ</p>
            <p className={`text-xl font-bold ${status.pendingScheduled > 0 ? 'text-amber-600' : 'text-green-600'}`}>{status.pendingScheduled}</p>
            <p className="text-[11px] text-neutral-400">{status.pendingScheduled > 0 ? 'পাঠানোর পালা হয়েছে কিন্তু জমে আছে — "শিডিউল করা পুশ" ক্রন চলছে না' : 'সব পাঠানো হয়েছে'}</p>
          </div>
          <div className="rounded-xl border border-neutral-200 bg-white p-3 shadow-sm">
            <p className="text-[11px] text-neutral-400">ভবিষ্যতে শিডিউল হয়েছে</p>
            <p className="text-xl font-bold text-neutral-800">{status.scheduledFuture}</p>
            <p className="text-[11px] text-neutral-400">কম্পোজারে সময় বেঁধে দেওয়া / নীরব-সময়ে পিছানো নোটিফিকেশন</p>
          </div>
        </div>
      )}

      {status?.jobs.map((job) => {
        const last = status.lastRuns[job.id]
        const manual = manualResult[job.id]
        const url = `${origin}${job.path}${status.cronKey ? `?key=${status.cronKey}` : ''}`
        return (
          <section key={job.id} className="mb-4 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-neutral-900">{job.nameBn}</h2>
                <p className="mt-0.5 max-w-2xl text-xs text-neutral-500">{job.descBn}</p>
              </div>
              <span className="rounded-full bg-teal-50 px-2.5 py-1 text-[11px] font-medium text-teal-700">{job.scheduleBn}</span>
            </div>

            <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
              <div><dt className="inline text-neutral-400">ভেরসেল ক্রন (UTC): </dt><dd className="inline font-mono text-neutral-700">{job.vercelSchedule}</dd></div>
              <div><dt className="inline text-neutral-400">ফ্রি সার্ভিসে সেটিং: </dt><dd className="inline text-neutral-700">{job.externalBn}</dd></div>
            </dl>

            <div className="mt-3">
              <p className="mb-1 text-[11px] font-medium text-neutral-400">ক্রন ইউআরএল (GET — কোনো হেডার ছাড়াই চলে)</p>
              <div className="flex gap-1.5">
                <input className={`${input} flex-1 bg-neutral-50 font-mono text-xs`} readOnly value={url} onFocus={(e) => e.target.select()} />
                <button className={btn2} onClick={() => void copyUrl(job)}>{copiedJob === job.id ? '✔ কপি' : 'কপি'}</button>
              </div>
              {status.cronKey && <p className="mt-1 text-[11px] text-neutral-400">হেডার-পথেও চলে: <code className="font-mono">Authorization: Bearer &lt;CRON_SECRET&gt;</code> (POST)</p>}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button className={btn} onClick={() => void runNow(job)} disabled={busyJob === job.id}>{busyJob === job.id ? 'চলছে…' : 'এখনই চালান'}</button>
              <span className="text-[11px] text-neutral-400">{job.resultHintBn}</span>
            </div>

            {(last || manual) && (
              <div className="mt-3 rounded-lg bg-neutral-50 p-2.5 text-xs">
                {last && (
                  <p className="text-neutral-700">
                    <b>শেষ রান:</b> {bnTime(last.at)}{runSummary(last.meta) ? <> — <span className="text-neutral-500">{runSummary(last.meta)}</span></> : null}
                  </p>
                )}
                {manual && (
                  <p className="mt-1 text-neutral-700">
                    <b>এখনই চালানোর ফলাফল:</b> <span className="font-mono text-[11px] text-neutral-500">{JSON.stringify(manual)}</span>
                  </p>
                )}
              </div>
            )}
            {!last && !manual && <p className="mt-3 text-xs text-neutral-400">এখনো কোনো রান রেকর্ড নেই — &quot;এখনই চালান&quot; দিয়ে টেস্ট করুন</p>}
          </section>
        )
      })}

      {status && (
        <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          <h2 className="text-sm font-bold">ফ্রি ক্রন সার্ভিসে বসানোর ধাপ (cron-job.org উদাহরণ)</h2>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-xs text-neutral-700">
            <li><a href="https://cron-job.org" target="_blank" rel="noreferrer" className="text-teal-700 underline">cron-job.org</a> — ফ্রি অ্যাকাউন্ট → Dashboard → <b>Create cronjob</b></li>
            <li>উপরের জবের ইউআরএল (কী-সহ) পেস্ট করুন</li>
            <li>Schedule: শিডিউলড পুশ = <b>Every 15 minutes</b> · অটো-দাম = <b>প্রতিদিন 04:00, টাইমজোন Asia/Dhaka</b></li>
            <li>Save করে প্রথম রান দেখুন — এই প্যানেলের &quot;শেষ রান&quot; আপডেট হয়েছে কি না মিলিয়ে নিন</li>
            <li>Notifications ট্যাবে ফেইল-অ্যালার্ট মেইল চালু রাখুন — ক্রন মরলে জানা যাবে</li>
          </ol>
          <p className="mt-2 text-[11px] text-neutral-400">
            বিকল্প ফ্রি সার্ভিস: UptimeRobot (৫ মিনিট ইন্টারভাল, GET), EasyCron, নিজের GitHub Actions schedule (public রিপো হলে ফ্রি)।
          </p>
          <div className="mt-3 overflow-x-auto rounded-lg bg-neutral-900 p-3 font-mono text-[11px] leading-relaxed text-neutral-100 [&_p]:break-all">
            <p className="text-neutral-400"># GET (কোনো হেডার নেই — সব সার্ভিসে চলে):</p>
            <p>curl &quot;{origin}/api/cron/send-scheduled?key=&lt;CRON_SECRET&gt;&quot;</p>
            <p className="mt-1.5 text-neutral-400"># হেডার (POST — cron-job.org/UptimeRobot-এর advanced সেটিং বা টার্মিনাল):</p>
            <p>curl -X POST &quot;{origin}/api/cron/auto-price&quot; -H &quot;Authorization: Bearer &lt;CRON_SECRET&gt;&quot;</p>
          </div>
        </section>
      )}

      <p className="mt-6 text-center text-xs text-neutral-400">
        <Link href="/admin" className="underline">ERP প্যানেল</Link> · <Link href="/" className="underline">কাস্টমার অ্যাপ</Link>
      </p>
    </main>
  )
}
