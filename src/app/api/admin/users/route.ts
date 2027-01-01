/**
 * রিজকো — /api/admin/users — ইউজার ম্যানেজমেন্ট (ERP)
 *
 * GET   — সব ইউজার লিস্ট: ?search=, ?role=, ?includeBlocked=1, ?take=, ?skip=
 *         (নাম/ফোন সার্চ, zone, referral সহ)
 *         rank ≥ 80 (admin/super_admin) হলে `password` ফিল্ডও আসে —
 *         vault (AES-256-GCM) থেকে ডিক্রিপ্ট; পুরনো/ব্যাকফিল-না-হওয়া হলে null।
 * POST  — নতুন ইউজার তৈরি (rank ≥ 80): { name, phone, password, role, zoneId?, creditLimit? }
 *         যেকোনো রোল — customer/rider/staff_sales/staff_warehouse/manager/admin/super_admin।
 * PATCH — অ্যাকশন: { id, action }
 *         action=block        { reason? }      (rank ≥ 60)
 *         action=unblock                       (rank ≥ 60)
 *         action=setCredit    { creditLimit }  (rank ≥ 60 — বাকি সীমা)
 *         action=assignZone   { zoneId }       (rank ≥ 60)
 *         action=edit         { name?, phone? } (rank ≥ 60)
 *         action=setPassword  { password }     (rank ≥ 80 — সেশনগুলো revoke)
 *         action=delete                        (rank ≥ 80 — হিসাব থাকলে নিষেধ)
 *         action=changeRole   { role }         (rank ≥ 80 — শুধু admin/super_admin)
 *
 * পড়া: rank ≥ 50
 */
import { prisma } from '@/lib/prisma'
import { AppError, fail, ok, readJson, str } from '@/lib/api'
import { withUser, ROLE_RANK } from '@/lib/auth/guard'
import { validatePassword } from '@/lib/auth/password'
import { encryptSecret, setIdentitySecret, decryptSecret } from '@/lib/auth/vault'
import { hashPassword } from '@/lib/auth/password'
import { revokeAllSessions } from '@/lib/auth/session'
import { normalizePhone, maskPhone } from '@/lib/phone'
import { audit } from '@/lib/audit'
import { newId, newReferralCode } from '@/lib/id'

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
  pointsBalance: true,
  createdAt: true,
} as const

export const GET = withUser(async (ctx) => {
  try {
    const req = ctx.req
    const url = new URL(req.url)
    const search = url.searchParams.get('search')?.trim() ?? ''
    const role = url.searchParams.get('role')
    const includeBlocked = url.searchParams.get('includeBlocked') === '1'
    // NaN-গার্ড — ?take=abc/&skip=xyz হলে Prisma ক্র্যাশ (৫০০) হত; এখন ডিফল্টে ফিরে যায়
    const takeRaw = Number(url.searchParams.get('take') ?? 50)
    const take = Number.isFinite(takeRaw) ? Math.min(Math.max(1, Math.trunc(takeRaw)), 200) : 50
    const skipRaw = Number(url.searchParams.get('skip') ?? 0)
    const skip = Number.isFinite(skipRaw) && skipRaw > 0 ? Math.trunc(skipRaw) : 0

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

    // প্লেইনটেক্সট পাসওয়ার্ড আর লিস্টে যায় না — আগে প্রতি লিস্ট-লোডে সব ইউজারের
    // পাসওয়ার্ড ডিক্রিপ্ট হয়ে যেত (অডিট-শূন্য; এক XSS-এই সব অ্যাকাউন্ট লিক)।
    // এখন প্রতি-ইউজার রিভিল আলাদা অডিটেড action-এ (নিচে PATCH revealPassword)
    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where: where as never,
        select: { ...PUBLIC_SELECT },
        orderBy: { createdAt: 'desc' },
        take,
        skip,
      }),
      prisma.user.count({ where: where as never }),
    ])

    return ok({
      users: users.map((u) => ({
        ...u,
        // admin/super_admin পূর্ণ ফোন দেখে (R4 — vault/reveal ফিচারের সাথে সামঞ্জস্য);
        // manager-এর নিচের স্টাফ মাস্কড — পূর্ণ নম্বর লাগলে অডিটেড reveal-phone পথ আছে
        // (আগে staff_sales-ও লিস্টে সব কাস্টমারের পূর্ণ ফোন পেত — mask-ডিজাইন বাইপাস)
        phone: ROLE_RANK[ctx.user.role] >= 80 ? u.phone : maskPhone(u.phone),
      })),
      total,
      take,
      skip,
    })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

