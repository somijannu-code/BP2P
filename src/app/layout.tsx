import type { Metadata } from 'next';
import { headers } from 'next/headers';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_BASE_URL || 'https://app.bankscart.com'),
  title: 'Bankscart | Transparent P2P Lending Marketplace',
  description:
    'Bankscart is lending software architecture designed for transparent Model A peer-to-peer marketplaces, where lenders choose each loan themselves.',
  icons: {
    icon: [
      { url: '/favicon.ico' },
      { url: '/favicon/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
    ],
    apple: '/favicon/apple-touch-icon.png',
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
    <html lang="en" suppressHydrationWarning>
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
      <body className="min-h-screen bg-paper dark:bg-[#0B0F19] text-ink dark:text-slate-100 antialiased selection:bg-brand-600 selection:text-white">
        {children}
      </body>
    </html>
  );
}
