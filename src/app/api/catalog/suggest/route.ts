/**
 * রিজকো — /api/catalog/suggest — সার্চ অটোকমপ্লিট (পাবলিক)
 * GET ?q=… → প্রোডাক্ট সাজেশন (৮) + ক্যাটাগরি সাজেশন (৪)
 */
import { fail, ok, AppError } from '@/lib/api'
import { searchSuggest } from '@/lib/catalog'

export async function GET(req: Request): Promise<Response> {
  try {
    const q = new URL(req.url).searchParams.get('q') ?? ''
    if (q.trim().length < 1) throw new AppError(400, 'VALIDATION', 'খোঁজার শব্দ দিন')
    const data = await searchSuggest(q)
    return ok(data)
  } catch (e) {
    return fail(e)
  }
}
