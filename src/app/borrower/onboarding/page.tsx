import BorrowerOnboardingWizard from '@/components/onboarding/BorrowerOnboardingWizard';

export const metadata = { title: 'Borrower onboarding | Bankscart' };

// Rendered inside the borrower portal shell (which provides <main>, navigation and the session guard).
export default function BorrowerOnboardingPage() {
  return <BorrowerOnboardingWizard />;
}
