/**
 * রিজকো — লিস্টিং/হোম পেজের স্ট্রিমিং স্কেলেটন
 *
 * cacheComponents প্যাটার্ন: পেজ-শেল তাত্ক্ষণিক দেখায় (এজ ক্যাশ থেকে),
 * ডাইনামিক ডাটা Suspense-এ স্ট্রিম হয় — খালি স্থানে এই স্কেলেটন বসে।
 * ফলে হোম/ক্যাটাগরি/সার্চ/প্রোডাক্ট বাটনে ক্লিক করলে UI সাথে সাথেই বদলায়।
 */

function CardSkeleton(): React.JSX.Element {
  return (
    <div className="rounded-xl border border-neutral-100 bg-white p-2 shadow-sm">
      <div className="aspect-square w-full animate-pulse rounded-lg bg-neutral-100" />
      <div className="mt-2 h-3 w-4/5 animate-pulse rounded bg-neutral-100" />
      <div className="mt-1.5 h-3 w-1/2 animate-pulse rounded bg-neutral-100" />
      <div className="mt-2 flex items-center justify-between">
        <div className="h-4 w-16 animate-pulse rounded bg-teal-50" />
        <div className="h-3 w-10 animate-pulse rounded bg-neutral-100" />
      </div>
    </div>
  )
}

export function BrowserSkeleton({ heading }: { heading?: string }): React.JSX.Element {
  return (
    <div className="space-y-3">
      {heading && (
        <div className="flex items-center justify-between">
          <div className="h-6 w-40 animate-pulse rounded bg-neutral-100" />
        </div>
      )}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => <CardSkeleton key={i} />)}
      </div>
      <p className="py-2 text-center text-xs text-neutral-400">লোড হচ্ছে…</p>
    </div>
  )
}
