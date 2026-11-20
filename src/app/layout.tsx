import type { Metadata } from 'next';
import './globals.css';
import { P2PProvider } from '@/context/P2PContext';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_BASE_URL || 'https://app.bankscart.com'),
  title: 'Bankscart | Transparent P2P Lending Marketplace',
  description:
    'Bankscart is a financial technology software architecture designed for transparent Model A Peer-to-Peer lending marketplaces, adhering to the technical specifications of RBI NBFC-P2P Directions, 2025. Featuring double-entry ledger accounting and dual escrow governance.',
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
      'Bankscart transparent Model A Peer-to-Peer lending marketplace architecture with institutional dual escrow governance.',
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

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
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
      <body className="min-h-screen bg-slate-50 dark:bg-[#0B0F19] text-slate-900 dark:text-slate-100 antialiased selection:bg-brand-500 selection:text-white">
        <P2PProvider>{children}</P2PProvider>
      </body>
    </html>
  );
}
