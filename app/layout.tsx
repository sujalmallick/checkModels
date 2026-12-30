import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import { Inter, Inter_Tight } from "next/font/google";
import { SITE_URL } from "@/lib/seo";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-inter",
  display: "swap",
});

const interTight = Inter_Tight({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-inter-tight",
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#121211",
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: "checkModels",
  title: "checkModels — AI Model Directory",
  description:
    "Fast, minimal public directory to compare AI models by pricing, context, capabilities, and verified benchmarks.",
  keywords: [
    "AI model directory",
    "compare AI models",
    "LLM pricing",
    "AI model benchmarks",
    "context window comparison",
    "open-weights models",
    "AI API pricing",
    "checkModels",
  ],
  authors: [{ name: "Sujal Mallick", url: "https://github.com/sujalmallick" }],
  creator: "Sujal Mallick",
  publisher: "checkModels",
  category: "technology",
  formatDetection: {
    telephone: false,
    address: false,
    email: false,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  alternates: {
    canonical: "/",
    types: {
      "application/rss+xml": "/rss.xml",
    },
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    siteName: "checkModels",
    url: SITE_URL,
    title: "checkModels — AI Model Directory",
    description:
      "Fast, minimal public directory to compare AI models by pricing, context, capabilities, and verified benchmarks.",
  },
  twitter: {
    card: "summary_large_image",
    title: "checkModels — AI Model Directory",
    description:
      "Fast, minimal public directory to compare AI models by pricing, context, capabilities, and verified benchmarks.",
  },
  ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? { verification: { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION } }
    : {}),
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${interTight.variable}`} suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        {children}
        {process.env.VERCEL === "1" ? <Analytics /> : null}
      </body>
    </html>
  );
}
