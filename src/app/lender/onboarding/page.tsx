import LenderOnboardingWizard from '@/components/onboarding/LenderOnboardingWizard';

export const metadata = { title: 'Lender onboarding | Bankscart' };

// Rendered inside the lender portal shell (which provides <main>, navigation and the session guard).
export default function LenderOnboardingPage() {
  return <LenderOnboardingWizard />;
}
