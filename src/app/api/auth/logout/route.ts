/**
 * রিজকো — POST /api/auth/logout
 * বর্তমান সেশন revoke। ক্লায়েন্ট তারপর লোকাল সেশনও মুছে দেবে।
 */
import { fail, getIp, ok } from '@/lib/api'
import { withUser } from '@/lib/auth/guard'
import { revokeSession } from '@/lib/auth/session'
import { audit } from '@/lib/audit'

export const POST = withUser(async ({ user, sessionId, req, deviceId }) => {
  try {
    await revokeSession(sessionId)
    audit({ action: 'LOGOUT', actorId: user.id, ip: getIp(req), deviceId })
    return ok({ loggedOut: true })
  } catch (e) {
    return fail(e)
  }
})
