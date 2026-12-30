/**
 * রিজকো — GET /api/auth/me
 * বর্তমান ইউজার + লাইভ ডিভাইস লিস্ট (অ্যাকাউন্ট পেজে "কোথায় লগইন")
 * (ওয়ালেট-সিস্টেম বাদ — প্রতি /me-কলে walletAccount কুয়েরি আর হয় না)
 */
import { prisma } from '@/lib/prisma'
import { fail, ok } from '@/lib/api'
import { withUser, publicUser } from '@/lib/auth/guard'

export const GET = withUser(async ({ user, sessionId }) => {
  try {
    const sessions = await prisma.deviceSession.findMany({
      where: { userId: user.id, isRevoked: false, expiresAt: { gt: new Date() } },
      orderBy: { lastActiveAt: 'desc' },
      select: { id: true, deviceId: true, deviceName: true, platform: true, lastActiveAt: true, expiresAt: true },
    })

    return ok({
      user: publicUser(user),
      sessions: sessions.map((s) => ({ ...s, current: s.id === sessionId })),
    })
  } catch (e) {
    return fail(e)
  }
})
