/**
 * রিজকো — ক্লায়েন্ট পুশ-রেজিস্ট্রেশন (§৫.১০)
 *
 * Capacitor (Android APK) এ FCM টোকেন এনে /api/push/register-এ বাইন্ড করে —
 * তারপর থেকে সার্ভার অর্ডার-স্ট্যাটাস পুশ পাঠাতে পারে। পুশ এলেই sync লুপ —
 * ৮ সেকেন্ডের পোল অপেক্ষা ছাড়াই প্যানেল রিফ্রেশ (পেজ রিফ্রেশ নয়)।
 *
 * নিয়ম: পুশ কখনো অ্যাপ ভাঙবে না — সব ব্যর্থতা warn। sync import টপ-লেভেলে নয়
 * (সাইকেল এড়াতে — dynamic import)।
 */

let done = false

/** ওয়ান-শট ইনিট — রুট লেআউটের PushInit একবারই কল করে */
export async function initPushNotifications(): Promise<void> {
  if (done || typeof window === 'undefined') return
  done = true

  try {
    const { Capacitor } = await import('@capacitor/core')

    // প্লেইন ওয়েব — ফাস্ট-পোলিংই চ্যানেল — SW পরে
    if (!Capacitor.isNativePlatform()) return

    const { PushNotifications } = await import('@capacitor/push-notifications')
    const perm = await PushNotifications.requestPermissions()
    if (perm.receive !== 'granted') return

    // পুশ = ডাটা বদলেছে — sync লুপ চালালেই প্যানেল সাথে সাথে আপডেট
    PushNotifications.addListener('pushNotificationReceived', () => {
      void import('@/lib/sync/client')
        .then((m) => m.runSync())
        .catch(() => {})
    })
    PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      // ট্যাপ হলে sync ছাড়াও ডিপ-লিংকে নেভিগেট (সার্ভার deepLink সেট করে —
      // যেমন /product/{slug}#questions / /orders; আগে ট্যাপে sync-ই হতো, নেভিগেট হতো না)
      try {
        const link = (action.notification.data as { deepLink?: string } | undefined)?.deepLink
        // ইন-অ্যাপ নেভিগেশন — window.location সবচেয়ে নিরাপদ (useRouter hook-নির্ভরতা নেই)
        if (link && typeof link === 'string' && link.startsWith('/') && link.length < 200) {
          window.location.assign(link)
        }
      } catch { /* লিংক ভাঙলেও অ্যাপ না */ }
      void import('@/lib/sync/client')
        .then((m) => m.runSync())
        .catch(() => {})
    })

    // টোকেন এলে সার্ভারে বাইন্ড (withUser রুট — Bearer লাগে, apiFetch {auth:true})
    PushNotifications.addListener('registration', (token) => {
      void registerToken(token.value)
    })
    PushNotifications.addListener('registrationError', (e) => {
      console.warn('[rizqo] push registration failed:', e instanceof Error ? e.message : e)
    })

    await PushNotifications.register()
  } catch (e) {
    console.warn('[rizqo] push init skipped:', e instanceof Error ? e.message : e)
  }
}

/**
 * /api/push/register বডি-শেপ: { fcmToken, deviceId?, platform } —
 * fcmToken ও platform (ANDROID|IOS|WEB) বাধ্যতামূলক; deviceId না দিলে
 * সার্ভার সেশনের ডিভাইস-আইডি নেয়।
 */
async function registerToken(fcmToken: string): Promise<void> {
  try {
    const [{ Capacitor }, { getDeviceId }, { apiFetch }] = await Promise.all([
      import('@capacitor/core'),
      import('@/lib/db'),
      import('@/lib/api-client'),
    ])
    const platform = Capacitor.getPlatform() === 'ios' ? 'IOS' : 'ANDROID'
    const deviceId = await getDeviceId().catch(() => undefined)

    await apiFetch('/api/push/register', {
      method: 'POST',
      auth: true, // Bearer টোকেন Dexie session থেকে
      body: { fcmToken, deviceId, platform },
    })
  } catch (e) {
    // লগইন-আগে টোকেন এলে 401 — পরের সেশনে আবার রেজিস্টার হবে
    console.warn('[rizqo] push token register failed:', e instanceof Error ? e.message : e)
  }
}
