import { LoanAgreementManagementConsole } from '@/components/agreements/LoanAgreementManagementConsole';

export default function AgreementPage({ params }: { params: { id: string } }) {
  return <LoanAgreementManagementConsole agreementId={params.id} />;
}
