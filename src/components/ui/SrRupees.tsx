'use client';
// Screen-reader word for ₹, in the portal's language (Phase 77). A client leaf, so Money stays usable anywhere.
import React from 'react';
import { useI18n } from '@/lib/i18n/client';

export function SrRupees() {
  const { tp } = useI18n();
  return <span className="sr-only">{tp('Rupees')} </span>;
}
