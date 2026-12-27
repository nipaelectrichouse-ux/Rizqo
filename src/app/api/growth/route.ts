/**
 * রিজকো — GET /api/growth — পাবলিক গ্রোথ-কনফিগ (শুধু পড়া)
 * ক্লায়েন্ট-কম্পোনেন্ট পেজ (যেমন চেকআউট সাকসেস) getGrowth() সার্ভার-সাইড
 * নিতে পারে না — তাই এই হালকা এন্ডপয়েন্ট (ক্যাশড, প্রায় ফ্রি)।
 */
import { getGrowth } from '@/lib/growth'
import { fail, ok } from '@/lib/api'

export const GET = async (): Promise<Response> => {
  try {
    return ok({ growth: await getGrowth() })
  } catch (e) {
    return fail(e)
  }
}
