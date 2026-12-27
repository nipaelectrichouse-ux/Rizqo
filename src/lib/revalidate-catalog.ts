/**
 * রিজকো — ক্যাটালগ ক্যাশ ইনভ্যালিডেশন (অ্যাডমিন লেখার পর কল করতে হয়)
 *
 * স্টোরফ্রন্ট ক্যাশড ট্যাগ: catalog-list (লিস্ট/ডিটেইল/রিলেটেড/সাজেশন),
 * home-data (হোম), catalog-tree (মেগা-নেভ), store-counts (সোশ্যাল কাউন্ট)।
 * অ্যাডমিন পরিবর্তন বিরল — সব একসাথে ইনভ্যালিড করলেও খরচ নগণ্য; কিন্তু
 * পরের রিকুয়েস্ট থেকেই স্টোরফ্রন্ট নতুন ডাটা দেখায়।
 */
import { revalidateTag } from 'next/cache'

const CATALOG_TAGS = ['catalog-list', 'home-data', 'catalog-tree', 'store-counts'] as const

export function revalidateCatalog(): void {
  // Next 16: revalidateTag(tag, profile) — 'max' = সাথে সাথে পুরোপুরি ইনভ্যালিড
  for (const t of CATALOG_TAGS) revalidateTag(t, 'max')
}
