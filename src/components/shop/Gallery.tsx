'use client'

/**
 * রিজকো — প্রোডাক্ট ইমেজ গ্যালারি (থাম্বনেইল + মেইন)
 */
import { useState } from 'react'
import { catColorOf } from '@/lib/format'

export function Gallery({ images, title }: { images: string[]; title: string }) {
  const [active, setActive] = useState(0)
  const imgs = images.length ? images : []
  return (
    <div className="flex flex-col gap-2">
      <div className={`relative aspect-square overflow-hidden rounded-xl border border-neutral-200 bg-white ${imgs.length ? '' : `bg-gradient-to-br ${catColorOf(title)}`}`}>
        {imgs.length ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imgs[active] ?? imgs[0]} alt={title} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-white">
            <span className="text-7xl font-extrabold">{title.charAt(0)}</span>
          </div>
        )}
      </div>
      {imgs.length > 1 && (
        <div className="flex gap-2 overflow-x-auto">
          {imgs.map((img, i) => (
            <button
              key={`${img.slice(-20)}-${i}`}
              onClick={() => setActive(i)}
              className={`h-16 w-16 flex-none overflow-hidden rounded-lg border-2 ${i === active ? 'border-teal-600' : 'border-neutral-200'}`}
              aria-label={`ছবি ${i + 1}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
