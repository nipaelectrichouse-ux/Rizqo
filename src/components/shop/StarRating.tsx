/**
 * রিজকো — স্টার রেটিং (pure — সার্ভার ও ক্লায়েন্ট দুটোতেই চলে)
 * width% ওভারলে দিয়ে ভগ্নাংশ রেটিংও দেখায়।
 */
export function StarRating({
  rating,
  size = 14,
  showValue = false,
  count,
  className = '',
}: {
  rating: number
  size?: number
  showValue?: boolean
  count?: number
  className?: string
}) {
  const pct = Math.round((Math.min(5, Math.max(0, rating)) / 5) * 100)
  return (
    <span className={`inline-flex items-center gap-1 ${className}`} title={`${rating.toLocaleString('bn-BD')}/৫`}>
      <span className="relative inline-block leading-none" style={{ fontSize: size }}>
        <span className="text-neutral-300">★★★★★</span>
        <span className="absolute left-0 top-0 overflow-hidden whitespace-nowrap text-amber-500" style={{ width: `${pct}%` }}>
          {'★★★★★'}
        </span>
      </span>
      {showValue && <span className="text-xs font-semibold text-amber-600">{rating.toLocaleString('bn-BD')}</span>}
      {count != null && <span className="text-xs text-neutral-400">({count.toLocaleString('bn-BD')})</span>}
    </span>
  )
}
