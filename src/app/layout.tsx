import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "sonner";
import { ThemeProvider } from "@/components/theme-provider";
import { APPEARANCE_BOOTSTRAP_SCRIPT } from "@/lib/theme/apply";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "https://lifeosly.vercel.app"),
  title: "LifeOS — AI-Powered Personal Life Operating System",
  description:
    "Unify your finances, academic grades & attendance, schedule, career applications, documents, habits, and personal knowledge in one intelligent workspace.",
  alternates: {
    canonical: "/",
  },
  verification: {
    google: "9dXhfBpMoLPZ7xjV1SjIJZFlbMNaUvetESReAa8P5tU",
  },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
  openGraph: {
    title: "LifeOS — Personal Life Operating System",
    description:
      "Track spending, plan semesters & attendance, organize documents, and connect every aspect of your daily life with approval-gated AI.",
    type: "website",
    url: "/",
    siteName: "LifeOS",
  },
  twitter: {
    card: "summary_large_image",
    title: "LifeOS — Personal Life Operating System",
    description:
      "Unified personal finance, academics, productivity, career, documents, habits & AI assistant.",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F5F7FB" },
    { media: "(prefers-color-scheme: dark)", color: "#0F172A" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{ __html: APPEARANCE_BOOTSTRAP_SCRIPT }}
        />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} min-h-screen bg-background text-foreground antialiased`}
      >
        <ThemeProvider>
          {children}
          <Toaster richColors position="bottom-right" />
        </ThemeProvider>
      </body>
    </html>
  );
}
