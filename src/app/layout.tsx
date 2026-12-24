import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import localFont from 'next/font/local';
import Script from 'next/script';
import { isSandboxEnvironment } from '@/lib/public/sandbox';
import { PwaRegistrar } from '@/components/pwa/PwaRegistrar';
import { PwaInstallPrompt } from '@/components/pwa/PwaInstallPrompt';
import './globals.css';

const fontHeading = localFont({
  src: '../fonts/PlusJakartaSans-Variable.woff2',
  weight: '500 800',
  style: 'normal',
  variable: '--font-heading',
  display: 'swap',
});

const fontBody = localFont({
  src: '../fonts/Inter-Variable.woff2',
  weight: '400 700',
  style: 'normal',
  variable: '--font-body',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: '#0B6380',
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_BASE_URL || 'https://app.bankscart.com'),
  title: 'Bankscart | Transparent P2P Lending Marketplace',
  description:
    'Bankscart is lending software architecture designed for transparent Model A peer-to-peer marketplaces, where lenders choose each loan themselves.',
  // A sandbox must never appear in a search engine (robots.ts also shuts the whole site while it is one).
  robots: isSandboxEnvironment() ? { index: false, follow: false } : undefined,
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: 'Bankscart',
    statusBarStyle: 'black-translucent',
    startupImage: [
      { url: '/splash/splash-750x1334.png', media: '(device-width: 375px) and (device-height: 667px) and (-webkit-device-pixel-ratio: 2)' },
      { url: '/splash/splash-1170x2532.png', media: '(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3)' },
      { url: '/splash/splash-1179x2556.png', media: '(device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3)' },
      { url: '/splash/splash-1290x2796.png', media: '(device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3)' },
      { url: '/splash/splash-1668x2388.png', media: '(device-width: 834px) and (device-height: 1194px) and (-webkit-device-pixel-ratio: 2)' },
    ],
  },
  icons: {
    icon: [
      { url: '/favicon.ico?v=4', sizes: 'any' },
      { url: '/favicon/favicon-32x32.png?v=4', sizes: '32x32', type: 'image/png' },
      { url: '/favicon/favicon-16x16.png?v=4', sizes: '16x16', type: 'image/png' },
      { url: '/icons/icon-96x96.png?v=4', sizes: '96x96', type: 'image/png' },
      { url: '/icons/icon-192x192.png?v=4', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512x512.png?v=4', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: [{ url: '/favicon.ico?v=4' }],
    apple: [
      { url: '/icons/icon-180x180.png?v=4', sizes: '180x180', type: 'image/png' },
    ],
  },
  openGraph: {
    title: 'Bankscart | P2P Lending Platform',
    description:
      'Bankscart Model A peer-to-peer lending software preview, where lenders choose each loan themselves. Not yet RBI-registered; sandbox only.',
    url: 'https://app.bankscart.com',
    siteName: 'Bankscart',
    images: [
      {
        url: '/icons/icon-512x512.png',
        width: 512,
        height: 512,
        alt: 'Bankscart Logo',
      },
    ],
    locale: 'en_IN',
    type: 'website',
  },
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Phase 63: per-request CSP nonce set by middleware (makes every page request-rendered).
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="en" className={`${fontHeading.variable} ${fontBody.variable}`} suppressHydrationWarning>
      <body className="min-h-screen bg-[var(--bkc-canvas)] text-[var(--bkc-ink)] font-sans antialiased selection:bg-[var(--bkc-primary)] selection:text-white">
        <Script
          id="bkc-theme-init"
          strategy="beforeInteractive"
          nonce={nonce}
        >{`try{var t=localStorage.getItem('bankscart-theme')||localStorage.getItem('ldc-theme');if(t==='dark'){document.documentElement.classList.add('dark');}else{document.documentElement.classList.remove('dark');}}catch(_){}`}</Script>
        {children}
        <PwaRegistrar />
        <PwaInstallPrompt />
      </body>
    </html>
  );
}
