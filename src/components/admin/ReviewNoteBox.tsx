'use client';
// Phase 70: a reviewer writes their own reason (10+ characters) before any decision button is enabled.
import React, { useState } from 'react';

export interface ReviewNoteAction {
  label: string;
  tone?: 'primary' | 'danger' | 'plain';
  run: (note: string) => Promise<unknown>;
}

const TONES = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700',
  danger: 'border border-red-300 text-red-700 hover:bg-red-50',
  plain: 'border border-rule text-ink hover:bg-paper',
};

export function ReviewNoteBox({
  hint,
  actions,
  placeholder = 'Your reason, in your own words (at least 10 characters)',
  label = 'Review note',
}: {
  hint?: string;
  actions: ReviewNoteAction[];
  placeholder?: string;
  label?: string;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = note.trim().length >= 10;
  return (
    <div className="space-y-2 min-w-[260px]">
      {hint && <p className="text-xs text-ink-muted dark:text-slate-400">{hint}</p>}
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        aria-label={label}
        placeholder={placeholder}
        className="w-full rounded-lg border border-rule dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs"
      />
      <div className="flex flex-wrap justify-end gap-1.5">
        {actions.map((a) => (
          <button
            key={a.label}
            type="button"
            disabled={!ok || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await a.run(note.trim());
                setNote('');
              } finally {
                setBusy(false);
              }
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50 ${TONES[a.tone || 'plain']}`}
          >
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}
