/**
 * রিজকো — ক্লায়েন্ট-সাইড ইমেজ কমপ্রেস (canvas → JPEG)
 * ১৬০০px-এ রিসাইজ + 0.82 কোয়ালিটি — Vercel-এর 4.5MB body-লিমিট আর ImgBB
 * দুটোতেই নিরাপদ। অ্যাডমিন প্রোডাক্ট-আপলোড ও কাস্টমার রিভিউ-ছবি — দুজনেই এটা ব্যবহার করে।
 */

/** bytes → base64 (chunked — বড় বাফারে String.fromCharCode স্ট্যাক-ওভারফ্লো আটকায়) */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

/** File/Blob → compressed JPEG base64 (data-URL প্রিফিক্সসহ) */
export async function compressImage(
  file: File | Blob,
  maxSide = 1600,
  quality = 0.82,
): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(1, Math.round(bitmap.width * scale))
  const h = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas সাপোর্ট নেই')
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close?.()
  return canvas.toDataURL('image/jpeg', quality)
}
