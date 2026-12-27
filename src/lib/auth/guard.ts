/**
 * রিজকো — API গার্ড + RBAC (§৭ — ৭ রোল)
 *
 * রোল র‍্যাঙ্ক: super_admin(100) > admin(80) > manager(60) >
 * staff_sales(50) = staff_warehouse(50) > rider(40) > customer(10)
 *
 * withUser(handler, { minRank? , roles? }) — টোকেন যাচাই + রোল চেক করে
 * হ্যান্ডলারকে { req, user, session } দেয়। সব error পথ একই fail() শেপে যায়।
 */
import { prisma } from '@/lib/prisma'
import { resolveSession } from './session'
import { AppError, fail } from '@/lib/api'
import type { Role, User } from '@/generated/prisma/client'

export const ROLE_RANK: Record<Role, number> = {
  super_admin: 100,
  admin: 80,
  manager: 60,
  staff_sales: 50,
  staff_warehouse: 50,
  rider: 40,
  customer: 10,
}

/** অ্যাডমিন-সাইড স্টাফ (ERP প্যানেল): rank >= 50 */
export function isStaff(role: Role): boolean {
  return ROLE_RANK[role] >= 50
}

export interface AuthedContext {
  req: Request
  user: User
  sessionId: string
  deviceId: string
}

type Handler = (ctx: AuthedContext) => Promise<Response> | Response

export function withUser(handler: Handler, opts?: { minRank?: number; roles?: Role[] }) {
  return async (req: Request): Promise<Response> => {
    try {
      const auth = await resolveSession(req.headers.get('authorization'))
      if (!auth) throw new AppError(401, 'UNAUTHORIZED', 'লগইন প্রয়োজন — সেশন এক্সপায়ার বা অবৈধ')

      const user = await prisma.user.findUnique({ where: { id: auth.userId } })
      if (!user) throw new AppError(401, 'UNAUTHORIZED', 'ইউজার আর নেই')
      if (!user.isActive || user.isBlocked) {
        throw new AppError(403, 'BLOCKED', user.blockedReason || 'অ্যাকাউন্ট সাময়িক বন্ধ — সাপোর্টে যোগাযোগ করুন')
      }

      if (opts?.roles && !opts.roles.includes(user.role)) {
        throw new AppError(403, 'FORBIDDEN', 'এই কাজের অনুমতি নেই')
      }
      if (opts?.minRank && ROLE_RANK[user.role] < opts.minRank) {
        throw new AppError(403, 'FORBIDDEN', 'এই কাজের অনুমতি নেই')
      }

      return await handler({ req, user, sessionId: auth.sessionId, deviceId: auth.deviceId })
    } catch (e) {
      return fail(e)
    }
  }
}

/** পাবলিক ইউজার শেপ — সংবেদনশীল ফিল্ড (failedLoginCount, lockedUntil…) বাদ */
export function publicUser(u: User): Record<string, unknown> {
  return {
    id: u.id,
    name: u.name,
    phone: u.phone,
    role: u.role,
    isVerified: u.isVerified,
    referralCode: u.referralCode,
    referredByUserId: u.referredByUserId,
    zoneId: u.zoneId,
    creditLimit: u.creditLimit,
    dueBalance: u.dueBalance,
    totalSaved: u.totalSaved,
    savingsStreak: u.savingsStreak,
    pointsBalance: u.pointsBalance,
    createdAt: u.createdAt,
  }
}

/**
 * ঐচ্ছিক-অথ — পাবলিক GET (রিভিউ/প্রশ্ন-উত্তর) এ লগইন-থাকলে সেই ইউজারের
 * লুকানো রো-ও দেখানোর জন্য। লগইন না থাকলে null — কখনো ব্যর্থ হয় না।
 */
export async function getUserOptional(req: Request): Promise<User | null> {
  try {
    const auth = await resolveSession(req.headers.get('authorization'))
    if (!auth) return null
    const user = await prisma.user.findUnique({ where: { id: auth.userId } })
    if (!user || !user.isActive || user.isBlocked) return null
    return user
  } catch {
    return null
  }
}
