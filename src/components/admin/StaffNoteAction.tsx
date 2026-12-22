'use client';

// Phase 82 (K1): a typed note plus one or more decision buttons. The buttons stay disabled until
// the note reaches MIN_REVIEW_NOTE_LENGTH, matching the server's maker-checker note rule.

import React, { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { MIN_REVIEW_NOTE_LENGTH } from '@/lib/http/review-note';

export interface StaffNoteChoice {
  value: string;
  label: string;
  variant?: 'primary' | 'secondary' | 'outline' | 'destructive' | 'ghost';
}

export function StaffNoteAction({
  label,
  placeholder,
  choices,
  minLength = MIN_REVIEW_NOTE_LENGTH,
  busy = false,
  onRun,
}: {
  label: string;
  placeholder?: string;
  choices: StaffNoteChoice[];
  minLength?: number;
  busy?: boolean;
  onRun: (choice: string, note: string) => void | Promise<void>;
}) {
  const [note, setNote] = useState('');
  const ok = note.trim().length >= minLength;
  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-[var(--bkc-muted)]">
        {label}
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          placeholder={placeholder || `At least ${minLength} characters`}
          className="mt-1 w-full rounded-lg border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-2 text-sm text-[var(--bkc-ink)]"
        />
      </label>
      {!ok && note.length > 0 && (
        <p className="text-xs text-amber-700">Write at least {minLength} characters so the record explains the decision.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {choices.map((c) => (
          <Button
            key={c.value}
            size="sm"
            variant={c.variant || 'primary'}
            disabled={!ok || busy}
            isLoading={busy}
            onClick={async () => {
              await onRun(c.value, note.trim());
              setNote('');
            }}
          >
            {c.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
