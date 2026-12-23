'use client';

// Phase 92: Expandable reply thread + resolution summary + customer reopen control
// shared by /borrower/support, /lender/support, and /admin/grievances.

import React, { useCallback, useEffect, useState } from 'react';
import { MessageSquare, Paperclip } from 'lucide-react';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { formatIndiaDate, humanizeCode } from '@/lib/ui/format';
import { useI18n } from '@/lib/i18n/client';

interface MessageItem {
  id: string;
  senderRole: string;
  senderKind: 'CUSTOMER' | 'STAFF';
  messageText: string;
  createdAt: string;
}

interface GrievanceAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  malwareScanStatus: string;
  uploadedByKind: 'CUSTOMER' | 'STAFF';
  createdAt: string;
}

export function GrievanceThread({
  ticketId,
  status,
  resolutionSummary,
  mode,
  canReply = true,
  onReopened,
}: {
  ticketId: string;
  status: string;
  resolutionSummary?: string | null;
  mode: 'customer' | 'staff';
  canReply?: boolean;
  onReopened?: () => void;
}) {
  const { tp } = useI18n();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [attachments, setAttachments] = useState<GrievanceAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [reopenReason, setReopenReason] = useState('');
  const [showReopen, setShowReopen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadMessagesRequest = useCallback(() => {
    Promise.all([
      fetch(`/api/v1/compliance/grievances/${encodeURIComponent(ticketId)}/messages`, {
        credentials: 'same-origin',
      }).then(async (r) => ({ ok: r.ok, j: await r.json().catch(() => ({})) })),
      fetch(`/api/v1/compliance/grievances/${encodeURIComponent(ticketId)}/attachments`, {
        credentials: 'same-origin',
      }).then(async (r) => ({ ok: r.ok, j: await r.json().catch(() => ({})) })),
    ])
      .then(([mRes, aRes]) => {
        if (mRes.ok && mRes.j.success && Array.isArray(mRes.j.messages)) {
          setMessages(mRes.j.messages);
        }
        if (aRes.ok && aRes.j.success && Array.isArray(aRes.j.attachments)) {
          setAttachments(aRes.j.attachments);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [ticketId]);

  const handleAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await fetch(`/api/v1/compliance/grievances/${encodeURIComponent(ticketId)}/attachments`, {
        method: 'POST',
        headers: { ...csrfHeaders() },
        credentials: 'same-origin',
        body: fd,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.success) {
        setFeedback(j.error || `Could not attach file (HTTP ${r.status}).`);
        return;
      }
      setFeedback(tp('File attached securely.'));
      loadMessagesRequest();
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadAttachment = async (att: GrievanceAttachment) => {
    setFeedback(null);
    const r = await fetch(
      `/api/v1/compliance/grievances/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(att.id)}`,
      { credentials: 'same-origin' }
    );
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      setFeedback(j.error || `Could not open file (HTTP ${r.status}).`);
      return;
    }
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = att.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const loadMessages = useCallback(() => {
    setLoading(true);
    loadMessagesRequest();
  }, [loadMessagesRequest]);

  useEffect(() => {
    if (open) loadMessagesRequest();
  }, [open, loadMessagesRequest]);

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = replyText.trim();
    if (text.length < 2) return;
    setBusy(true);
    setFeedback(null);
    try {
      const r = await fetch(`/api/v1/compliance/grievances/${encodeURIComponent(ticketId)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
        credentials: 'same-origin',
        body: JSON.stringify({ messageText: text }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.success) {
        setFeedback(j.error || `Could not send reply (HTTP ${r.status}).`);
        return;
      }
      setReplyText('');
      if (j.message) setMessages((prev) => [...prev, j.message]);
    } finally {
      setBusy(false);
    }
  };

  const handleReopen = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const r = await fetch('/api/v1/compliance/grievances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'REOPEN', ticketId, reason: reopenReason.trim() }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.success) {
        setFeedback(j.error || `Could not reopen (HTTP ${r.status}).`);
        return;
      }
      setReopenReason('');
      setShowReopen(false);
      setFeedback(tp('Complaint reopened for further review.'));
      loadMessages();
      onReopened?.();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2.5 pt-2 border-t border-[var(--bkc-rule)]/70 space-y-2 text-xs">
      {resolutionSummary && (
        <div className="rounded-lg bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 px-3 py-2 text-emerald-900 dark:text-emerald-200">
          <span className="font-semibold">{tp('Resolution')}:</span> {resolutionSummary}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--bkc-rule)] px-2.5 py-1 font-semibold text-[var(--bkc-body)] hover:bg-[var(--bkc-surface-alt)]"
        >
          <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
          {open ? tp('Hide replies') : tp('Replies')}
        </button>

        {mode === 'customer' && status === 'RESOLVED' && (
          <button
            type="button"
            onClick={() => setShowReopen((v) => !v)}
            className="inline-flex items-center rounded-lg border border-amber-300 dark:border-amber-800 px-2.5 py-1 font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30"
          >
            {tp('Reopen complaint')}
          </button>
        )}
      </div>

      {feedback && (
        <p className="text-xs text-[var(--bkc-primary)] font-medium">{feedback}</p>
      )}

      {showReopen && mode === 'customer' && status === 'RESOLVED' && (
        <form onSubmit={handleReopen} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={reopenReason}
            onChange={(e) => setReopenReason(e.target.value)}
            placeholder={tp('Explain why the issue is not resolved (min 10 characters)')}
            minLength={10}
            required
            className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)]"
          />
          <button
            type="submit"
            disabled={busy || reopenReason.trim().length < 10}
            className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold disabled:opacity-40 hover:bg-amber-700"
          >
            {tp('Submit reopen')}
          </button>
        </form>
      )}

      {open && (
        <div className="space-y-2 rounded-lg bg-[var(--bkc-surface-muted)] p-3 border border-[var(--bkc-rule)]/60">
          {loading ? (
            <p className="text-[var(--bkc-muted)]">{tp('Loading…')}</p>
          ) : messages.length === 0 ? (
            <p className="text-[var(--bkc-muted)]">{tp('No replies yet.')}</p>
          ) : (
            <ul className="space-y-2">
              {messages.map((m) => (
                <li key={m.id} className="rounded-lg bg-[var(--bkc-surface)] border border-[var(--bkc-rule)] px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--bkc-muted)]">
                    <span className="font-semibold">
                      {m.senderKind === 'STAFF' ? `${tp('Grievance team')} (${humanizeCode(m.senderRole)})` : tp('Customer')}
                    </span>
                    <span>{formatIndiaDate(m.createdAt, { withTime: true })}</span>
                  </div>
                  <p className="mt-1 text-[var(--bkc-ink)] whitespace-pre-wrap break-words">{m.messageText}</p>
                </li>
              ))}
            </ul>
          )}

          {attachments.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-[var(--bkc-rule)]/60">
              <p className="text-[11px] font-semibold text-[var(--bkc-muted)]">{tp('Attachments')}</p>
              <ul className="flex flex-wrap gap-2">
                {attachments.map((att) => (
                  <li key={att.id}>
                    <button
                      type="button"
                      onClick={() => void handleDownloadAttachment(att)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--bkc-ink)] hover:bg-[var(--bkc-surface-alt)]"
                    >
                      <Paperclip className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span className="truncate max-w-[180px]">{att.fileName}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {canReply && status !== 'CLOSED' && (
            <form onSubmit={sendReply} className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={tp('Write a reply...')}
                maxLength={2000}
                required
                className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)]"
              />
              <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)] font-semibold cursor-pointer hover:bg-[var(--bkc-surface-alt)]">
                <Paperclip className="w-3.5 h-3.5" aria-hidden="true" />
                {uploading ? tp('Uploading…') : tp('Attach file')}
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.txt,application/pdf,image/jpeg,image/png,text/plain"
                  onChange={handleAttachFile}
                  disabled={uploading}
                  className="sr-only"
                />
              </label>
              <button
                type="submit"
                disabled={busy || replyText.trim().length < 2}
                className="px-3 py-1.5 rounded-lg bg-[var(--bkc-primary)] text-white font-semibold disabled:opacity-40 hover:bg-[var(--bkc-primary-hover)]"
              >
                {tp('Send')}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
