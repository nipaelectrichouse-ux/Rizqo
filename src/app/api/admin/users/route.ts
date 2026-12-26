/**
 * রিজকো — /api/admin/users — ইউজার ম্যানেজমেন্ট (ERP)
 *
 * GET   — সব ইউজার লিস্ট: ?search=, ?role=, ?includeBlocked=1, ?take=, ?skip=
 *         (নাম/ফোন সার্চ, wallet balance, dueBalance, zone, referral সহ)
 * PATCH — অ্যাকশন: { id, action }
 *         action=block        { reason? }      (rank ≥ 60)
 *         action=unblock                       (rank ≥ 60)
 *         action=setCredit    { creditLimit }  (rank ≥ 60 — বাকি সীমা)
 *         action=assignZone   { zoneId }       (rank ≥ 60)
 *         action=changeRole   { role }         (rank ≥ 80 — শুধু admin/super_admin)
 *
 * পড়া: rank ≥ 50
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, readJson, str } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { audit } from '@/lib/audit'

const ROLES = ['super_admin', 'admin', 'manager', 'staff_sales', 'staff_warehouse', 'rider', 'customer'] as const

const PUBLIC_SELECT = {
  id: true,
  name: true,
  phone: true,
  role: true,
  isActive: true,
  isVerified: true,
  isBlocked: true,
  blockedReason: true,
  referralCode: true,
  zoneId: true,
  creditLimit: true,
  dueBalance: true,
  totalSaved: true,
  createdAt: true,
  walletAccount: { select: { balance: true } },
}

export const GET = withUser(async (ctx) => {
  try {
    const req = ctx.req
    const url = new URL(req.url)
    const search = url.searchParams.get('search')?.trim() ?? ''
    const role = url.searchParams.get('role')
    const includeBlocked = url.searchParams.get('includeBlocked') === '1'
    const take = Math.min(Math.max(Number(url.searchParams.get('take') ?? 50), 1), 200)
    const skip = Math.max(Number(url.searchParams.get('skip') ?? 0), 0)

    const where: Record<string, unknown> = {}
    if (!includeBlocked) where.isBlocked = false
    if (role && (ROLES as readonly string[]).includes(role)) where.role = role
    if (search) {
      where.OR = [
        { phone: { contains: search } },
        { name: { contains: search } },
        { referralCode: { contains: search } },
      ]
    }

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where: where as never,
        select: PUBLIC_SELECT,
        orderBy: { createdAt: 'desc' },
        take,
        skip,
      }),
      prisma.user.count({ where: where as never }),
    ])
    return ok({ users, total, take, skip })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

export const PATCH = withUser(async (ctx) => {
  try {
    const body = await readJson<Record<string, unknown>>(ctx.req)
    const id = str(body.id, { field: 'id', min: 1, required: true })!
    const action = str(body.action, { field: 'action', required: true })!
    const target = await prisma.user.findUnique({ where: { id } })
    if (!target) throw new AppError(404, 'NOT_FOUND', 'ইউজার পাওয়া যায়নি')

    if (action === 'block' || action === 'unblock') {
      if (target.role === 'super_admin') throw new AppError(403, 'FORBIDDEN', 'super_admin কে ব্লক করা যাবে না')
      const reason = str(body.reason, { field: 'কারণ', max: 200 })
      const user = await prisma.user.update({
        where: { id },
        data: { isBlocked: action === 'block', blockedReason: action === 'block' ? reason ?? 'প্রশাসনিক সিদ্ধান্ত' : null, updatedAt: new Date() },
      })
      audit({ action: action === 'block' ? 'USER_BLOCK' : 'USER_UNBLOCK', actorId: ctx.user.id, entityType: 'user', entityId: id, meta: { reason } })
      return ok({ user })
    }

    if (action === 'setCredit') {
      const creditLimit = Number(body.creditLimit)
      if (!Number.isFinite(creditLimit) || creditLimit < 0) throw new AppError(400, 'VALIDATION', 'creditLimit সঠিক সংখ্যা দিন (≥ 0)')
      const user = await prisma.user.update({ where: { id }, data: { creditLimit, updatedAt: new Date() } })
      audit({ action: 'USER_SET_CREDIT', actorId: ctx.user.id, entityType: 'user', entityId: id, meta: { creditLimit } })
      return ok({ user })
    }

    if (action === 'assignZone') {
      const zoneId = str(body.zoneId, { field: 'zoneId', max: 40 })
      if (zoneId && !(await prisma.zone.findUnique({ where: { id: zoneId } }))) throw new AppError(400, 'VALIDATION', 'জোন পাওয়া যায়নি')
      const user = await prisma.user.update({ where: { id }, data: { zoneId: zoneId ?? null, updatedAt: new Date() } })
      audit({ action: 'USER_ASSIGN_ZONE', actorId: ctx.user.id, entityType: 'user', entityId: id, meta: { zoneId } })
      return ok({ user })
    }

    if (action === 'changeRole') {
      if (ctx.user.role !== 'super_admin' && ctx.user.role !== 'admin') {
        throw new AppError(403, 'FORBIDDEN', 'রোল বদলাতে admin বা super_admin হতে হবে')
      }
      const role = str(body.role, { field: 'role', required: true })!
      if (!(ROLES as readonly string[]).includes(role)) throw new AppError(400, 'VALIDATION', 'ভুল রোল')
      if (target.role === 'super_admin' && role !== 'super_admin' && ctx.user.role !== 'super_admin') {
        throw new AppError(403, 'FORBIDDEN', 'super_admin এর রোল শুধু super_admin বদলাতে পারে')
      }
      const user = await prisma.user.update({ where: { id }, data: { role: role as never, updatedAt: new Date() } })
      audit({ action: 'USER_CHANGE_ROLE', actorId: ctx.user.id, entityType: 'user', entityId: id, meta: { from: target.role, to: role } })
      return ok({ user })
    }

    throw new AppError(400, 'VALIDATION', 'অজানা action — block/unblock/setCredit/assignZone/changeRole একটি হতে হবে')
  } catch (e) {
    return fail(e)
  }
}, { minRank: 60 })
