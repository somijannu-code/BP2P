// Phase 100: one field of the company or complaint officer form.
import React from 'react';
import type { DetailField } from '@/lib/company/details';
import { inputCls } from './ReasonField';

export function TextField({ field: f, value, onChange }: { field: DetailField; value: string | boolean; onChange: (v: string | boolean) => void }) {
  if (f.type === 'confirm') {
    return (
      <label className="flex items-start gap-2 text-sm text-[var(--bkc-body)]">
        <input type="checkbox" className="mt-1" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
        {f.label}
      </label>
    );
  }
  const common = { value: String(value), maxLength: f.max, className: inputCls };
  return (
    <label className="block text-sm font-medium text-[var(--bkc-body)]">
      {f.label}{!f.required && <span className="font-normal text-[var(--bkc-muted)]"> (optional)</span>}
      {f.type === 'textarea'
        ? <textarea {...common} rows={3} onChange={(e) => onChange(e.target.value)} />
        : <input {...common} type={f.type} autoComplete="off" onChange={(e) => onChange(e.target.value)} />}
      {f.help && <span className="block text-xs font-normal text-[var(--bkc-muted)]">{f.help}</span>}
    </label>
  );
}
