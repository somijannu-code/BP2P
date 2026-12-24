'use client';

// Phase 91: what a nominee is for, beside the nominee fields on the lender's profile. <NomineeExplainer />
import React from 'react';
import { useI18n } from '@/lib/i18n/client';

export function NomineeExplainer() {
  const { tp } = useI18n();
  return (
    <p className="text-sm leading-relaxed text-[var(--bkc-body)]">
      {tp('A nominee is the person we speak to if you die. They can contact our support team with the death certificate and their own identity proof. Being a nominee does not by itself make them the owner of your loans or money: your heirs or your will may decide that. Keep their name and phone number up to date.')}
    </p>
  );
}
