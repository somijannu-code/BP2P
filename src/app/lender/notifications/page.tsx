'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Bankscart Lender Notifications Center
// Route: /lender/notifications
// Phase 20: Complete Lender Portal Modernization
// Shows recipient-isolated notifications: commitments, agreements & repayments
// =============================================================================

import React, { useState, useEffect } from 'react';
import {
  LenderPageHeader,
  LenderEmptyState,
  LenderErrorState,
  getLenderCsrfHeaders,
} from '@/components/lender/LenderComponents';
import {
  Bell,
  CheckCircle2,
  FileCheck2,
  RefreshCw,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export default function LenderNotificationsPage() {
  const { tp } = useI18n();
  const [loading, setLoading] = useState<boolean>(true);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  const fetchNotificationsRequest = () => {
    fetch('/api/v1/notifications', { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to load notifications.`);
        return res.json();
      })
      .then((data) => {
        if (!data.success) throw apiError(data, "Couldn't load notifications. Please try again.");
        setNotifications(data.notifications || []);
      })
      .catch((err) => {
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

  const handleMarkRead = async (id?: string) => {
    try {
      const res = await fetch('/api/v1/notifications', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...getLenderCsrfHeaders(),
        },
        credentials: 'same-origin',
        body: JSON.stringify(id ? { id } : { all: true }),
      });
      if (res.ok) {
        fetchNotifications();
      }
    } catch {
      // Non-blocking refresh
    }
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title={tp('Notifications')}
        description={tp('Updates about your commitments, agreements, repayments and account security.')}
        badge={
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-100 text-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300">
            <Bell className="w-3 h-3" /> {unreadCount} {tp('Unread /')} {notifications.length} {tp('Total')}
          </span>
        }
        actions={
          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <button
                onClick={() => handleMarkRead()}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50"
              >
                {tp("Mark All Read")}
              </button>
            )}
            <button
              onClick={fetchNotifications}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title={tp('Refresh')}
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        }
        breadcrumbs={[{ label: tp('Notifications') }]}
      />


      {error && <LenderErrorState title={tp('Couldn\'t load notifications')} message={error} onRetry={fetchNotifications} />}

      {loading ? (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-20 bg-slate-200 dark:bg-slate-800 rounded-xl" />
          ))}
        </div>
      ) : notifications.length === 0 ? (
        <LenderEmptyState
          title={tp('No notifications yet')}
          description={tp('You\'re all caught up. Updates about loans you fund, agreements to sign and repayments will appear here.')}
          icon={<Bell className="w-6 h-6" />}
        />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 shadow-2xs overflow-hidden">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`p-4 flex items-start justify-between gap-3 transition-colors ${
                n.isRead ? 'opacity-75' : 'bg-indigo-50/20 dark:bg-indigo-950/10'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600 shrink-0 mt-0.5">
                  <FileCheck2 className="w-4 h-4" />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">{n.title || 'Notification'}</h3>
                    {!n.isRead && (
                      <span className="text-xs font-bold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700">{tp('New')}</span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{n.message}</p>
                  <span className="text-xs text-slate-400 block">
                    {n.createdAt ? new Date(n.createdAt).toLocaleString() : 'Unknown timestamp'}
                  </span>
                </div>
              </div>
              {!n.isRead && (
                <button
                  onClick={() => handleMarkRead(n.id)}
                  className="text-xs font-semibold text-indigo-600 hover:underline shrink-0 inline-flex items-center gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> {tp('Mark Read')}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
