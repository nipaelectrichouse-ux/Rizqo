import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Noto_Sans_Bengali } from "next/font/google";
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
  title: "রিজকো (Rizqo) — রিযকের ভাণ্ডার, সবকিছু কম দামে",
  description:
    "পাইকারি দামে ঘরে পৌঁছে যাবে — Multi-Category Offline-First Commerce + GPS Tracking + Growth ERP",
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
      </body>
    </html>
  );
}
