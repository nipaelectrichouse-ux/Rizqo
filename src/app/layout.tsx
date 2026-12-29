import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Noto_Sans_Bengali } from "next/font/google";
import PushInit from "@/components/PushInit";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// বাংলা-প্রথম অ্যাপ — বাংলা টেক্সটের জন্য Noto Sans Bengali প্রাইমারি
const notoBengali = Noto_Sans_Bengali({
  variable: "--font-noto-bengali",
  subsets: ["bengali"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: {
    default: "রিজকো (Rizqo) — রিযকের ভাণ্ডার, সবকিছু কম দামে | ইলেকট্রিক্যাল, হার্ডওয়্যার, গৃহস্থালি",
    template: "%s | রিজকো",
  },
  description:
    "রিযকের ভাণ্ডার, সবকিছু কম দামে — রিজকো ভান্ডারে সবকিছু পাইকারি দামে। ক্যাশ অন ডেলিভারি, ৭ দিনে রিটার্ন, প্রতিটি অর্ডারে সাশ্রয়ের হিসাব।",
  keywords: ["রিজকো", "Rizqo", "পাইকারি", "ইলেকট্রিক শপ", "অনলাইন শপিং বাংলাদেশ", "LED বাল্ব", "ইলেকট্রিক তার", "হার্ডওয়্যার"],
  applicationName: "রিজকো",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
  openGraph: {
    type: "website",
    siteName: "রিজকো",
    title: "রিজকো — রিযকের ভাণ্ডার, সবকিছু কম দামে",
    description: "রিজকো ভান্ডারে সবকিছু পাইকারি দামে — প্রতিটি অর্ডারে সাশ্রয়ের হিসাব।",
  },
};

export const viewport: Viewport = {
  themeColor: "#0d9488", // রিজকো টিল — বিশ্বাস ও সাশ্রয়ের রঙ
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="bn"
      className={`${notoBengali.variable} ${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-neutral-50 text-neutral-900 font-[family-name:var(--font-noto-bengali)]">
        {children}
        {/* পুশ-ইনিট — UI নেই; প্রোভাইডার না থাকলেও শেষে রাখা হয় */}
        <PushInit />
      </body>
    </html>
  );
}
