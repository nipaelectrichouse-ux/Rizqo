'use client'

/**
 * রিজকো — শেয়ার-সিস্টেম (word-of-mouth ইঞ্জিন)
 *
 * কাস্টমার যেকোনো পণ্য বন্ধু/সোশ্যাল-মিডিয়ায় শেয়ার করতে পারে — যাতে আরেকজন কিনতে পারে:
 *  - 📤 নেটিভ শেয়ার-শিট (মোবাইলে WhatsApp/Messenger/সব ইনস্টল-অ্যাপ অটো আসে)
 *  - WhatsApp (wa.me) + Facebook + Telegram — ডেস্কটপে পপআপ
 *  - 🔗 লিংক-কপি — যেকোনো জায়গায় পেস্ট
 * প্রতিটি শেয়ার 'SHARE' ইনটেন্ট-ইভেন্টে যায় (গ্রোথ-অ্যানালিটিক্স — ট্র্যাকার নেই)।
 *
 * ProductCard-এর জন্য CardShareButton — ছোট আইকন-বাটন (নেটিভ-শেয়ার থাকলে শিট,
 * না থাকলে লিংক-কপি + টোস্ট)।
 */
import { useState } from 'react'
import { toast } from '@/components/shop/Toast'
import { enqueueIntent } from '@/lib/sync/intent'

interface ShareProps {
  productId: string
  title: string
  /** পণ্য-পাথ — যেমন '/product/xyz' (অরিজিন window.location থেকে) */
  path: string
  priceText?: string
}

function shareText(title: string, priceText?: string): string {
  return priceText ? `${title} — মাত্র ${priceText} 🛍️` : title
}

async function fireShareIntent(productId: string): Promise<void> {
  await enqueueIntent('SHARE', productId)
}

function openPopup(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer,width=640,height=520')
}

/** ফুল শেয়ার-বার — পণ্য-পেজে */
export function ShareButtons({ productId, title, path, priceText }: ShareProps) {
  const [copied, setCopied] = useState(false)
  const url = (): string => {
    if (typeof window === 'undefined') return path
    return `${window.location.origin}${path}`
  }
  const text = (): string => `${shareText(title, priceText)} — ${url()}`

  const nativeShare = async (): Promise<void> => {
    try {
      await fireShareIntent(productId)
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title, text: shareText(title, priceText), url: url() })
        toast('শেয়ার হয়েছে — বন্ধুকে ধন্যবাদ! 🎁')
        return
      }
      // নেটিভ-শেয়ার নেই (ডেস্কটপ) → কপি + হিন্ট
      await navigator.clipboard.writeText(text())
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
      toast('লিংক কপি হয়েছে — বন্ধুকে পাঠান!')
    } catch {
      /* ইউজার শেয়ার-শিট বাতিল করলে নীরব */
    }
  }

  const copyLink = async (): Promise<void> => {
    try {
      await fireShareIntent(productId)
      await navigator.clipboard.writeText(text())
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
      toast('লিংক কপি হয়েছে — বন্ধুকে পাঠান!')
    } catch {
      toast('কপি করা যায়নি', 'err')
    }
  }

  const wa = (): void => { void fireShareIntent(productId); openPopup(`https://wa.me/?text=${encodeURIComponent(text())}`) }
  const fb = (): void => { void fireShareIntent(productId); openPopup(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url())}&quote=${encodeURIComponent(shareText(title, priceText))}`) }
  const tg = (): void => { void fireShareIntent(productId); openPopup(`https://t.me/share/url?url=${encodeURIComponent(url())}&text=${encodeURIComponent(shareText(title, priceText))}`) }

  return (
    <div className="rounded-xl border border-teal-100 bg-teal-50/50 p-3">
      <p className="text-xs font-bold text-teal-800">📤 পছন্দ হলে বন্ধুকে দেখান — একসাথে কিনলে বাচবে আরও</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          onClick={() => void nativeShare()}
          className="flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2.5 text-xs font-bold text-white transition hover:bg-teal-700"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
            <path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
          </svg>
          শেয়ার করুন
        </button>
        <button onClick={wa} aria-label="WhatsApp-এ শেয়ার" className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#25D366] text-white transition hover:brightness-95">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.2 14.2c-.2.6-1.2 1.1-1.7 1.2-.4 0-.9.2-3.1-.7-2.6-1.1-4.3-3.8-4.4-4-.1-.2-1-1.4-1-2.6s.6-1.8.9-2c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .6l-.4.6c-.2.2-.3.4-.1.7.2.4.8 1.3 1.7 2.1 1.1 1 2 1.3 2.4 1.5.3.1.5.1.7-.1l.8-.9c.2-.2.4-.2.6-.1l2 1c.2.1.4.2.4.3 0 .2 0 .7-.2 1.2Z"/></svg>
        </button>
        <button onClick={fb} aria-label="Facebook-এ শেয়ার" className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#1877F2] text-white transition hover:brightness-95">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><path d="M13.5 21v-7h2.4l.4-3h-2.8V9.1c0-.9.3-1.5 1.6-1.5h1.3V5c-.2 0-1-.1-1.9-.1-1.9 0-3.2 1.2-3.2 3.3V11H8.8v3h2.5v7h2.2Z"/></svg>
        </button>
        <button onClick={tg} aria-label="Telegram-এ শেয়ার" className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#229ED9] text-white transition hover:brightness-95">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><path d="M21.9 4.6 19 19.3c-.2 1-.8 1.2-1.6.8l-4.5-3.3-2.1 2.1c-.3.3-.5.5-1 .5l.4-4.6L18.6 7c.3-.3-.1-.5-.5-.2L7.9 13.3l-4.4-1.4c-1-.3-1-1 .2-1.4l16.7-6.4c.8-.3 1.5.2 1.5 1.5Z"/></svg>
        </button>
        <button onClick={() => void copyLink()} aria-label="লিংক কপি" className={`flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-bold transition ${copied ? 'border-green-300 bg-green-50 text-green-700' : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50'}`}>
          {copied ? '✔ কপি হয়েছে' : '🔗 লিংক কপি'}
        </button>
      </div>
    </div>
  )
}

/** কার্ড-কমপ্যাক্ট — পণ্য-কার্ডের ছবির কোণে (নেটিভ-শেয়ার / কপি-ফলব্যাক) */
export function CardShareButton({ productId, title, path, priceText }: ShareProps) {
  const onShare = async (e: React.MouseEvent): Promise<void> => {
    e.preventDefault()
    e.stopPropagation()
    const url = `${window.location.origin}${path}`
    await fireShareIntent(productId)
    try {
      if (navigator.share) {
        await navigator.share({ title, text: shareText(title, priceText), url })
        return
      }
      await navigator.clipboard.writeText(`${shareText(title, priceText)} — ${url}`)
      toast('লিংক কপি হয়েছে — বন্ধুকে পাঠান!')
    } catch {
      /* বাতিল */
    }
  }
  return (
    <button
      onClick={(e) => void onShare(e)}
      aria-label="বন্ধুদের সাথে শেয়ার করুন"
      className="absolute right-1.5 top-[52px] flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-neutral-500 shadow transition hover:scale-110 hover:text-teal-700"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
        <path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
      </svg>
    </button>
  )
}