export const POST = withUser(async (ctx) => {
  try {
    if (ROLE_RANK[ctx.user.role] < 80) {
      throw new AppError(403, 'FORBIDDEN', 'নতুন ইউজার তৈরিতে admin বা super_admin হতে হবে')
    }
    const body = await readJson<Record<string, unknown>>(ctx.req)

    const name = str(body.name, { field: 'নাম', min: 2, max: 60, required: true })!.trim()
    const rawPhone = str(body.phone, { field: 'ফোন নম্বর', min: 8, max: 20, required: true })!
    const phone = normalizePhone(rawPhone)
    if (!phone) throw new AppError(400, 'VALIDATION', 'ফোন নম্বরটি সঠিক বাংলাদেশি নম্বর নয় (যেমন: 01712345678)')
    const password = str(body.password, { field: 'পাসওয়ার্ড', min: 8, max: 72, required: true })!
    const pwError = validatePassword(password)
    if (pwError) throw new AppError(400, 'VALIDATION', pwError)
    const role = str(body.role, { field: 'role', required: true })!
    if (!(ROLES as readonly string[]).includes(role)) throw new AppError(400, 'VALIDATION', 'ভুল রোল')
    // শুধু super_admin নতুন super_admin বানাতে পারবে
    if (role === 'super_admin' && ctx.user.role !== 'super_admin') {
      throw new AppError(403, 'FORBIDDEN', 'super_admin তৈরি শুধু super_admin পারবে')
    }
    const zoneId = str(body.zoneId, { field: 'zoneId', max: 40 })
    if (zoneId && !(await prisma.zone.findUnique({ where: { id: zoneId } }))) {
      throw new AppError(400, 'VALIDATION', 'জোন পাওয়া যায়নি')
    }
    const creditLimit = Number(body.creditLimit ?? 0)
    if (!Number.isFinite(creditLimit) || creditLimit < 0) {
      throw new AppError(400, 'VALIDATION', 'creditLimit সঠিক সংখ্যা দিন (≥ 0)')
    }

    const existing = await prisma.user.findUnique({ where: { phone }, select: { id: true } })
    if (existing) throw new AppError(409, 'PHONE_TAKEN', 'এই ফোন নম্বরে আগেই অ্যাকাউন্ট আছে')

    // ইউনিক referralCode জেনারেট
    let referralCode = newReferralCode()
    for (let i = 0; i < 5; i++) {
      const clash = await prisma.user.findUnique({ where: { referralCode }, select: { id: true } })
      if (!clash) break
      referralCode = newReferralCode()
    }

    const now = new Date()
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          id: newId(),
          name,
          phone,
          role: role as never,
          isVerified: true, // admin বানালেই ভেরিফায়েড ধরা হয়
          verifiedAt: now,
          referralCode,
          zoneId: zoneId ?? null,
          creditLimit,
          updatedAt: now,
        },
      })
      await tx.authIdentity.create({
        data: {
          userId: created.id,
          provider: 'phone_password',
          identifier: phone,
          secretHash: await hashPassword(password),
          secretEnc: encryptSecret(password),
          isVerified: true,
          verifiedAt: now,
          updatedAt: now,
        },
      })
      // (ওয়ালেট আর তৈরি হয় না — সিস্টেম টোকেন-ভিত্তিক)
      return created
    })

    audit({ action: 'USER_CREATE', actorId: ctx.user.id, entityType: 'user', entityId: user.id, meta: { role, phone } })
    return ok({ user: { ...user, password } })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 80 })

