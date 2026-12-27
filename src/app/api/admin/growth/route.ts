/**
 * রিজকো — /api/admin/growth — Alex Hormozi গ্রোথ কনফিগ (ERP 'হরমোজি গ্রোথ' ট্যাব)
 *
 * GET  — বর্তমান কনফিগ (ডিফল্ট + সেভ করা ওভাররাইড মার্জ)
 * PUT  — সেকশন সেভ: { offerStack?, referral?, socialProofStrip?, trustBadges?, headings? }
 *        সেভ হলে স্টোরফ্রন্ট ক্যাশ (tag 'growth') সাথে সাথে ইনভ্যালিড — পরের রিকুয়েস্টেই নতুন ভ্যালু।
 *
 * র‍্যাঙ্ক ≥ 60 (ম্যানেজার+)
 */
import { AppError, fail, ok, readJson } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { audit } from '@/lib/audit'
import { getGrowth, saveGrowth } from '@/lib/growth'

export const GET = withUser(async () => {
  try {
    return ok({ growth: await getGrowth() })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 60 })

export const PUT = withUser(async (ctx) => {
  try {
    const body = await readJson<Record<string, unknown>>(ctx.req)
    if (!body || typeof body !== 'object') throw new AppError(400, 'VALIDATION', 'বডি অবৈধ')
    const saved = await saveGrowth(body)
    if (saved === 0) throw new AppError(400, 'VALIDATION', 'সেভ করার মতো কোনো সেকশন পাওয়া যায়নি')
    audit({ action: 'GROWTH_SAVE', actorId: ctx.user.id, entityType: 'growthSetting', entityId: 'growth', meta: { sections: Object.keys(body) }, deviceId: ctx.deviceId })
    return ok({ saved })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 60 })
