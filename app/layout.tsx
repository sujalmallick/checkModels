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
  title: "checkModels — AI Model Directory",
  description:
    "Fast, minimal public directory to compare AI models by pricing, context, capabilities, and verified benchmarks.",
  alternates: {
    canonical: "/",
    types: {
      "application/rss+xml": "/rss.xml",
    },
  },
  openGraph: {
    type: "website",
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
