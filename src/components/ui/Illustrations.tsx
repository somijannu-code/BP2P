// =============================================================================
// Original Bankscart soft flat/3D geometric SVG illustrations.
// Cohesive Harbor Blue-Teal palette · zero external or stock assets.
// =============================================================================

import React from 'react';

interface IllustrationProps {
  className?: string;
  size?: number;
}

export function WelcomeIllustration({ className = '', size = 148 }: IllustrationProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 160 140" fill="none" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id="ill-wel-bg" x1="20" y1="10" x2="140" y2="130" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E6F3F6" />
          <stop offset="100%" stopColor="#D7EEF3" />
        </linearGradient>
        <linearGradient id="ill-wel-card" x1="36" y1="30" x2="124" y2="108" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0D5E82" />
          <stop offset="100%" stopColor="#0A7380" />
        </linearGradient>
      </defs>
      <circle cx="80" cy="70" r="56" fill="url(#ill-wel-bg)" />
      <rect x="28" y="42" width="104" height="64" rx="14" fill="white" filter="drop-shadow(0 8px 16px rgba(10,34,57,0.1))" />
      <rect x="40" y="54" width="24" height="24" rx="7" fill="url(#ill-wel-card)" />
      <rect x="46" y="60" width="4.5" height="12" rx="1.5" fill="white" />
      <rect x="53" y="60" width="4.5" height="7" rx="1.5" fill="#99DCE6" />
      <rect x="53" y="68.5" width="4.5" height="3.5" rx="1.5" fill="white" />
      <rect x="74" y="56" width="44" height="8" rx="4" fill="#0A2239" fillOpacity="0.14" />
      <rect x="74" y="70" width="32" height="6" rx="3" fill="#0B6380" fillOpacity="0.22" />
      <rect x="40" y="88" width="80" height="8" rx="4" fill="#E6F3F6" />
      <rect x="40" y="88" width="48" height="8" rx="4" fill="#0A7380" />
      <circle cx="128" cy="36" r="14" fill="#E6F5EF" stroke="#B4E0CC" strokeWidth="2" />
      <path d="M122.5 36.2l3.4 3.4 7.1-7.2" stroke="#0D6B4A" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="28" cy="96" r="6" fill="#0A7380" fillOpacity="0.28" />
    </svg>
  );
}

export function IdentityCheckIllustration({ className = '', size = 148 }: IllustrationProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 160 140" fill="none" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id="ill-id-shield" x1="80" y1="22" x2="80" y2="114" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0D5E82" />
          <stop offset="100%" stopColor="#0A7380" />
        </linearGradient>
      </defs>
      <circle cx="80" cy="70" r="56" fill="#E6F3F6" />
      <rect x="26" y="42" width="84" height="58" rx="12" fill="white" stroke="#DCE6EE" strokeWidth="2" />
      <circle cx="48" cy="64" r="10" fill="#D7EEF3" />
      <circle cx="48" cy="61" r="4" fill="#0B6380" />
      <path d="M40 72c1.8-4 14.2-4 16 0" stroke="#0B6380" strokeWidth="2.4" strokeLinecap="round" />
      <rect x="66" y="56" width="32" height="6" rx="3" fill="#0A2239" fillOpacity="0.16" />
      <rect x="66" y="68" width="24" height="5" rx="2.5" fill="#0B6380" fillOpacity="0.22" />
      <rect x="38" y="84" width="54" height="5" rx="2.5" fill="#E6F3F6" />
      <path
        d="M112 34l22 8v22c0 17.5-9.5 31.5-22 38-12.5-6.5-22-20.5-22-38V42l22-8z"
        fill="url(#ill-id-shield)"
      />
      <path d="M104 67l5.5 5.5L121 60" stroke="white" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function EmptyPortfolioIllustration({ className = '', size = 140 }: IllustrationProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 160 140" fill="none" aria-hidden="true" className={className}>
      <circle cx="80" cy="70" r="54" fill="#EBF2F6" />
      <rect x="30" y="34" width="100" height="72" rx="14" fill="white" stroke="#DCE6EE" strokeWidth="2" />
      <rect x="46" y="76" width="14" height="18" rx="4" fill="#B0DCE6" />
      <rect x="68" y="62" width="14" height="32" rx="4" fill="#3EA0B6" />
      <rect x="90" y="52" width="14" height="42" rx="4" fill="#0B6380" />
      <rect x="112" y="68" width="8" height="26" rx="4" fill="#DCE6EE" />
      <path d="M46 66l22-14 22-8 22 10" stroke="#0A7380" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="3 4" />
      <circle cx="114" cy="40" r="12" fill="#E6F3F6" stroke="#B0DCE6" strokeWidth="2" />
      <path d="M114 35v10M109 40h10" stroke="#0B6380" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function NoLoansIllustration({ className = '', size = 140 }: IllustrationProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 160 140" fill="none" aria-hidden="true" className={className}>
      <circle cx="80" cy="70" r="54" fill="#EBF2F6" />
      <rect x="42" y="28" width="66" height="84" rx="12" fill="white" stroke="#DCE6EE" strokeWidth="2" />
      <rect x="56" y="46" width="38" height="6" rx="3" fill="#0B6380" fillOpacity="0.24" />
      <rect x="56" y="60" width="28" height="5" rx="2.5" fill="#DCE6EE" />
      <rect x="56" y="72" width="34" height="5" rx="2.5" fill="#DCE6EE" />
      <rect x="56" y="88" width="24" height="10" rx="5" fill="#E6F3F6" />
      <circle cx="110" cy="86" r="19" fill="white" stroke="#0A7380" strokeWidth="3.5" />
      <path d="M123 99l11 11" stroke="#0B6380" strokeWidth="4" strokeLinecap="round" />
      <circle cx="110" cy="86" r="8" fill="#E6F3F6" />
    </svg>
  );
}

export function SuccessIllustration({ className = '', size = 128 }: IllustrationProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 160 140" fill="none" aria-hidden="true" className={className}>
      <circle cx="80" cy="70" r="52" fill="#E6F5EF" />
      <circle cx="80" cy="70" r="36" fill="white" stroke="#B4E0CC" strokeWidth="3" />
      <circle cx="80" cy="70" r="26" fill="#0D6B4A" />
      <path d="M68 70.5l8 8 17-18" stroke="white" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="34" cy="48" r="5" fill="#0A7380" fillOpacity="0.35" />
      <circle cx="126" cy="46" r="6" fill="#34D399" fillOpacity="0.45" />
      <rect x="120" y="96" width="8" height="8" rx="2" transform="rotate(20 120 96)" fill="#0B6380" fillOpacity="0.3" />
    </svg>
  );
}

export function ErrorIllustration({ className = '', size = 128 }: IllustrationProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 160 140" fill="none" aria-hidden="true" className={className}>
      <circle cx="80" cy="70" r="52" fill="#FEF0EE" />
      <path
        d="M80 30l40 68a6 6 0 0 1-5.2 9H45.2A6 6 0 0 1 40 98l40-68z"
        fill="white"
        stroke="#F2B8B2"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <rect x="76.5" y="54" width="7" height="24" rx="3.5" fill="#B42318" />
      <circle cx="80" cy="89" r="4.2" fill="#B42318" />
      <circle cx="36" cy="54" r="4" fill="#B42318" fillOpacity="0.22" />
      <circle cx="124" cy="50" r="5" fill="#F2B8B2" />
    </svg>
  );
}
