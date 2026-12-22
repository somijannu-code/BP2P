import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { Inter, Plus_Jakarta_Sans } from 'next/font/google';
import { PwaRegistrar } from '@/components/pwa/PwaRegistrar';
import { PwaInstallPrompt } from '@/components/pwa/PwaInstallPrompt';
import './globals.css';

const fontHeading = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700', '800'],
  variable: '--font-heading',
  display: 'swap',
});

const fontBody = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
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
      { url: '/favicon.ico' },
      { url: '/favicon/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      { url: '/icons/icon-96x96.png', sizes: '96x96', type: 'image/png' },
      { url: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/icons/icon-180x180.png', sizes: '180x180', type: 'image/png' },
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
        url: '/brand/bankscart-logo.png',
        width: 842,
        height: 162,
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
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var theme = localStorage.getItem('bankscart-theme') || localStorage.getItem('ldc-theme');
                if (theme === 'dark') {
                  document.documentElement.classList.add('dark');
                } else {
                  document.documentElement.classList.remove('dark');
                }
              } catch (_) {}
            `,
          }}
        />
      </head>
      <body className="min-h-screen bg-[var(--bkc-canvas)] text-[var(--bkc-ink)] font-sans antialiased selection:bg-[var(--bkc-primary)] selection:text-white">
        {children}
        <PwaRegistrar />
        <PwaInstallPrompt />
      </body>
    </html>
  );
}
