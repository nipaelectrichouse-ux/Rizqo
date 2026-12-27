/**
 * রিজকো — শপ গ্রুপের loading skeleton
 * cacheComponents/PPR-এ নেভিগেশনের সাথে সাথেই এই শেল দেখা যায় —
 * ডাইনামিক কনটেন্ট স্ট্রিম হলে বদলে যায়। ফলে বাটন/লিংক চাপলেই
 * "তাৎক্ষণিক সাড়া" — খালি সাদা স্ক্রিনে অপেক্ষা নেই।
 */
export default function ShopLoading() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="পেজ লোড হচ্ছে">
      {/* হিরো ব্যানার */}
      <div className="h-36 animate-pulse rounded-xl bg-gradient-to-r from-neutral-100 to-neutral-200 md:h-44" />
      {/* ক্যাটাগরি টাইল */}
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-neutral-100 bg-white p-3" style={{ animationDelay: `${i * 80}ms` }}>
            <div className="mx-auto h-14 w-14 animate-pulse rounded-full bg-neutral-200" />
            <div className="mx-auto mt-2 h-3 w-16 animate-pulse rounded bg-neutral-100" />
          </div>
        ))}
      </div>
      {/* প্রোডাক্ট গ্রিড */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {Array.from({ length: 12 }).map((_, i) => (
          <div key={i} className="overflow-hidden rounded-xl border border-neutral-100 bg-white" style={{ animationDelay: `${i * 60}ms` }}>
            <div className="aspect-square animate-pulse bg-neutral-100" />
            <div className="space-y-2 p-2.5">
              <div className="h-3 w-full animate-pulse rounded bg-neutral-100" />
              <div className="h-3 w-2/3 animate-pulse rounded bg-neutral-100" />
              <div className="h-3 w-1/3 animate-pulse rounded bg-neutral-100" />
              <div className="h-7 w-full animate-pulse rounded-lg bg-neutral-100" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
