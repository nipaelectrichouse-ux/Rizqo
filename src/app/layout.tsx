import type { Metadata, Viewport } from "next";
import { Geist_Mono, Noto_Sans_Bengali } from "next/font/google";
import PushInit from "@/components/PushInit";
import { getGrowth } from "@/lib/growth";
import "./globals.css";

// ULTRA-FAST: Geist Sans বাদ — বডি শুধু Noto Sans Bengali ব্যবহার করত (Bengali subset-এ
// Latin গ্লিফও আছে), তাই Geist শুধু preload-বোঝাই ছিল। Geist_Mono থাকছে (কাউন্টডাউন/OTP)।
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

// বাংলা-প্রথম অ্যাপ — বাংলা টেক্সটের জন্য Noto Sans Bengali প্রাইমারি
const notoBengali = Noto_Sans_Bengali({
  variable: "--font-noto-bengali",
  subsets: ["bengali"],
  // ULTRA-FAST: ৪ ওজন → ৩ ওজন (৫০০ বাদ — Tailwind font-medium কে ৪০০-ই রেন্ডার করবে,
  // বাংলা-সাবসেট woff2 বড়, প্রতি ওজন এক ফাইল কম = ক্রিটিক্যাল পাথ হালকা)
  weight: ["400", "600", "700"],
  display: "swap",
});

// SEO স্লোগান ERP (GrowthSetting.taglines) থেকে — অ্যাডমিন বদলালে মেটাডেটাও বদলায়
// (আগে হার্ডকোড ছিল আর বানান-ভুল 'রিযকের' লেগে থাকত)
export async function generateMetadata(): Promise<Metadata> {
  let primary = "রিজকের ভাণ্ডার, সবকিছু কম দামে";
  let secondary = "রিজকো ভান্ডারে সবকিছু পাইকারি দামে";
  let siteName = "রিজকো";
  try {
    const g = await getGrowth();
    primary = g.taglines.primary || primary;
    secondary = g.taglines.secondary || secondary;
    // সাইট-নাম ERP 'সাইট সেটিংস' থেকে — টাইটেল/OG সব জায়গায় একসাথে বদলায়
    siteName = g.site.name || siteName;
  } catch { /* ডিবি ডাউন হলে ডিফল্ট */ }
  return {
    // canonical/OG-এর ভিত্তি — না দিলে relative URL ভুল ডোমেইনে রেজলভ হত
    metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'https://rizqo-five.vercel.app'),
    title: {
      default: `${siteName} (Rizqo) — ${primary} | ইলেকট্রিক্যাল, হার্ডওয়্যার, গৃহস্থালি`,
      template: `%s | ${siteName}`,
    },
    description: `${primary} — ${secondary}। ক্যাশ অন ডেলিভারি, ডেলিভারিতে OTP যাচাই, প্রতিটি অর্ডারে সাশ্রয়ের হিসাব।`,
    keywords: ["রিজকো", "Rizqo", "পাইকারি", "ইলেকট্রিক শপ", "অনলাইন শপিং বাংলাদেশ", "LED বাল্ব", "ইলেকট্রিক তার", "হার্ডওয়্যার"],
    applicationName: siteName,
    manifest: "/manifest.webmanifest",
    icons: {
      icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
      apple: [{ url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
    },
    openGraph: {
      type: "website",
      siteName,
      title: `${siteName} — ${primary}`,
      description: `${secondary} — প্রতিটি অর্ডারে সাশ্রয়ের হিসাব।`,
    },
  };
}

export const viewport: Viewport = {
  themeColor: "#0d9488", // রিজকো টিল — বিশ্বাস ও সাশ্রয়ের রঙ
  width: "device-width",
  initialScale: 1,
  // iOS নচ-বারের নিচেও লেআউট চলে — env(safe-area-inset-*) (বটম-ন্যাভ/টোস্ট) সত্যি হয়
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="bn"
      className={`${notoBengali.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-neutral-50 text-neutral-900 font-[family-name:var(--font-noto-bengali)]">
        {children}
        {/* পুশ-ইনিট — UI নেই; প্রোভাইডার না থাকলেও শেষে রাখা হয় */}
        <PushInit />
      </body>
    </html>
  );
}
