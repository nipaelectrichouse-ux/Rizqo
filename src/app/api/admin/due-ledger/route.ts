/**
 * রিজকো — /api/admin/due-ledger (§৫.৬ — বাকি খাতা / DueLedger)
 *
 * GET   — সব UNPAID/PARTIAL এন্ট্রি + কাস্টমারের বর্তমান dueBalance
 * POST  — সেটেলমেন্ট: { entryId, amount? } — নগদ/বিকাশ-নগদ গ্রহণ রেকর্ড হয়:
 *         DueLedger(paidAmount↑, status PAID/PARTIAL) + User.dueBalance↓
 *         + WalletTxn(ADJUSTMENT) + AuditLog('DUE_SETTLE')। এক ট্রানজেকশনে।
 */
import { prisma } from '@/lib/prisma'
import { fail, ok, readJson, str } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { audit } from '@/lib/audit'
import { newId } from '@/lib/id'
import { Prisma } from '@/generated/prisma/client'

export const GET = withUser(async () => {
  try {
    const entries = await prisma.dueLedger.findMany({
      where: { status: { in: ['UNPAID', 'PARTIAL'] } },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        customer: { select: { name: true, phone: true, dueBalance: true, creditLimit: true } },
        order: { select: { orderNo: true, total: true } },
      },
    })

    const totalDue = entries.reduce((sum, e) => sum.add(e.amount.sub(e.paidAmount)), new Prisma.Decimal(0))
    return ok({ entries, totalDue: totalDue.toString() })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })

interface SettleBody {
  entryId?: string
  amount?: number | string
}

export const POST = withUser(async ({ req, user, sessionId }) => {
  try {
    const body = await readJson<SettleBody>(req)
    const entryId = str(body.entryId, { field: 'এন্ট্রি আইডি', min: 5, max: 64, required: true })!
    const rawAmount = body.amount === undefined || body.amount === null ? null : Number(body.amount)
    if (rawAmount !== null && (!Number.isFinite(rawAmount) || rawAmount <= 0)) {
      return fail(new Error('পরিমাণ সঠিক টাকার মান হতে হবে'))
    }

    const entry = await prisma.dueLedger.findUnique({ where: { id: entryId } })
    if (!entry) return fail(new Error('খাতা এন্ট্রি পাওয়া যায়নি'))
    if (entry.status === 'PAID') return fail(new Error('এই এন্ট্রি আগেই পরিশোধিত'))

    const remaining = entry.amount.sub(entry.paidAmount)
    const settle = rawAmount === null ? remaining : new Prisma.Decimal(String(rawAmount))
    if (settle.lte(0) || settle.gt(remaining)) {
      return fail(new Error(`পরিশোধ ৳${remaining} এর মধ্যে হতে হবে (বাকি আছে ৳${remaining})`))
    }

    const newPaid = entry.paidAmount.add(settle)
    const now = new Date()

    await prisma.$transaction(async (tx) => {
      await tx.dueLedger.update({
        where: { id: entry.id },
        data: {
          paidAmount: newPaid,
          status: newPaid.gte(entry.amount) ? 'PAID' : 'PARTIAL',
          settledAt: newPaid.gte(entry.amount) ? now : entry.settledAt,
          updatedAt: now,
        },
      })
      await tx.user.update({
        where: { id: entry.customerId },
        data: { dueBalance: { decrement: Number(settle) } },
      })
      const account = await tx.walletAccount.findUniqueOrThrow({
        where: { userId: entry.customerId },
        select: { id: true },
      })
      await tx.walletTxn.create({
        data: {
          id: newId(),
          accountId: account.id,
          type: 'ADJUSTMENT',
          status: 'AVAILABLE',
          amount: settle,
          orderId: entry.orderId,
          idempotencyKey: `due-settle:${newId()}`,
          note: `বাকি খাতা পরিশোধ (এন্ট্রি ${entry.id.slice(0, 8)})`,
          createdAt: now,
          updatedAt: now,
        },
      })
    }, { timeout: 30_000, maxWait: 10_000 })

    await audit({
      action: 'DUE_SETTLE',
      actorId: user.id,
      entityType: 'due_ledger',
      entityId: entry.id,
      meta: { settledAmount: settle.toString(), entryAmount: entry.amount.toString(), newPaid: newPaid.toString(), sessionId },
    })

    return ok({ settled: settle.toString(), newPaid: newPaid.toString(), status: newPaid.gte(entry.amount) ? 'PAID' : 'PARTIAL' })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 50 })
