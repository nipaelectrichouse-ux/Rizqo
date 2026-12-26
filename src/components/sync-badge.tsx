'use client'

/** রিজকো — সিঙ্ক ব্যাজ (হেডারে প্রতি প্যানেলে ব্যবহৃত) */
import { useSyncStore } from '@/stores/sync'
import { runSync } from '@/lib/sync/client'

export function SyncBadge() {
  const { status, pendingCount, lastSyncAt } = useSyncStore()
  const label = status === 'syncing' ? 'সিঙ্ক হচ্ছে…' : status === 'offline' ? 'অফলাইন' : status === 'error' ? 'ত্রুটি' : 'সিঙ্ক ঠিক'
  const cls =
    status === 'syncing' ? 'bg-blue-100 text-blue-700'
    : status === 'offline' ? 'bg-neutral-200 text-neutral-600'
    : status === 'error' ? 'bg-red-100 text-red-700'
    : 'bg-green-100 text-green-700'

  return (
    <button
      onClick={() => void runSync()}
      className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${cls}`}
      title={lastSyncAt ? `শেষ সিঙ্ক: ${new Date(lastSyncAt).toLocaleTimeString('bn-BD')}` : 'এখনো সিঙ্ক হয়নি'}
    >
      <span className={`inline-block h-1.5 w-1.5 rounded-full ${status === 'error' ? 'bg-red-500' : status === 'idle' ? 'bg-green-500' : 'bg-blue-500'} ${status === 'syncing' ? 'animate-pulse' : ''}`} />
      {label}
      {pendingCount > 0 && <span className="rounded-full bg-white/70 px-1.5">{pendingCount} অপেক্ষমাণ</span>}
    </button>
  )
}
