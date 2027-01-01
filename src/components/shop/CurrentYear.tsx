import { cacheLife } from 'next/cache'

/**
 * রিজকো — চলতি-বছর (ফুটার কপিরাইট)
 * 'use cache' সার্ভার-কম্পোনেন্ট — cacheComponents প্রিরেন্ডারে new Date() unstable-মান
 * হত, কিন্তু ক্যাশ-ফাংশনের ভেতরে হিসাব করলে ফলাফলই ক্যাশ হয় (বছর বছরে একবার বদলায়)।
 */
export async function CurrentYear(): Promise<React.ReactElement> {
  'use cache'
  cacheLife('max')
  const year = new Date().getFullYear()
  return <>{year}</>
}
