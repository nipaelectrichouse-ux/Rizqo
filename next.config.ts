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
    remotePatterns: [
      { protocol: 'https', hostname: 'i.ibb.co' },
      { protocol: 'https', hostname: '**' }, // অ্যাডমিন-আপলোড অন্য হোস্ট হলেও চলবে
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
