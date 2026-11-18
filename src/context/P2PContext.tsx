'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { UserProfile, EscrowWallet, FMPPInvestment, BorrowerLoan, Transaction, UserRole } from '@/types';

interface P2PContextType {
  user: UserProfile | null;
  wallet: EscrowWallet | null;
  fmppInvestments: FMPPInvestment[];
  marketplaceLoans: BorrowerLoan[];
  myFundedLoans: {
    loan: BorrowerLoan;
    investedAmount: number;
    recoveredPrincipal: number;
    interestEarned: number;
  }[];
  transactions: Transaction[];
  loading: boolean;
  activeRole: UserRole;
  isLocked: boolean;
  pinInput: string;
  pinError: string | null;
  notification: { message: string; type: 'success' | 'error' } | null;
  refreshState: () => Promise<void>;
  switchUserRole: (role: UserRole) => Promise<void>;
  addMoney: (amount: number, method: string) => Promise<boolean>;
  withdrawMoney: (amount: number) => Promise<boolean>;
  investFmpp: (amount: number, tenure: number, targetIrr: number) => Promise<boolean>;
  fundLoan: (loanId: string, amount: number) => Promise<boolean>;
  applyLoan: (purpose: string, amount: number, tenure: number) => Promise<boolean>;
  simulateMonthlyCycle: () => Promise<void>;
  updateKycData: (data: any) => Promise<boolean>;
  setPinInput: (val: string) => void;
  unlockWithPin: () => Promise<boolean>;
  lockSession: () => Promise<void>;
}

const P2PContext = createContext<P2PContextType | null>(null);

export function P2PProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [wallet, setWallet] = useState<EscrowWallet | null>(null);
  const [fmppInvestments, setFmppInvestments] = useState<FMPPInvestment[]>([]);
  const [marketplaceLoans, setMarketplaceLoans] = useState<BorrowerLoan[]>([]);
  const [myFundedLoans, setMyFundedLoans] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeRole, setActiveRole] = useState<UserRole>('LENDER');
  const [isLocked, setIsLocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showNotification = (message: string, type: 'success' | 'error' = 'success') => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 4000);
  };

  const refreshState = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      const data = await res.json();
      if (data.success) {
        setUser(data.user);
        setWallet(data.wallet);
        setFmppInvestments(data.fmppInvestments || []);
        setMarketplaceLoans(data.marketplaceLoans || []);
        setMyFundedLoans(data.myFundedLoans || []);
        setTransactions(data.transactions || []);
        setActiveRole(data.user.activeRole);
        setIsLocked(data.user.isLocked);
      }
    } catch (err: any) {
      console.error('Error refreshing state:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshState();
  }, [refreshState]);

  const switchUserRole = async (role: UserRole) => {
    try {
      const res = await fetch('/api/role/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      const data = await res.json();
      if (data.success) {
        setActiveRole(role);
        showNotification(`Switched to ${role === 'LENDER' ? 'Lender / Investor' : 'Borrower'} Persona`);
        await refreshState();
      }
    } catch {
      showNotification('Failed to switch persona', 'error');
    }
  };

  const addMoney = async (amount: number, method: string) => {
    try {
      const res = await fetch('/api/escrow/deposit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount, paymentMethod: method }),
      });
      const data = await res.json();
      if (data.success) {
        showNotification(`Added ₹${amount.toLocaleString('en-IN')} to Trustee Escrow Account via ${method}`);
        await refreshState();
        return true;
      } else {
        showNotification(data.error || 'Deposit failed', 'error');
        return false;
      }
    } catch {
      showNotification('Deposit transaction failed', 'error');
      return false;
    }
  };

  const withdrawMoney = async (amount: number) => {
    try {
      const res = await fetch('/api/escrow/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount }),
      });
      const data = await res.json();
      if (data.success) {
        showNotification(`Withdrawn ₹${amount.toLocaleString('en-IN')} to bank account`);
        await refreshState();
        return true;
      } else {
        showNotification(data.error || 'Withdrawal failed', 'error');
        return false;
      }
    } catch {
      showNotification('Withdrawal transaction failed', 'error');
      return false;
    }
  };

  const investFmpp = async (amount: number, tenure: number, targetIrr: number) => {
    try {
      const res = await fetch('/api/fmpp/invest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount, tenureMonths: tenure, targetIrr }),
      });
      const data = await res.json();
      if (data.success) {
        showNotification(data.message || 'FMPP Investment executed successfully!');
        await refreshState();
        return true;
      } else {
        showNotification(data.error || 'Investment failed', 'error');
        return false;
      }
    } catch {
      showNotification('Investment failed', 'error');
      return false;
    }
  };

  const fundLoan = async (loanId: string, amount: number) => {
    try {
      const res = await fetch('/api/marketplace/fund', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loanId, amount }),
      });
      const data = await res.json();
      if (data.success) {
        showNotification(data.message || 'Loan funded successfully!');
        await refreshState();
        return true;
      } else {
        showNotification(data.error || 'Funding failed', 'error');
        return false;
      }
    } catch {
      showNotification('Funding failed', 'error');
      return false;
    }
  };

  const applyLoan = async (purpose: string, amount: number, tenure: number) => {
    try {
      const res = await fetch('/api/borrower/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ purpose, amount, tenureMonths: tenure }),
      });
      const data = await res.json();
      if (data.success) {
        showNotification(data.message || 'Loan application submitted!');
        await refreshState();
        return true;
      } else {
        showNotification(data.error || 'Application failed', 'error');
        return false;
      }
    } catch {
      showNotification('Application submission failed', 'error');
      return false;
    }
  };

  const simulateMonthlyCycle = async () => {
    try {
      const res = await fetch('/api/simulate/monthly-cycle', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        showNotification(data.message);
        await refreshState();
      }
    } catch {
      showNotification('Simulation failed', 'error');
    }
  };

  const updateKycData = async (kycData: any) => {
    try {
      const res = await fetch('/api/kyc/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(kycData),
      });
      const data = await res.json();
      if (data.success) {
        showNotification('KYC details updated & verified!');
        await refreshState();
        return true;
      }
      return false;
    } catch {
      showNotification('KYC update failed', 'error');
      return false;
    }
  };

  const lockSession = async () => {
    await fetch('/api/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'LOCK' }),
    });
    setIsLocked(true);
    setPinInput('');
  };

  const unlockWithPin = async () => {
    try {
      const res = await fetch('/api/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'UNLOCK', pin: pinInput }),
      });
      const data = await res.json();
      if (data.success) {
        setIsLocked(false);
        setPinError(null);
        setPinInput('');
        return true;
      } else {
        setPinError(data.error || 'Invalid PIN');
        return false;
      }
    } catch {
      setPinError('Failed to verify PIN');
      return false;
    }
  };

  return (
    <P2PContext.Provider
      value={{
        user,
        wallet,
        fmppInvestments,
        marketplaceLoans,
        myFundedLoans,
        transactions,
        loading,
        activeRole,
        isLocked,
        pinInput,
        pinError,
        notification,
        refreshState,
        switchUserRole,
        addMoney,
        withdrawMoney,
        investFmpp,
        fundLoan,
        applyLoan,
        simulateMonthlyCycle,
        updateKycData,
        setPinInput,
        unlockWithPin,
        lockSession,
      }}
    >
      {children}
    </P2PContext.Provider>
  );
}

export function useP2P() {
  const context = useContext(P2PContext);
  if (!context) throw new Error('useP2P must be used within P2PProvider');
  return context;
}
