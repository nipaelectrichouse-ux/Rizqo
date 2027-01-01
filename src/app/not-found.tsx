import Link from 'next/link'

/**
 * রিজকো — ব্র্যান্ডেড ৪০৪ (আগে Next-এর ডিফল্ট ইংরেজি 404 দেখাত — হেডার/নেভ ছাড়া
 * ইংরেজি ডেড-এন্ড)। যেকোনো ভুল/পুরনো URL-এ বাংলায় বোঝায় আর কেনাকাটায় ফেরত পাঠায়।
 */
export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-4 text-center">
      <p className="text-6xl">🔍</p>
      <h1 className="mt-3 text-2xl font-extrabold text-neutral-800">পাতাটি খুঁজে পাওয়া যায়নি</h1>
      <p className="mt-2 text-sm leading-relaxed text-neutral-500">
        লিংকটি পুরনো বা ভুল হতে পারে। চিন্তা নেই — পাইকারি দামের পুরো দোকান এক ট্যাপেই আপনার সামনে।
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
        <Link
          href="/"
          className="rounded-lg border border-teal-600 px-4 py-2.5 text-sm font-bold text-teal-700 hover:bg-teal-50"
        >
          🏠 হোমে ফিরুন
        </Link>
        <Link href="/products" className="rzq-btn-primary px-4 py-2.5 text-sm">
          🛍️ কেনাকাটা শুরু করুন
        </Link>
      </div>
    </div>
  )
}
