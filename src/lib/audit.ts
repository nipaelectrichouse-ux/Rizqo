/**
 * রিজকো — AuditLog হেল্পার (§৭ — append-only)
 *
 * স্পর্শকাতর কাজ (লগইন/পাসওয়ার্ড রিসেট/স্ট্যাটাস বদল/ফোন রিভিল) সব এখানে
 * লগ হয়। অ্যাডমিন মাস্কড ভিউ দেখলেও এটা লগ হয়। লগ লিখতে ব্যর্থ হলে মূল কাজ
 * ব্যর্থ হয় না — ফায়ার-অ্যান্ড-ফরগেট।
 */
import { prisma } from '@/lib/prisma'
import type { Prisma } from '@/generated/prisma/client'

export interface AuditInput {
  action: string
  actorId?: string | null
  entityType?: string | null
  entityId?: string | null
  meta?: Record<string, unknown> | null
  ip?: string | null
  deviceId?: string | null
}

export function audit(input: AuditInput): void {
  prisma.auditLog
    .create({
      data: {
        action: input.action,
        actorId: input.actorId ?? null,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        // Json ফিল্ডে null নয় — undefined (ফিল্ডই থাকবে না)
        ...(input.meta ? { metaJson: input.meta as Prisma.InputJsonValue } : {}),
        ip: input.ip ?? null,
        deviceId: input.deviceId ?? null,
      },
    })
    .catch((e) => console.error('[rizqo] audit write failed:', e.message))
}
