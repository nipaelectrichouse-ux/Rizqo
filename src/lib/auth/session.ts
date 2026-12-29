/**
 * রিজকো — DeviceSession ম্যানেজমেন্ট (§৩.৭)
 *
 * নিয়ম:
 *  - প্রতি (user, deviceId) জোড়ায় একটাই লাইভ সেশন — নতুন লগইনে পুরনো টোকেন
 *    revoke (ডিভাইস চুরি হলে যেন এক ডিভাইসে একাধিক লাইভ টোকেন না থাকে)
 *  - ৩০ দিন এক্সপায়ারি (SESSION_DAYS env)
 *  - lastActiveAt ৫ মিনিটে একবার আপডেট — প্রতি রিকুয়েস্টে write নয়
 */
import { prisma } from '@/lib/prisma'
import { generateSessionToken, hashToken } from './tokens'
import type { PushPlatform } from '@/generated/prisma/client'

const SESSION_DAYS = Number(process.env.SESSION_DAYS || 30)
const ACTIVE_WRITE_THROTTLE_MS = 300_000 // ৫ মিনিট

export interface CreatedSession {
  token: string
  expiresAt: Date
  sessionId: string
}

export async function createSession(opts: {
  userId: string
  deviceId: string
  deviceName?: string | null
  platform: PushPlatform
}): Promise<CreatedSession> {
  const { userId, deviceId, deviceName, platform } = opts

  const token = generateSessionToken()
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000)
  const data = {
    deviceName: deviceName ?? null,
    platform,
    token: hashToken(token),
    lastActiveAt: new Date(),
    expiresAt,
    isRevoked: false,
    revokedAt: null,
  }

  // @@unique([userId, deviceId]) — এক ডিভাইস = এক রো; পুরনো টোকেন রোটেট হয়।
  // একই ডিভাইসে পুনর্লগইনে revoke+create করলে unique দ্বন্দ্ব হতো (P2002)।
  const session = await prisma.deviceSession.upsert({
    where: { userId_deviceId: { userId, deviceId } },
    update: data,
    create: { userId, deviceId, ...data },
  })

  return { token, expiresAt, sessionId: session.id }
}

export interface ResolvedAuth {
  sessionId: string
  userId: string
  deviceId: string
}

/** Bearer টোকেন → লাইভ সেশন; না মিললে null (রুট স্পষ্টভাবে 401 দেবে) */
export async function resolveSession(bearerHeader: string | null): Promise<ResolvedAuth | null> {
  if (!bearerHeader?.startsWith('Bearer ')) return null
  const raw = bearerHeader.slice(7).trim()
  if (!raw || raw.length < 20) return null

  const session = await prisma.deviceSession.findUnique({
    where: { token: hashToken(raw) },
    select: { id: true, userId: true, deviceId: true, isRevoked: true, expiresAt: true, lastActiveAt: true },
  })
  if (!session || session.isRevoked || session.expiresAt.getTime() < Date.now()) return null

  // থ্রটলড হার্টবিট + স্লাইডিং মেয়াদ — সক্রিয় ইউজারের সেশন মেয়াদ এগিয়ে যায়
  // (আগে লেখা হতো কিন্তু expiresAt বাড়ত না — ৩০ দিন পর সক্রিয় ইউজারও ৪০১ খেত)
  if (Date.now() - session.lastActiveAt.getTime() > ACTIVE_WRITE_THROTTLE_MS) {
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000)
    prisma.deviceSession
      .update({ where: { id: session.id }, data: { lastActiveAt: new Date(), expiresAt } })
      .catch(() => {})
  }
  return { sessionId: session.id, userId: session.userId, deviceId: session.deviceId }
}

export async function revokeSession(sessionId: string): Promise<void> {
  await prisma.deviceSession.update({
    where: { id: sessionId },
    data: { isRevoked: true, revokedAt: new Date() },
  })
}

/** এক ইউজারের সব সেশন revoke (পাসওয়ার্ড রিসেট/চেঞ্জে) — ঐচ্ছিকভাবে বর্তমান সেশন বাদে */
export async function revokeAllSessions(userId: string, exceptSessionId?: string): Promise<void> {
  await prisma.deviceSession.updateMany({
    where: {
      userId,
      isRevoked: false,
      ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
    },
    data: { isRevoked: true, revokedAt: new Date() },
  })
}
