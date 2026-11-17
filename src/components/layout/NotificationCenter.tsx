'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Bell, Check, ExternalLink, Inbox, Clock, ShieldAlert, CreditCard, Layers } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

interface NotificationItem {
  id: string;
  recipientId: string;
  title: string;
  message: string;
  category: string;
  actionUrl?: string | null;
  isRead: boolean;
  createdAt: string;
}

interface NotificationCenterProps {
  onNavigateTab?: (tab: string) => void;
  effectiveRole: string;
}

export function NotificationCenter({ onNavigateTab, effectiveRole }: NotificationCenterProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const getAuthHeaders = () => {
    const userId = effectiveRole === 'BORROWER' ? '101' : effectiveRole === 'LENDER' ? '2' : effectiveRole === 'ADMIN' ? '501' : '1';
    return {
      'x-user-role': effectiveRole,
      'x-user-id': userId,
    };
  };

  const fetchNotifications = async () => {
    try {
      const res = await fetch('/api/v1/notifications', {
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (data.success) {
        setNotifications(data.notifications || []);
        setUnreadCount(data.unreadCount || 0);
      }
    } catch {
      // Ignore network noise in polling
    }
  };

  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 15000); // 15s polling
    return () => clearInterval(interval);
  }, [effectiveRole]);

  // Click outside listener
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const handleMarkAsRead = async (id: string, actionUrl?: string | null) => {
    try {
      await fetch('/api/v1/notifications', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ id }),
      });
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));

      if (actionUrl && onNavigateTab) {
        setIsOpen(false);
        const tab = actionUrl.replace('/', '').replace('?', '').split('=')[1] || actionUrl;
        onNavigateTab(tab);
      }
    } catch {
      // Fallback
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await fetch('/api/v1/notifications', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ all: true }),
      });
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // Fallback
    }
  };

  const getCategoryBadge = (category: string) => {
    switch (category) {
      case 'UNDERWRITING':
      case 'CREDIT':
        return <Badge variant="info" size="sm">Underwriting</Badge>;
      case 'MARKETPLACE':
      case 'FUNDING':
        return <Badge variant="brand" size="sm">Marketplace</Badge>;
      case 'SERVICING':
      case 'REPAYMENT':
        return <Badge variant="success" size="sm">Repayment</Badge>;
      case 'COMPLIANCE':
      case 'AML':
        return <Badge variant="warning" size="sm">Compliance</Badge>;
      default:
        return <Badge variant="neutral" size="sm">Notice</Badge>;
    }
  };

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Bell Button */}
      <button
        type="button"
        onClick={() => {
          setIsOpen(!isOpen);
          if (!isOpen) fetchNotifications();
        }}
        aria-label={`View Notifications (${unreadCount} unread)`}
        className="p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        title="Notifications"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-brand-600 text-[10px] font-mono font-bold text-white flex items-center justify-center ring-2 ring-white dark:ring-slate-900">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* Dropdown Menu */}
      {isOpen && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl z-50 overflow-hidden text-xs">
          {/* Header */}
          <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-900/60">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900 dark:text-slate-100 text-xs">Platform Notifications</span>
              {unreadCount > 0 && (
                <Badge variant="brand" size="sm">
                  {unreadCount} New
                </Badge>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="text-[11px] font-medium text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1"
              >
                <Check className="w-3 h-3" />
                <span>Mark all read</span>
              </button>
            )}
          </div>

          {/* Notifications List */}
          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
            {notifications.length === 0 ? (
              <div className="p-8 text-center text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
                <Inbox className="w-8 h-8 text-slate-300 dark:text-slate-600 stroke-[1.5]" />
                <p className="font-semibold text-xs">No notifications yet</p>
                <p className="text-[11px] text-slate-400">All updates, servicing alerts, and approvals will appear here.</p>
              </div>
            ) : (
              notifications.map((item) => (
                <div
                  key={item.id}
                  className={`p-3.5 transition-colors hover:bg-slate-50/60 dark:hover:bg-slate-800/40 ${
                    !item.isRead ? 'bg-brand-50/20 dark:bg-brand-950/10' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {getCategoryBadge(item.category)}
                      <span className="font-semibold text-slate-900 dark:text-slate-100 text-xs">
                        {item.title}
                      </span>
                    </div>
                    {!item.isRead && (
                      <span className="w-2 h-2 rounded-full bg-brand-500 shrink-0 mt-1" />
                    )}
                  </div>

                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed mb-2">
                    {item.message}
                  </p>

                  <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {new Date(item.createdAt).toLocaleDateString('en-IN', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>

                    {item.actionUrl ? (
                      <button
                        type="button"
                        onClick={() => handleMarkAsRead(item.id, item.actionUrl)}
                        className="font-semibold text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1"
                      >
                        <span>View</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </button>
                    ) : (
                      !item.isRead && (
                        <button
                          type="button"
                          onClick={() => handleMarkAsRead(item.id)}
                          className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                        >
                          Dismiss
                        </button>
                      )
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
