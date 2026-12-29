import type { CapacitorConfig } from '@capacitor/cli'

/**
 * রিজকো — Capacitor কনফিগ (Android APK সাইডলোড §৯)
 *
 * ওয়েব অ্যাপ ভেরসেলে হোস্টেড — APK পাতলা র‍্যাপার (server.url), তাই
 * Next.js সার্ভার ফিচার (API/sync) পুরোদমে কাজ করে। পুশ @capacitor/push-
 * notifications দিয়ে FCM।
 *
 * RIZQO_SERVER_URL env দিয়ে সার্ভার বদলান (ডিফল্ট: প্রোডাকশন URL)।
 */
const serverUrl = process.env.RIZQO_SERVER_URL ?? 'https://rizqo-five.vercel.app'

const config: CapacitorConfig = {
  appId: 'com.rizqo.bd',
  appName: 'রিজকো',
  webDir: 'public',
  server: {
    url: serverUrl,
    cleartext: serverUrl.startsWith('http://'),
  },
  android: {
    allowMixedContent: false,
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
}

export default config
