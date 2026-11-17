import React from 'react';
import { ShieldCheck, Scale, Landmark } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';

export function Footer() {
  return (
    <footer className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B0F19] py-8 text-xs text-slate-500 dark:text-slate-400 mt-12 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 flex items-center justify-center font-bold text-xs tracking-tighter">
              LDC
            </div>
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-200">
                LenDenClub Institutional P2P Lending Platform
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Model A Manual Marketplace • Reserve Bank of India NBFC-P2P Directions, 2025
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <Badge variant="warning" size="sm" dot>
              Sandbox Simulation Mode
            </Badge>
            <span className="text-slate-400">•</span>
            <span>Core Banking: <strong className="text-slate-700 dark:text-slate-300">Apache Fineract 1.10 GL</strong></span>
            <span className="text-slate-400">•</span>
            <span>Dual Escrow: <strong className="text-slate-700 dark:text-slate-300">Trustee Supervised</strong></span>
          </div>
        </div>

        {/* Regulatory Disclosure Disclaimer under Paragraph 46 */}
        <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 space-y-1 leading-relaxed">
          <p className="font-semibold text-slate-700 dark:text-slate-300">
            Statutory Risk Notice (RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 46):
          </p>
          <p>
            Peer-to-peer lending is not an assured investment product. The platform does not guarantee or assure the return of principal or the payment of interest. In the event of borrower default, there exists a possibility of total loss of principal. All loan commitments occur under Model A with explicit individual lender approval of the borrower under Paragraph 34. Automated investment pooling and auto-invest sweeps are strictly prohibited.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800/60">
          <p>© {new Date().getFullYear()} LenDenClub Technologies Pvt. Ltd. All rights reserved.</p>
          <p>Local Sandbox Architecture Prototype • Google Antigravity</p>
        </div>
      </div>
    </footer>
  );
}
