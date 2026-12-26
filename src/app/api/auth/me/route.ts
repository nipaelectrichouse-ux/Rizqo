/**
 * রিজকো — GET /api/auth/me
 * বর্তমান ইউজার + ওয়ালেট + লাইভ ডিভাইস লিস্ট (অ্যাকাউন্ট পেজে "কোথায় লগইন")
 */
import { prisma } from '@/lib/prisma'
import { fail, ok } from '@/lib/api'
import { withUser, publicUser } from '@/lib/auth/guard'

export const GET = withUser(async ({ user, sessionId }) => {
  try {
    const [wallet, sessions] = await Promise.all([
      prisma.walletAccount.findUnique({ where: { userId: user.id } }),
      prisma.deviceSession.findMany({
        where: { userId: user.id, isRevoked: false, expiresAt: { gt: new Date() } },
        orderBy: { lastActiveAt: 'desc' },
        select: { id: true, deviceId: true, deviceName: true, platform: true, lastActiveAt: true, expiresAt: true },
      }),
    ])

    return ok({
      user: publicUser(user),
      wallet: wallet
        ? { balance: wallet.balance, pendingBalance: wallet.pendingBalance, totalEarned: wallet.totalEarned }
        : null,
      sessions: sessions.map((s) => ({ ...s, current: s.id === sessionId })),
    })
  } catch (e) {
    return fail(e)
  }
})