export const PATCH = withUser(async (ctx) => {
  try {
    const body = await readJson<Record<string, unknown>>(ctx.req)
    const id = str(body.id, { field: 'id', min: 1, required: true })!
    const action = str(body.action, { field: 'action', required: true })!
    const target = await prisma.user.findUnique({ where: { id } })
    if (!target) throw new AppError(404, 'NOT_FOUND', 'ইউজার পাওয়া যায়নি')

    // প্রিভিলেজ-এসকেলেশন বন্ধ — নিজের চেয়ে সম-বা-উঁচু র‍্যাঙ্কের টার্গেটে কোনো
    // মিউটেটিং-অ্যাকশন নয় (আগে manager(৬০) admin(৮০)-কে ব্লক/এডিট/পয়েন্ট-কাট করতে পারত;
    // শুধু super_admin-টার্গেট শিল্ড ছিল)
    if (id !== ctx.user.id && ROLE_RANK[target.role] >= ROLE_RANK[ctx.user.role]) {
      throw new AppError(403, 'FORBIDDEN', 'নিজের সম-বা-উঁচু র‍্যাঙ্কের ইউজার বদলাতে super_admin হতে হবে')
    }

    if (action === 'block' || action === 'unblock') {
      if (target.role === 'super_admin') throw new AppError(403, 'FORBIDDEN', 'super_admin কে ব্লক করা যাবে না')
      if (id === ctx.user.id) throw new AppError(400, 'VALIDATION', 'নিজেকে ব্লক করা যাবে না')
      const reason = str(body.reason, { field: 'কারণ', max: 200 })
      const user = await prisma.user.update({
        where: { id },
        data: { isBlocked: action === 'block', blockedReason: action === 'block' ? reason ?? 'প্রশাসনিক সিদ্ধান্ত' : null, updatedAt: new Date() },
      })
      audit({ action: action === 'block' ? 'USER_BLOCK' : 'USER_UNBLOCK', actorId: ctx.user.id, entityType: 'user', entityId: id, meta: { reason } })
      return ok({ user })
    }

    // রিজকো টোকেন ম্যানুয়াল সমন্বয় (+/-) — গিফট/কম্পেনসেশন; লেজারে ADJUST লেখা হয়
    if (action === 'adjustPoints') {
      const points = Math.trunc(Number(body.points))
      if (!Number.isFinite(points) || points === 0) throw new AppError(400, 'VALIDATION', 'points সঠিক পূর্ণসংখ্যা দিন (+ জমাতে / − কাটতে)')
      const note = str(body.note, { field: 'নোট', max: 120 }) ?? 'অ্যাডমিন সমন্বয়'
      // ডাবল-ক্লিকে ডাবল-ক্রেডিট ঠেকাতে ক্লায়েন্ট থেকে idemKey (≤64 chars) — না দিলে টাইমস্ট্যাম্প ফলব্যাক
      const idemKey = typeof body.idemKey === 'string' ? body.idemKey.slice(0, 64) : ''
      // অ্যাটমিক guarded হিসাব — আগে read-then-write ছিল: কনকারেন্ট অর্ডার-হুকের
      // টোকেন-কাটা/জমার মাঝখানে পড়লে ওটা চুপচাপ হারিয়ে যেত
      const now2 = new Date()
      const user = await prisma.$transaction(async (tx) => {
        if (points < 0) {
          const cut = await tx.user.updateMany({
            where: { id, pointsBalance: { gte: -points } },
            data: { pointsBalance: { decrement: -points }, updatedAt: now2 },
          })
          if (cut.count === 0) throw new AppError(400, 'VALIDATION', 'ব্যালেন্স যথেষ্ট নয় — ঋণাত্মক হবে')
        } else {
          await tx.user.update({ where: { id }, data: { pointsBalance: { increment: points }, updatedAt: now2 } })
        }
        await tx.pointTxn.create({
          data: {
            id: newId(), userId: id, type: 'ADJUST', points, idempotencyKey: `ptn-adj:${id}:${idemKey || `auto-${newId()}`}`,
            note, createdAt: now2,
          },
        })
        return tx.user.findUnique({ where: { id } })
      }, { timeout: 15_000, maxWait: 10_000 })
      audit({ action: 'USER_ADJUST_POINTS', actorId: ctx.user.id, entityType: 'user', entityId: id, meta: { points, note } })
      return ok({ user })
    }

    // পাসওয়ার্ড রিভিল (rank≥80) — প্রতি-ইউজার, প্রতি-কল অডিটেড (লিস্টে আর বাল্ক-প্লেইনটেক্সট নেই)
    if (action === 'revealPassword') {
      if (ROLE_RANK[ctx.user.role] < 80) throw new AppError(403, 'FORBIDDEN', 'পাসওয়ার্ড রিভিলে admin বা super_admin হতে হবে')
      const identity = await prisma.authIdentity.findFirst({
        where: { userId: id, provider: 'phone_password' },
        select: { secretEnc: true },
      })
      if (!identity) throw new AppError(404, 'NOT_FOUND', 'লগইন আইডেন্টিটি নেই — পাসওয়ার্ড সেট হয়নি')
      const password = decryptSecret(identity.secretEnc)
      if (!password) throw new AppError(404, 'NOT_FOUND', 'পাসওয়ার্ড ভল্টে নেই (পুরনো ইউজার — নতুন পাসওয়ার্ড সেট করুন)')
      audit({ action: 'USER_REVEAL_PASSWORD', actorId: ctx.user.id, entityType: 'user', entityId: id, meta: { phone: target.phone } })
      return ok({ password })
    }

    if (action === 'assignZone') {
      const zoneId = str(body.zoneId, { field: 'zoneId', max: 40 })
      if (zoneId && !(await prisma.zone.findUnique({ where: { id: zoneId } }))) throw new AppError(400, 'VALIDATION', 'জোন পাওয়া যায়নি')
      const user = await prisma.user.update({ where: { id }, data: { zoneId: zoneId ?? null, updatedAt: new Date() } })
      audit({ action: 'USER_ASSIGN_ZONE', actorId: ctx.user.id, entityType: 'user', entityId: id, meta: { zoneId } })
      return ok({ user })
    }

    // কাস্টমারের ঠিকানা স্টাফ স্বয়ং ম্যাপ-পিকার থেকে বসিয়ে দেবে (ফোন-অর্ডার/হেল্পডেস্ক)
    if (action === 'addLocation') {
      const lat = Number(body.lat)
      const lng = Number(body.lng)
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        throw new AppError(400, 'VALIDATION', 'ম্যাপ থেকে সঠিক পিন (lat/lng) দিন')
      }
      const loc = await prisma.customerLocation.create({
        data: {
          id: newId(),
          customerId: id,
          label: str(body.label, { field: 'লেবেল', max: 40 }) ?? 'লোকেশন',
          address: str(body.address, { field: 'ঠিকানা', max: 2000 }),
          lat,
          lng,
          accuracy: body.accuracy != null && Number.isFinite(Number(body.accuracy)) ? Number(body.accuracy) : null,
          landmarkNote: str(body.landmarkNote, { field: 'ল্যান্ডমার্ক', max: 500 }),
          receiverName: str(body.receiverName, { field: 'প্রাপক', max: 60 }),
          receiverPhone: str(body.receiverPhone, { field: 'প্রাপক ফোন', max: 20 }),
          isDefault: (await prisma.customerLocation.count({ where: { customerId: id } })) === 0,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      })
      audit({ action: 'USER_ADD_LOCATION', actorId: ctx.user.id, entityType: 'customerLocation', entityId: loc.id, meta: { userId: id, lat, lng } })
      return ok({ location: loc }, 201)
    }

    if (action === 'edit') {
      const data: Record<string, unknown> = { updatedAt: new Date() }
      const name = str(body.name, { field: 'নাম', min: 2, max: 60 })
      if (name) data.name = name.trim()
      const rawPhone = str(body.phone, { field: 'ফোন নম্বর', min: 8, max: 20 })
      if (rawPhone) {
        const phone = normalizePhone(rawPhone)
        if (!phone) throw new AppError(400, 'VALIDATION', 'ফোন নম্বরটি সঠিক নয়')
        if (phone !== target.phone) {
          const clash = await prisma.user.findUnique({ where: { phone }, select: { id: true } })
          if (clash) throw new AppError(409, 'PHONE_TAKEN', 'এই ফোন নম্বরে আগেই অ্যাকাউন্ট আছে')
          data.phone = phone
          // AuthIdentity.identifier ও একসাথে বদলাতে হয় — নইলে লগইন ভাঙবে
          await prisma.authIdentity.updateMany({
            where: { userId: id, provider: 'phone_password' },
            data: { identifier: phone, updatedAt: new Date() },
          })
        }
      }
      const user = await prisma.user.update({ where: { id }, data: data as never })
      audit({ action: 'USER_EDIT', actorId: ctx.user.id, entityType: 'user', entityId: id, meta: { name, phoneChanged: Boolean(rawPhone) } })
      return ok({ user })
    }

    if (action === 'setPassword') {
      if (ROLE_RANK[ctx.user.role] < 80) throw new AppError(403, 'FORBIDDEN', 'পাসওয়ার্ড বদলাতে admin বা super_admin হতে হবে')
      if (target.role === 'super_admin' && ctx.user.role !== 'super_admin') {
        throw new AppError(403, 'FORBIDDEN', 'super_admin এর পাসওয়ার্ড শুধু super_admin বদলাতে পারে')
      }
      const password = str(body.password, { field: 'পাসওয়ার্ড', min: 8, max: 72, required: true })!
      const pwError = validatePassword(password)
      if (pwError) throw new AppError(400, 'VALIDATION', pwError)
      const identity = await prisma.authIdentity.findFirst({
        where: { userId: id, provider: 'phone_password' },
        select: { id: true },
      })
      if (!identity) throw new AppError(404, 'NOT_FOUND', 'লগইন আইডেন্টিটি পাওয়া যায়নি — ইউজার শুধু সোশ্যাল লগইন ব্যবহার করে')
      await setIdentitySecret(identity.id, password)
      await revokeAllSessions(id) // পুরনো সেশন মৃত্যু — নতুন পাসওয়ার্ড দিয়ে ঢুকতে হবে
      audit({ action: 'USER_SET_PASSWORD', actorId: ctx.user.id, entityType: 'user', entityId: id })
      return ok({ changed: true })
    }

    if (action === 'delete') {
      if (ROLE_RANK[ctx.user.role] < 80) throw new AppError(403, 'FORBIDDEN', 'ডিলিটে admin বা super_admin হতে হবে')
      if (target.role === 'super_admin') throw new AppError(403, 'FORBIDDEN', 'super_admin কে ডিলিট করা যাবে না')
      if (id === ctx.user.id) throw new AppError(400, 'VALIDATION', 'নিজের অ্যাকাউন্ট ডিলিট করা যাবে না')

      // ব্যবসার হিসাব সংরক্ষণ — অর্ডার/বাকি/ওয়ালেট ট্রানজেকশন আছে হলে ডিলিট নয়
      const [orderCount, riderOrderCount, dueCount, txnCount, referralCount] = await Promise.all([
        prisma.order.count({ where: { customerId: id } }),
        prisma.order.count({ where: { riderId: id } }),
        prisma.dueLedger.count({ where: { customerId: id } }),
        prisma.walletTxn.count({ where: { account: { userId: id } } }),
        prisma.referral.count({ where: { OR: [{ referrerId: id }, { referredId: id }] } }),
      ])
      if (orderCount || riderOrderCount || dueCount || txnCount || referralCount) {
        throw new AppError(
          409,
          'HAS_RECORDS',
          `এই ইউজারের হিসাব আছে (অর্ডার ${orderCount + riderOrderCount}, টোকেন-লেনদেন ${txnCount}, রেফারেল ${referralCount}) — ডিলিট নয়, ব্লক করুন`,
          { counts: { orderCount, riderOrderCount, txnCount, referralCount } },
        )
      }

      // নিরাপদ হার্ড-ডিলিট — চাইল্ড রেকর্ডগুলো আগে (TiDB RTT বেশি —
      // parallel delete + ৩০সে টাইমআউট, নইলে ৫সে ডিফল্টে ট্রানজেকশন মরে যায়)
      await prisma.$transaction(async (tx) => {
        await Promise.all([
          tx.deviceSession.deleteMany({ where: { userId: id } }),
          tx.deviceToken.deleteMany({ where: { userId: id } }),
          tx.securityQuestion.deleteMany({ where: { userId: id } }),
          tx.authIdentity.deleteMany({ where: { userId: id } }),
          tx.wishlistItem.deleteMany({ where: { userId: id } }),
          tx.review.deleteMany({ where: { userId: id } }),
          tx.customerLocation.deleteMany({ where: { customerId: id } }),
          tx.notificationLog.deleteMany({ where: { userId: id } }),
          tx.priceWatch.deleteMany({ where: { userId: id } }),
          tx.savingsLog.deleteMany({ where: { userId: id } }),
          tx.intentEvent.deleteMany({ where: { customerId: id } }),
          tx.walletAccount.deleteMany({ where: { userId: id } }),
        ])
        await tx.user.delete({ where: { id } })
      }, { timeout: 30_000, maxWait: 15_000 })
      audit({ action: 'USER_DELETE', actorId: ctx.user.id, entityType: 'user', entityId: id, meta: { phone: target.phone, role: target.role } })
      return ok({ deleted: true })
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
      if (role === 'super_admin' && ctx.user.role !== 'super_admin') {
        throw new AppError(403, 'FORBIDDEN', 'super_admin বানাতে শুধু super_admin পারবে')
      }
      const user = await prisma.user.update({ where: { id }, data: { role: role as never, updatedAt: new Date() } })
      audit({ action: 'USER_CHANGE_ROLE', actorId: ctx.user.id, entityType: 'user', entityId: id, meta: { from: target.role, to: role } })
      return ok({ user })
    }

    throw new AppError(400, 'VALIDATION', 'অজানা action — block/unblock/adjustPoints/revealPassword/assignZone/edit/setPassword/delete/changeRole একটি হতে হবে')
  } catch (e) {
    return fail(e)
  }
}, { minRank: 60 })
