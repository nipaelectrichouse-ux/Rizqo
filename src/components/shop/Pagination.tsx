/**
 * রিজকো — পেজিনেশন (সার্ভার — লিংক-ভিত্তিক)
 */
import Link from 'next/link'
import { bnNum } from '@/lib/format'

export function Pagination({ page, pages, params }: { page: number; pages: number; params: Record<string, string | undefined> }) {
  if (pages <= 1) return null

  const hrefFor = (pg: number): string => {
    const sp = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (v && k !== 'page') sp.set(k, v)
    }
    if (pg > 1) sp.set('page', String(pg))
    const qs = sp.toString()
    return qs ? `?${qs}` : '?'
  }

  // উইন্ডো — বর্তমান পেজের চারপাশে ২টা করে
  const nums: number[] = []
  for (let i = Math.max(1, page - 2); i <= Math.min(pages, page + 2); i++) nums.push(i)

  return (
    // মিন-হাইট ৪৪px — আঙুলের জন্য (আগে py-2 ≈ ৩৬px ছিল)
    <nav className="mt-6 flex flex-wrap items-center justify-center gap-1.5" aria-label="পেজিনেশন">
      {page > 1 && (
        <Link href={hrefFor(page - 1)} className="min-h-[44px] rounded-lg border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-600 hover:border-teal-500">
          ← আগের
        </Link>
      )}
      {!nums.includes(1) && (
        <>
          <Link href={hrefFor(1)} className="hidden min-h-[44px] items-center rounded-lg border border-neutral-300 bg-white px-4 py-2.5 text-sm sm:inline-flex hover:border-teal-500">{bnNum(1)}</Link>
          {page > 3 && <span className="hidden items-center text-neutral-400 sm:inline-flex">…</span>}
        </>
      )}
      {nums.map((n) => (
        <Link
          key={n}
          href={hrefFor(n)}
          className={`hidden min-h-[44px] items-center rounded-lg px-4 py-2.5 text-sm font-semibold sm:inline-flex ${n === page ? 'bg-teal-600 text-white' : 'border border-neutral-300 bg-white text-neutral-600 hover:border-teal-500'}`}
        >
          {bnNum(n)}
        </Link>
      ))}
      {!nums.includes(pages) && (
        <>
          {page < pages - 2 && <span className="hidden items-center text-neutral-400 sm:inline-flex">…</span>}
          <Link href={hrefFor(pages)} className="hidden min-h-[44px] items-center rounded-lg border border-neutral-300 bg-white px-4 py-2.5 text-sm sm:inline-flex hover:border-teal-500">{bnNum(pages)}</Link>
        </>
      )}
      {page < pages && (
        <Link href={hrefFor(page + 1)} className="min-h-[44px] rounded-lg border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-600 hover:border-teal-500">
          পরের →
        </Link>
      )}
    </nav>
  )
}
