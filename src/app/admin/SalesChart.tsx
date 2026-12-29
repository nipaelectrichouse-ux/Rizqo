'use client'

/**
 * রিজকো — SalesChart — দৈনিক বিক্রির SVG গ্রাফ (কোনো চার্ট-লাইব্রেরি ছাড়া)
 * রেভিনিউ = টিল বার, অর্ডার-সংখ্যা = অরেঞ্জ লাইন। মোবাইল-ফ্রেন্ডলি, হালকা (কোনো JS-ডিপ নেই)।
 */
import { bnNum } from '@/lib/format'

interface DayPoint {
  date: string
  revenue: number
  orders: number
}

export function SalesChart({ data }: { data: DayPoint[] }) {
  if (!data.length) return <p className="py-6 text-center text-sm text-neutral-400">ডাটা নেই</p>

  const W = 720
  const H = 240
  const PAD_L = 46
  const PAD_R = 46
  const PAD_T = 14
  const PAD_B = 26
  const innerW = W - PAD_L - PAD_R
  const innerH = H - PAD_T - PAD_B

  const maxRevenue = Math.max(...data.map((d) => d.revenue), 1)
  const maxOrders = Math.max(...data.map((d) => d.orders), 1)
  const barW = Math.max(4, (innerW / data.length) * 0.62)
  const step = innerW / data.length
  const labelEvery = Math.max(1, Math.ceil(data.length / 10))

  const yRevenue = (v: number): number => PAD_T + innerH - (v / maxRevenue) * innerH
  const yOrders = (v: number): number => PAD_T + innerH - (v / maxOrders) * innerH

  // অর্ডার-লাইনের পয়েন্ট (প্রতিদিনের ঘরের কেন্দ্র)
  const pts = data.map((d, i) => `${PAD_L + step * i + step / 2},${yOrders(d.orders).toFixed(1)}`).join(' ')
  // ০-রেখা/সর্বোচ্চ লেবেল — দুই অক্ষেই
  const gridVals = [0, 0.5, 1]

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="দৈনিক বিক্রির গ্রাফ">
      {/* গ্রিড + রেভিনিউ-অক্ষ (বাম) */}
      {gridVals.map((g) => {
        const y = yRevenue(maxRevenue * g)
        return (
          <g key={`gr-${g}`}>
            <line x1={PAD_L} x2={W - PAD_R} y1={y} y2={y} stroke="#e5e7eb" strokeWidth={1} />
            <text x={PAD_L - 6} y={y + 3.5} textAnchor="end" fontSize={9} fill="#9ca3af">
              {g === 0 ? '০' : bnNum(Math.round(maxRevenue * g))}
            </text>
            {/* অর্ডার-অক্ষ (ডান) */}
            <text x={W - PAD_R + 6} y={yOrders(maxOrders * g) + 3.5} fontSize={9} fill="#f97316">
              {bnNum(Math.round(maxOrders * g))}
            </text>
          </g>
        )
      })}

      {/* রেভিনিউ বার */}
      {data.map((d, i) => {
        const h = Math.max(d.revenue > 0 ? 3 : 1, (d.revenue / maxRevenue) * innerH)
        const x = PAD_L + step * i + (step - barW) / 2
        return (
          <rect
            key={`b-${d.date}`}
            x={x}
            y={PAD_T + innerH - h}
            width={barW}
            height={h}
            rx={2.5}
            fill={d.revenue > 0 ? '#14b8a6' : '#d1d5db'}
            opacity={0.92}
          >
            <title>{`${d.date} — রেভিনিউ ৳${bnNum(Math.round(d.revenue))} · অর্ডার ${bnNum(d.orders)}`}</title>
          </rect>
        )
      })}

      {/* অর্ডার-লাইন */}
      <polyline points={pts} fill="none" stroke="#f97316" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {data.map((d, i) => (
        <circle key={`p-${d.date}`} cx={PAD_L + step * i + step / 2} cy={yOrders(d.orders)} r={2.2} fill="#f97316">
          <title>{`${d.date} — অর্ডার ${bnNum(d.orders)}`}</title>
        </circle>
      ))}

      {/* তারিখ-লেবেল */}
      {data.map((d, i) =>
        i % labelEvery === 0 ? (
          <text key={`x-${d.date}`} x={PAD_L + step * i + step / 2} y={H - 8} textAnchor="middle" fontSize={9} fill="#9ca3af">
            {bnNum(d.date.slice(5).replace('-', '/'))}
          </text>
        ) : null,
      )}
    </svg>
  )
}
