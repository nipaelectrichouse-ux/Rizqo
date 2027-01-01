/**
 * রিজকো — হোম-সেকশন ইঞ্জিন: সার্ভার রিড/সেভ (prisma + cache)
 * 'home-data' ট্যাগ ব্যবহার করে — revalidateCatalog() কল হলেই হোম সেকশন-কনফিগও ফ্রেশ।
 */
import { prisma } from '@/lib/prisma'
import { cacheLife, cacheTag, revalidateTag } from 'next/cache'
import { HOME_SECTIONS_DEFAULTS, sanitizeHomeSections, type HomeSection } from '@/lib/home-sections'

const KEY = 'homeSections'

async function buildHomeSectionsUncached(): Promise<HomeSection[]> {
  const row = await prisma.growthSetting.findUnique({ where: { key: KEY } })
  const raw: unknown = row?.value
  const list = Array.isArray(raw) ? raw : (raw as { sections?: unknown } | null)?.sections
  const clean = sanitizeHomeSections(list)
  // ফাঁকা/ভাঙা কনফিগ = ডিফল্ট হোম (খালি হোম কখনো নয়)
  return clean.length ? clean : [...HOME_SECTIONS_DEFAULTS]
}

/** হোম-পেজের সেকশন-কনফিগ — ক্যাশড (tag 'home-data', stale ৩০সে) */
export async function getHomeSections(): Promise<HomeSection[]> {
  'use cache'
  cacheTag('home-data')
  cacheLife({ stale: 30, revalidate: 120, expire: 600 })
  return buildHomeSectionsUncached()
}

/** ERP সেভ — সাথে সাথে হোম ফ্রেশ (revalidateTag) */
export async function saveHomeSections(input: unknown): Promise<number> {
  const clean = sanitizeHomeSections(input)
  const value = { sections: clean } as never
  await prisma.growthSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value },
    update: { value, updatedAt: new Date() },
  })
  revalidateTag('home-data', 'max')
  return clean.length
}
