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
    <html lang="en" className="dark">
      <body className="min-h-screen bg-slate-50 dark:bg-navy-950 text-slate-900 dark:text-slate-100 antialiased selection:bg-brand-500 selection:text-white">
        <P2PProvider>{children}</P2PProvider>
      </body>
    </html>
  );
}
