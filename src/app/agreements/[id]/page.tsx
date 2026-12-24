import { AgreementForRole } from '@/components/agreements/AgreementForRole';

export default async function AgreementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AgreementForRole agreementId={id} />;
}
