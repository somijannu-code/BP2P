'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Bankscart Borrower Notifications Center
// Phase 19: Complete Borrower Portal Modernization
// Real-time in-app regulatory notices, repayment reminders & status updates
// =============================================================================

import { humanizeCode, formatIndiaDate } from '@/lib/ui/format';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  BorrowerPageHeader,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import {
  Bell,
  CheckCheck,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Info,
  Calendar,
  CreditCard,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { csrfHeaders } from '@/lib/client/csrf-headers';

interface NotificationItem {
  id: string;
  recipientId: string;
  title: string;
  message: string;
  category: string;
  actionUrl?: string;
  isRead: boolean;
  createdAt: string;
}

export default function BorrowerNotificationsPage() {
  const { tp } = useI18n();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterCategory, setFilterCategory] = useState<string>('ALL');

  const fetchNotificationsRequest = () => {
    return Promise.resolve()
      .then(async () => {
      const res = await fetch('/api/v1/notifications', { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok) {
        throw apiError(data, 'Failed to load notifications.');
      }
      setNotifications(data.notifications || []);
    })
      .catch((err: any) => {
      setError(friendlyErrorMessage(err));
    })
      .finally(() => {
      setLoading(false);
    });
  };
  const fetchNotifications = () => {
    setLoading(true);
    setError(null);
    return fetchNotificationsRequest();
  };

  useEffect(() => {
    fetchNotificationsRequest();
  }, []);

  const handleMarkAsRead = async (id?: string) => {
    try {
      if (id) {
        await fetch('/api/v1/notifications', {
          method: 'PATCH',
          headers: { ...csrfHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ id }),
        });
        setNotifications((prev) =>
          prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
        );
      } else {
        // Mark all as read
        await fetch('/api/v1/notifications', {
          method: 'PATCH',
          headers: { ...csrfHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ all: true }),
        });
        setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      }
    } catch {
      // Non-critical error
    }
  };

  const filteredNotifs = notifications.filter(
    (n) => filterCategory === 'ALL' || n.category === filterCategory || (filterCategory === 'APPLICATION' && ['UNDERWRITING', 'MARKETPLACE'].includes(n.category))
  );
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <BorrowerPageHeader
        title={tp('Notifications')}
        description={tp('Updates about your applications, loans and EMIs, and notices we are required to send you.')}
        actions={
          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <button type="button"
                onClick={() => handleMarkAsRead()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 transition-colors"
              >
                <CheckCheck className="w-3.5 h-3.5 text-[var(--bkc-primary)]" />
                <span>{tp('Mark all as read')}</span>
              </button>
            )}
            <button type="button"
              onClick={fetchNotifications}
              disabled={loading}
              aria-label={tp('Refresh')}
              className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[var(--bkc-primary)]' : ''}`} />
            </button>
          </div>
        }
      />

      {error && <ErrorState title={tp('We couldn\'t load your notifications')} message={error} onRetry={fetchNotifications} />}

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
        {['ALL', 'APPLICATION', 'AGREEMENT', 'FUNDING', 'REPAYMENT', 'SERVICING'].map((cat) => (
          <button type="button"
            key={cat}
            onClick={() => setFilterCategory(cat)}
            className={`px-3 py-1.5 rounded-lg font-semibold transition-colors shrink-0 ${
              filterCategory === cat
                ? 'bg-[var(--bkc-primary)] text-white'
                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50'
            }`}
          >
            {cat === 'ALL' ? 'All' : humanizeCode(cat)}
          </button>
        ))}
      </div>

      {loading ? (
        <div aria-busy="true" className="p-12 text-center text-slate-500 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
          <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[var(--bkc-primary)] mb-2" />
          <p className="text-xs font-semibold">{tp('Checking notifications...')}</p>
        </div>
      ) : filteredNotifs.length === 0 ? (
        <div className="p-12 text-center bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
          <Bell className="w-10 h-10 text-slate-400 mx-auto mb-3 opacity-60" />
          <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">{tp('No notifications')}</h4>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            {tp("You're all caught up! New status updates, servicing reminders, or notices will appear here.")}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredNotifs.map((notif) => (
            <div
              key={notif.id}
              className={`p-4 rounded-xl border transition-all flex items-start justify-between gap-4 ${
                notif.isRead
                  ? 'bg-white border-slate-200 dark:bg-[#111827] dark:border-slate-800 opacity-80'
                  : 'bg-brand-50/50 border-brand-200 dark:bg-brand-950/20 dark:border-brand-900/40 shadow-xs'
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`p-2 rounded-lg mt-0.5 ${
                    notif.isRead
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                      : 'bg-brand-100 dark:bg-brand-950/60 text-[var(--bkc-primary)] dark:text-brand-400'
                  }`}
                >
                  <Bell className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-xs font-bold text-slate-900 dark:text-white">{notif.title}</h4>
                    {!notif.isRead && (
                      <span className="w-2 h-2 rounded-full bg-[var(--bkc-primary)] shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    {notif.message}
                  </p>
                  <span className="text-xs text-[var(--bkc-muted)] block mt-2">
                    {formatIndiaDate(notif.createdAt)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {notif.actionUrl && (
                  <Link
                    href={notif.actionUrl}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-[var(--bkc-primary)] hover:bg-slate-100 dark:hover:bg-slate-800"
                    title={tp('View action')}
                  >
                    <ExternalLink className="w-4 h-4" />
                  </Link>
                )}
                {!notif.isRead && (
                  <button type="button"
                    onClick={() => handleMarkAsRead(notif.id)}
                    className="text-xs font-semibold text-[var(--bkc-primary)] dark:text-brand-400 hover:underline px-2 py-1"
                  >
                    {tp("Read")}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
