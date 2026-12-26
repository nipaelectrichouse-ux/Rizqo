/**
 * রিজকো — সেশন টোকেন (§৩.৭ DeviceSession ৩০ দিন)
 *
 * টোকেন কখনো DB-তে কাঁচা অবস্থায় থাকে না — শুধু sha256 হ্যাশ। DB লিক হলেও
 * কেউ সেশন হাইজ্যাক করতে পারবে না। ক্লায়েন্ট কাঁচা টোকেন পায় (লগইনে)।
 */
import { createHash, randomBytes } from 'node:crypto'

export function generateSessionToken(): string {
  return `rzq1_${randomBytes(32).toString('base64url')}`
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}
