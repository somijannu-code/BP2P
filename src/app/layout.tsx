import type { Metadata } from 'next';
import './globals.css';
import { P2PProvider } from '@/context/P2PContext';

export const metadata: Metadata = {
  title: 'LenDenClub | Peer-to-Peer Lending Platform',
  description: "India's premier RBI-registered NBFC-P2P platform with FMPP auto-diversification and institutional escrow ledger.",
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
                if (localStorage.getItem('ldc-theme') === 'dark') {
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
