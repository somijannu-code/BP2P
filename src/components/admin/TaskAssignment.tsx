'use client';

// Phase 98: gives a review task to a person, with a date to finish by.

import React, { useState } from 'react';
import { inputCls } from './ReasonField';
import { Button } from '@/components/ui/Button';
import { SelectField } from '@/components/ui/SelectField';

export function TaskAssignment({ task, people, busy, onSave }: { task: any; people: Array<{ id: string; label: string }>; busy: boolean; onSave: (assignTo: string, dueOn: string) => void }) {
  const [to, setTo] = useState<string>(task.assignedUserId || '');
  const [due, setDue] = useState<string>(task.dueOn || '');
  const gone = task.assignedUserId && !people.some((p) => p.id === task.assignedUserId);
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-0 flex-1 basis-48 sm:max-w-xs">
        <label htmlFor={`task-who-${task.id}`} className="block text-xs font-medium text-[var(--bkc-muted)]">With</label>
        <SelectField id={`task-who-${task.id}`} value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 w-full">
          <option value="">Nobody yet</option>
          {gone && <option value={task.assignedUserId}>{task.assignee}</option>}
          {people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </SelectField>
      </div>
      <label className="text-xs font-medium text-[var(--bkc-muted)]">Finish by<input type="date" className={inputCls} value={due} onChange={(e) => setDue(e.target.value)} /></label>
      <Button variant="outline" disabled={busy || (to === (task.assignedUserId || '') && due === (task.dueOn || ''))} onClick={() => onSave(to, due)}>Save</Button>
    </div>
  );
}
