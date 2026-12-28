'use client'

/**
 * রিজকো — পুশ-ইনিট মাউন্ট (§৫.১০)
 * রুট লেআউটে একবার মাউন্ট হয় — Capacitor FCM টোকেন রেজিস্টার + পুশ লিসেনার।
 * UI নেই (null); হাইড্রেশন শেষে টাস্ক-কিউতে ইনিট — রেন্ডার আটকায় না।
 */
import { useEffect } from 'react'
import { initPushNotifications } from '@/lib/push/client-register'

export default function PushInit() {
  useEffect(() => {
    const t = setTimeout(() => {
      void initPushNotifications()
    }, 0)
    return () => clearTimeout(t)
  }, [])

  return null
}
