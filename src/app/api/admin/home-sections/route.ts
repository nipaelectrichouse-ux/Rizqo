/**
 * রিজকো — GET/PUT /api/admin/home-sections — হোম-সেকশন বিল্ডারের কনফিগ
 * (আনলিমিটেড কাস্টম সেকশন + ড্র্যাগ-অর্ডার + ভ্যারিয়েন্ট + অন/অফ)
 * growth API-র প্যাটার্নে — withUser(minRank 60) + sanitize + revalidateTag
 */
import { AppError, fail, ok, readJson } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { audit } from '@/lib/audit'
import { getHomeSections, saveHomeSections } from '@/lib/home-sections-server'
import { revalidateCatalog } from '@/lib/revalidate-catalog'

export const GET = withUser(async () => {
  try {
    return ok({ sections: await getHomeSections() })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 60 })

export const PUT = withUser(async (ctx) => {
  try {
    const body = await readJson<{ sections?: unknown }>(ctx.req)
    if (!('sections' in body)) throw new AppError(400, 'VALIDATION', 'sections দরকার')
    const saved = await saveHomeSections(body.sections)
    // home-data ট্যাগ saveHomeSections-এ রিইনভ্যালিড হয়; ব্যানার-হিরোর ভিতরের DB-ব্যানারের
    // জন্য ক্যাটালগ-ট্যাগগুলোও (ক্লায়েন্টের ব্যানার/ক্যাটাগরি তালিকা যে-কোনো সময় বদলাতে পারে)
    await revalidateCatalog()
    audit({ action: 'HOME_SECTIONS_SAVE', actorId: ctx.user.id, entityType: 'growthSetting', entityId: 'homeSections', meta: { count: saved }, deviceId: ctx.deviceId })
    return ok({ saved })
  } catch (e) {
    return fail(e)
  }
}, { minRank: 60 })
