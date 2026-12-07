import React from 'react';
import { ShieldCheck, Scale, Landmark } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { BankscartLogo } from '../brand/BankscartLogo';

// Public grievance contact; set NEXT_PUBLIC_GRIEVANCE_EMAIL (mirrors GRIEVANCE_EMAIL) before launch.
const GRIEVANCE_EMAIL = (process.env.NEXT_PUBLIC_GRIEVANCE_EMAIL || '').trim();

interface FooterProps {
  openGrievance?: () => void;
}

export function Footer({ openGrievance }: FooterProps) {
  return (
    <footer className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B0F19] py-8 text-xs text-slate-500 dark:text-slate-400 mt-12 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BankscartLogo variant="mark" size="md" />
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-200">
                Bankscart P2P Lending Platform
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Model A Manual Marketplace • Reserve Bank of India NBFC-P2P Directions, 2025
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <Badge variant="warning" size="sm" dot>
              Sandbox preview — no real money
            </Badge>
            <a href="/login" className="text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:underline">
              Staff sign in
            </a>
          </div>
        </div>

        {/* Public Grievance Redressal Officer & Escalation Notice under Paragraphs 52 & 53 */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-brand-600 dark:text-brand-400" />
              <span className="font-bold text-slate-800 dark:text-slate-200">
                Grievance Redressal Officer (RBI Directions 2025 Paragraph 52)
              </span>
            </div>
            <p className="leading-relaxed">
              In accordance with Paragraph 52 of RBI Master Direction – NBFC-P2P Directions, 2025, for any customer grievance or operational concern, participants may contact our designated officer:
            </p>
            <div className="space-y-0.5 text-[11px] text-slate-700 dark:text-slate-300">
              <p><strong>Designation:</strong> Principal Grievance Redressal Officer (Designate)</p>
              <p><strong>Address:</strong> to be published on registration</p>
              <p><strong>Email:</strong> {GRIEVANCE_EMAIL ? <a href={`mailto:${GRIEVANCE_EMAIL}`} className="text-brand-600 dark:text-brand-400 hover:underline">{GRIEVANCE_EMAIL}</a> : <span className="text-slate-500">to be published on registration — meanwhile use the form below</span>}</p>
              <p><strong>Service Target:</strong> 48-Hour Internal Acknowledgment Target (Non-Statutory) • 1-Month (30-Day) Statutory Disposal Max (Paragraph 51)</p>
            </div>
            {openGrievance && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={openGrievance}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand-600 hover:bg-brand-700 text-white transition-colors"
                >
                  <Scale className="w-3.5 h-3.5" />
                  Lodge Formal Grievance
                </button>
              </div>
            )}
          </div>

          <div className="space-y-2 md:border-l md:border-slate-200 dark:md:border-slate-800 md:pl-4">
            <div className="flex items-center gap-2">
              <Landmark className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span className="font-bold text-slate-800 dark:text-slate-200">
                RBI Escalation (Paragraph 52) & Integrated Ombudsman Scheme (Paragraph 53)
              </span>
            </div>
            <p className="leading-relaxed">
              Pursuant to Paragraph 52, if a complaint is not disposed within <strong>one month (30 calendar days)</strong> under Paragraph 51 or if the resolution is unsatisfactory, you may escalate to the Officer-in-Charge of the RBI Regional Office. Where eligible under scheme applicability and jurisdiction criteria (Paragraph 53), complaints may be lodged under the <strong>Reserve Bank – Integrated Ombudsman Scheme, 2021 (RB-IOS)</strong>:
            </p>
            <div className="space-y-0.5 text-[11px] text-slate-700 dark:text-slate-300">
              <p><strong>Online Portal:</strong> <a href="https://cms.rbi.org.in" target="_blank" rel="noopener noreferrer" className="text-brand-600 dark:text-brand-400 hover:underline">https://cms.rbi.org.in</a></p>
              <p><strong>Email:</strong> <span className="text-slate-500">crpc@rbi.org.in</span></p>
              <p><strong>Toll-Free Helpline:</strong> 14448 (09:30 to 17:15 IST)</p>
              <p><strong>Physical Address:</strong> Centralised Receipt and Processing Centre (CRPC), Reserve Bank of India, 4th Floor, Sector 17, Chandigarh - 160017</p>
            </div>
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
          <p>© {new Date().getFullYear()} Bankscart. All rights reserved.</p>
          <p>Pre-registration preview • not an RBI-registered platform yet</p>
        </div>
      </div>
    </footer>
  );
}
