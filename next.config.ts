import type { NextConfig } from "next";
import { config as dotenvConfig } from "dotenv";
import { resolve } from "node:path";

// ⚠️ sandbox/হোস্ট এনভায়রনমেন্টে প্রিসেট DATABASE_URL থাকতে পারে (যেমন
// file:...custom.db) — Next নিজের .env লোডে override করে না। তাই এখানেই
// override:true দিয়ে আমাদের .env বসানো হয় — রিজকো সবসময় TiDB-তে যাবে।
dotenvConfig({ override: true, path: resolve(__dirname, ".env") });

const nextConfig: NextConfig = {
  // ULTRA-FAST: next/image অপটিমাইজার — ImgBB (i.ibb.co) থেকে ফুল-রেজোলিউশন অরিজিনাল
  // (১-৪MB) না এনে ডিভাইস-সাইজ WebP/AVIF জেনারেট হয় — ৪জি-তে ইমেজ-বাইট ~৯০% কম
  images: {
    // ULTRA-SAFE: আপলোড সব ImgBB-তে — wildcard '**' সরানো হয়েছে (আগে যে-কেউ /_next/image
    // দিয়ে যে-কোনো হোস্ট প্রক্সি করতে পারত → ফ্রি-টিয়ার ইমেজ-কোটা নষ্ট + পাবলিক-প্রক্সি অপব্যবহার)
    remotePatterns: [
      { protocol: 'https', hostname: 'i.ibb.co' },
      { protocol: 'https', hostname: 's.ibb.co' },
    ],
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [360, 420, 640, 828, 1080, 1200],
    imageSizes: [48, 64, 96, 128, 192, 256, 384],
    minimumCacheTTL: 86400,
  },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
        ],
      },
      {
        // স্ট্যাটিক আইকন/ম্যানিফেস্ট — দিন-ভিত্তিক ক্যাশ (প্রতি ভিজিটে revalidate-নেটওয়ার্ক কল নয়)
        source: '/(icon-192.png|icon-512.png|manifest.webmanifest)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }],
      },
    ]
  },
  // প্রিভিউ গেটওয়ে origin (space-z.ai সাবডোমেইন) dev রিসোর্স ফন্টের জন্য
  allowedDevOrigins: ["*.space-z.ai"],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
