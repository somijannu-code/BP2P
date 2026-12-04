import { LoanAgreementManagementConsole } from '@/components/agreements/LoanAgreementManagementConsole';

export default async function AgreementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LoanAgreementManagementConsole agreementId={id} />;
}
