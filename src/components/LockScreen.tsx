'use client';

import React from 'react';
import { useP2P } from '@/context/P2PContext';
import { Lock, Delete, ShieldAlert } from 'lucide-react';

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xl p-4">
      <div className="w-full max-w-sm bg-white dark:bg-navy-900 rounded-3xl p-8 border border-slate-200 dark:border-slate-800 shadow-2xl text-center">
        <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-brand-600 to-emerald-400 text-white flex items-center justify-center mx-auto mb-4 shadow-lg shadow-brand-500/30">
          <Lock className="w-8 h-8" />
        </div>

        <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">LenDenClub Security Lock</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-6">
          Enter your 4-digit security PIN to unlock (Default PIN: <strong className="text-brand-500">1234</strong>)
        </p>

        {/* PIN Dots */}
        <div className="flex justify-center space-x-4 mb-6">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className={`w-4 h-4 rounded-full transition-all duration-200 ${
                i < pinInput.length
                  ? 'bg-brand-500 scale-125 shadow-md shadow-brand-500/40'
                  : 'bg-slate-200 dark:bg-slate-700'
              }`}
            />
          ))}
        </div>

        {pinError && (
          <div className="mb-4 text-xs font-semibold text-rose-500 flex items-center justify-center gap-1">
            <ShieldAlert className="w-3.5 h-3.5" />
            {pinError}
          </div>
        )}

        {/* Keypad */}
        <div className="grid grid-cols-3 gap-3 mb-6">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleKey(digit)}
              className="h-14 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white text-xl font-bold hover:bg-slate-200 dark:hover:bg-slate-700 transition-all active:scale-95"
            >
              {digit}
            </button>
          ))}
          <div />
          <button
            type="button"
            onClick={() => handleKey('0')}
            className="h-14 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white text-xl font-bold hover:bg-slate-200 dark:hover:bg-slate-700 transition-all active:scale-95"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleDelete}
            className="h-14 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-rose-500 dark:text-slate-400 flex items-center justify-center transition-all active:scale-95"
          >
            <Delete className="w-6 h-6" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleUnlock}
          disabled={pinInput.length !== 4}
          className="w-full py-3.5 rounded-2xl bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white font-bold text-sm shadow-lg shadow-brand-500/25 transition-all"
        >
          Unlock Session
        </button>
      </div>
    </div>
  );
}
