'use client';

import React, { useState } from 'react';
import { useP2P } from '@/context/P2PContext';
import { ShieldCheck, CheckCircle2, FileText } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';

interface KycModalProps {
  onClose: () => void;
}

export default function KycModal({ onClose }: KycModalProps) {
  const { user, updateKycData } = useP2P();

  const [pan, setPan] = useState(user?.pan || 'ABCDE1234F');
  const [bankAccount, setBankAccount] = useState(user?.bankAccount || '987654321098');
  const [bankIfsc, setBankIfsc] = useState(user?.bankIfsc || 'ICIC0000011');
  const [nomineeName, setNomineeName] = useState(user?.nomineeName || 'Anjali Patel');
  const [nomineeRelation, setNomineeRelation] = useState(user?.nomineeRelation || 'Spouse');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    await updateKycData({
      pan,
      bankAccount,
      bankIfsc,
      nomineeName,
      nomineeRelation,
      masterAgreementSigned: true,
    });
    setSaving(false);
    onClose();
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="RBI Regulatory KYC & Bank Verification"
      description="Reserve Bank of India Master Direction – NBFC-P2P Directions, 2025 Compliance"
      maxWidth="lg"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="brand" size="sm" onClick={handleSubmit} isLoading={saving}>
            Save & Update KYC
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Verification Status Banner */}
        <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span className="font-medium text-slate-800 dark:text-slate-200">Regulatory Status:</span>
          </div>
          <Badge variant="success" size="sm" dot>
            KYC Verified • Escrow Linked
          </Badge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Permanent Account Number (PAN)"
            value={pan}
            onChange={(e) => setPan(e.target.value.toUpperCase())}
            pattern="[A-Z]{5}[0-9]{4}[A-Z]{1}"
            helperText="Form 60/61 or valid 10-digit PAN"
            required
          />

          <Input
            label="Aadhaar (Masked)"
            value={user?.aadhar || 'XXXX-XXXX-9012'}
            disabled
            helperText="UIDAI e-KYC XML Verified"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Bank Account Number"
            value={bankAccount}
            onChange={(e) => setBankAccount(e.target.value)}
            helperText="Penny-Drop Verified Bank Account"
            required
          />

          <Input
            label="Bank IFSC Code"
            value={bankIfsc}
            onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
            helperText="RTGS/NEFT/NACH Enabled Branch"
            required
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Nominee Name"
            value={nomineeName}
            onChange={(e) => setNomineeName(e.target.value)}
            helperText="Statutory nominee for escrow proceeds"
            required
          />

          <Input
            label="Nominee Relationship"
            value={nomineeRelation}
            onChange={(e) => setNomineeRelation(e.target.value)}
            helperText="e.g. Spouse, Parent, Child"
            required
          />
        </div>

        {/* Master Agreement Status */}
        <div className="p-3 rounded-lg bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/60 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>Bilateral Master P2P Agreement signed under IT Act, 2000 Section 10A.</span>
        </div>
      </form>
    </Modal>
  );
}
