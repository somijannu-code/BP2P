'use client';

import React from 'react';
import { useP2P } from '@/context/P2PContext';
import { Lock, Delete, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export default function LockScreen() {
  const { pinInput, setPinInput, unlockWithPin, pinError } = useP2P();

  const handleKey = (digit: string) => {
    if (pinInput.length < 4) {
      setPinInput(pinInput + digit);
    }
  };

  const handleDelete = () => {
    setPinInput(pinInput.slice(0, -1));
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    await unlockWithPin();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="lock-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-sm bg-white dark:bg-[#111827] rounded-xl p-6 sm:p-8 border border-slate-200 dark:border-slate-800 shadow-xl text-center">
        {/* Minimal Institutional Lock Icon */}
        <div className="w-12 h-12 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 flex items-center justify-center mx-auto mb-4 border border-slate-200 dark:border-slate-700">
          <Lock className="w-6 h-6" aria-hidden="true" />
        </div>

        <h2 id="lock-title" className="text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">
          Session Security Lock
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-6">
          Enter 4-digit PIN to access session (Default: <strong className="font-mono text-slate-800 dark:text-slate-200">1234</strong>)
        </p>

        {/* PIN Dots Indicator */}
        <div className="flex justify-center space-x-3 mb-6" aria-label={`PIN entered: ${pinInput.length} of 4 digits`}>
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className={`w-3.5 h-3.5 rounded-full transition-all duration-150 ${
                i < pinInput.length
                  ? 'bg-slate-900 dark:bg-white scale-110'
                  : 'bg-slate-200 dark:bg-slate-700'
              }`}
            />
          ))}
        </div>

        {pinError && (
          <div role="alert" className="mb-4 text-xs font-semibold text-rose-600 dark:text-rose-400 flex items-center justify-center gap-1.5 bg-rose-50 dark:bg-rose-950/40 py-2 rounded-lg border border-rose-200 dark:border-rose-900">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{pinError}</span>
          </div>
        )}

        {/* Keypad Grid */}
        <div className="grid grid-cols-3 gap-2.5 mb-6">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleKey(digit)}
              aria-label={`Digit ${digit}`}
              className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-lg font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              {digit}
            </button>
          ))}
          <div aria-hidden="true" />
          <button
            type="button"
            onClick={() => handleKey('0')}
            aria-label="Digit 0"
            className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-lg font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleDelete}
            aria-label="Backspace delete"
            className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 flex items-center justify-center active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            <Delete className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <Button
          type="button"
          onClick={handleUnlock}
          disabled={pinInput.length !== 4}
          variant="primary"
          className="w-full"
        >
          Unlock Session
        </Button>
      </div>
    </div>
  );
}
