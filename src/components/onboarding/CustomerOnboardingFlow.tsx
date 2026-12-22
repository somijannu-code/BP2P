'use client';
import { errorTextInUiLang } from '@/lib/ui/friendly-error';
import { apiError } from '@/lib/client/api-error';
import { useI18n, LegalPhrase } from '@/lib/i18n/client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Lock,
  Mail,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Clock,
  User,
  Phone,
  ArrowLeft,
  RefreshCw,
  Sparkles,
  FileText,
  AlertTriangle,
  ChevronRight,
  ExternalLink,
} from 'lucide-react';
import { BankscartLogo } from '../brand/BankscartLogo';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import VerificationDashboard from './VerificationDashboard';
import { AgreeToTerms } from '@/components/ui/TermsConsent';
import { OnboardingProgress } from './OnboardingJourney';

export type OnboardingScreen =
  | 'ENTRY'
  | 'ROLE_SELECTION'
  | 'REGISTER'
  | 'LOGIN'
  | 'EMAIL_PENDING'
  | 'EMAIL_SUCCESS'
  | 'EMAIL_EXPIRED'
  | 'EMAIL_FAILURE'
  | 'PROFILE'
  | 'PROGRESS_DASHBOARD'
  | 'VERIFICATION_SANDBOX'
  | 'RESUME_PROMPT';

const ACCOUNT_SCREENS: OnboardingScreen[] = ['REGISTER', 'EMAIL_PENDING', 'EMAIL_SUCCESS', 'EMAIL_EXPIRED', 'EMAIL_FAILURE', 'PROFILE'];
const ACCOUNT_STEPS = [
  { key: 'ACCOUNT' as const, state: 'CURRENT' as const },
  { key: 'IDENTITY' as const, state: 'UPCOMING' as const },
  { key: 'DETAILS' as const, state: 'UPCOMING' as const },
  { key: 'DONE' as const, state: 'UPCOMING' as const },
];

interface CustomerOnboardingFlowProps {
  initialRole?: 'BORROWER' | 'LENDER';
  initialScreen?: OnboardingScreen;
  onCompleted?: () => void;
  onCancel?: () => void;
}

// Helper to extract CSRF token from cookies
const getCsrfHeader = (): Record<string, string> => {
  if (typeof document === 'undefined') return {};
  const match =
    document.cookie.match(/(?:^|;\s*)bankscart_csrf=([^;]+)/) ||
    document.cookie.match(/(?:^|;\s*)ldc_csrf=([^;]+)/);
  return match ? { 'x-csrf-token': match[1] } : {};
};

export function CustomerOnboardingFlow({
  initialRole,
  initialScreen = 'ENTRY',
  onCompleted,
  onCancel,
}: CustomerOnboardingFlowProps) {
  const { tp, tpv } = useI18n();

  // Navigation & State
  const [currentScreen, setCurrentScreen] = useState<OnboardingScreen>(initialScreen);
  const [selectedRole, setSelectedRole] = useState<'BORROWER' | 'LENDER' | null>(initialRole || null);

  // Form States
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);

  // Profile Form States
  const [fullName, setFullName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [preferredCommunication, setPreferredCommunication] = useState<'EMAIL' | 'SMS' | 'WHATSAPP'>('EMAIL');
  const [riskAcknowledged, setRiskAcknowledged] = useState(false);

  // Feedback, Progress & Simulation States
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [devVerificationLink, setDevVerificationLink] = useState<string | null>(null);
  const [devToken, setDevToken] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [progressState, setProgressState] = useState<string>('ACCOUNT_CREATED');
  const [completedSteps, setCompletedSteps] = useState<string[]>([]);

  // Check URL parameters on mount (e.g., email verification callback)
  // Cooldown countdown timer for email resend
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const interval = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [resendCooldown]);

  const clearMessages = () => {
    setErrorMessage(null);
    setSuccessMessage(null);
  };


  // ---------------------------------------------------------------------------
  // Action Handlers
  // ---------------------------------------------------------------------------

  const handleRoleChosen = (role: 'BORROWER' | 'LENDER') => {
    clearMessages();
    setSelectedRole(role);
    setCurrentScreen('REGISTER');
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    clearMessages();

    if (!selectedRole) {
      setErrorMessage('Please select whether you wish to Borrow or Lend.');
      return;
    }
    if (!termsAccepted || !privacyAccepted) {
      setErrorMessage('You must review and accept the Platform Terms and Privacy Notice.');
      return;
    }
    if (password.length < 12) {
      setErrorMessage('Password must be at least 12 characters and include uppercase, lowercase, and numeric digits.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/v1/onboarding/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getCsrfHeader(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          email,
          password,
          role: selectedRole,
          termsAccepted,
          privacyAccepted,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, 'Registration failed. Please try again.');
      }

      setProgressState(data.onboarding?.state || 'EMAIL_VERIFICATION_PENDING');
      setCompletedSteps(data.onboarding?.completedSteps || ['ROLE_SELECTION', 'ACCOUNT_REGISTRATION']);

      if (data.devVerificationLink) {
        setDevVerificationLink(data.devVerificationLink);
        setDevToken(data.devToken);
      } else if (data.sandboxVerificationLink) {
        // Phase 71: email isn't set up; sandbox lets the registering user confirm directly.
        setDevVerificationLink(data.sandboxVerificationLink);
        setDevToken(new URL(data.sandboxVerificationLink, window.location.origin).searchParams.get('token'));
      }
      // Say truthfully whether the email went out.
      if (data.emailDelivery && data.emailDelivery !== 'SENT' && data.message) {
        setErrorMessage(data.message);
      }

      setCurrentScreen('EMAIL_PENDING');
    } catch (err: any) {
      setErrorMessage(errorTextInUiLang(err, 'An unexpected error occurred during account creation.'));
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    clearMessages();
    setLoading(true);

    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getCsrfHeader(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, 'Invalid credentials or login failed.');
      }

      // The server session (cookie) is the source of truth for the role.
      if (data.user?.role) {
        setSelectedRole(data.user.role === 'BORROWER' ? 'BORROWER' : 'LENDER');
      }

      // Check onboarding progress
      const progressRes = await fetch('/api/v1/onboarding/progress', {
        credentials: 'same-origin',
      });
      if (progressRes.ok) {
        const progressData = await progressRes.json();
        if (progressData.success && progressData.progress) {
          setProgressState(progressData.progress.state);
          setCompletedSteps(progressData.progress.completedSteps || []);
          if (progressData.progress.state === 'EMAIL_VERIFICATION_PENDING') {
            setCurrentScreen('EMAIL_PENDING');
          } else if (progressData.progress.state === 'PROFILE_COMPLETED') {
            setCurrentScreen('PROGRESS_DASHBOARD');
          } else {
            setCurrentScreen('PROFILE');
          }
          return;
        }
      }

      setCurrentScreen('PROFILE');
    } catch (err: any) {
      setErrorMessage(errorTextInUiLang(err, 'Failed to authenticate.'));
    } finally {
      setLoading(false);
    }
  };

  const handleExecuteVerificationRequest = useCallback((tokenToVerify: string) => {
    return Promise.resolve()
      .then(async () => {
      const res = await fetch('/api/v1/onboarding/verify-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getCsrfHeader(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({ token: tokenToVerify }),
      });

      const data = await res.json();
      if (res.status === 410) {
        setCurrentScreen('EMAIL_EXPIRED');
        return;
      }
      if (!res.ok || !data.success) {
        setErrorMessage(data.error || 'Token invalid or unrecognized.');
        setCurrentScreen('EMAIL_FAILURE');
        return;
      }

      setProgressState('EMAIL_VERIFIED');
      setCompletedSteps((prev) => Array.from(new Set([...prev, 'EMAIL_VERIFICATION'])));
      setCurrentScreen('EMAIL_SUCCESS');
    })
      .catch((err: any) => {
      setErrorMessage(errorTextInUiLang(err, 'Verification failed.'));
      setCurrentScreen('EMAIL_FAILURE');
    })
      .finally(() => {
      setLoading(false);
    });
  }, []);
  const handleExecuteVerification = (tokenToVerify: string) => {
    clearMessages();
    setLoading(true);
    return handleExecuteVerificationRequest(tokenToVerify);
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const token = params.get('token');
      if (token) {
        handleExecuteVerificationRequest(token);
      }
    }
  }, [handleExecuteVerificationRequest]);

  const handleResendVerification = async () => {
    clearMessages();
    setLoading(true);
    try {
      const res = await fetch('/api/v1/onboarding/resend-verification', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getCsrfHeader(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({ email }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, 'Failed to resend verification link.');
      }

      if (data.emailDelivery && data.emailDelivery !== 'SENT') {
        setErrorMessage(data.message || "We couldn't send the verification email.");
      } else {
        setSuccessMessage(data.message || 'We sent you a new verification link.');
      }
      if (data.devVerificationLink) {
        setDevVerificationLink(data.devVerificationLink);
        setDevToken(data.devToken);
      } else if (data.sandboxVerificationLink) {
        setDevVerificationLink(data.sandboxVerificationLink);
        setDevToken(new URL(data.sandboxVerificationLink, window.location.origin).searchParams.get('token'));
      }
      setResendCooldown(60); // 60-second client cooldown
    } catch (err: any) {
      setErrorMessage(errorTextInUiLang(err, 'Resend request failed.'));
    } finally {
      setLoading(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    clearMessages();

    if (!fullName || fullName.trim().length < 2) {
      setErrorMessage('Please enter your full legal name.');
      return;
    }
    if (!/^[6-9]\d{9}$/.test(mobileNumber.trim())) {
      setErrorMessage('Please enter a valid 10-digit Indian mobile number.');
      return;
    }
    if (selectedRole === 'LENDER' && !riskAcknowledged) {
      setErrorMessage('Lenders must affirmatively acknowledge the Model A capital risk notice.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/v1/onboarding/profile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getCsrfHeader(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          fullName,
          mobileNumber,
          preferredCommunication,
          riskAcknowledged,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, 'Failed to save basic profile.');
      }

      setProgressState('PROFILE_COMPLETED');
      setCompletedSteps((prev) => Array.from(new Set([...prev, 'BASIC_PROFILE'])));
      setCurrentScreen('PROGRESS_DASHBOARD');
    } catch (err: any) {
      setErrorMessage(errorTextInUiLang(err, 'Profile save failed.'));
    } finally {
      setLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Sub-Views
  // ---------------------------------------------------------------------------

  // Screen 1: Welcome & Entry
  const renderEntry = () => (
    <div className="space-y-6 text-center max-w-xl mx-auto py-6">
      <div className="flex justify-center mb-2">
        <BankscartLogo variant="full" size="lg" />
      </div>

      <div className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
          {tp('Welcome to Bankscart Marketplace')}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {tp('Choose how you want to start.')}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 text-left">
        {/* Borrow Card */}
        <div
          onClick={() => handleRoleChosen('BORROWER')}
          className="p-6 rounded-2xl border-2 border-slate-200 dark:border-slate-800 hover:border-brand-500 dark:hover:border-brand-500 bg-white dark:bg-[#111827] shadow-sm hover:shadow-md transition-all cursor-pointer group"
        >
          <div className="w-12 h-12 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-brand-600 dark:text-brand-400 flex items-center justify-center font-bold text-xl mb-4 group-hover:scale-105 transition-transform">
            ₹
          </div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white group-hover:text-brand-600 dark:group-hover:text-brand-400 flex items-center justify-between">
            {tp('I Need Financing')}
            <ChevronRight className="w-5 h-5 text-slate-400 group-hover:translate-x-1 transition-transform" />
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
            {tp('Apply for transparent personal credit. Compare quotes with zero hidden charges and direct lender matching.')}
          </p>
          <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs font-semibold text-brand-600 dark:text-brand-400">
            {tp('Start Borrower Journey →')}
          </div>
        </div>

        {/* Lend Card */}
        <div
          onClick={() => handleRoleChosen('LENDER')}
          className="p-6 rounded-2xl border-2 border-slate-200 dark:border-slate-800 hover:border-brand-500 dark:hover:border-brand-500 bg-white dark:bg-[#111827] shadow-sm hover:shadow-md transition-all cursor-pointer group"
        >
          <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-xl mb-4 group-hover:scale-105 transition-transform">
            <Sparkles className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white group-hover:text-brand-600 dark:group-hover:text-brand-400 flex items-center justify-between">
            {tp('I Want to Lend')}
            <ChevronRight className="w-5 h-5 text-slate-400 group-hover:translate-x-1 transition-transform" />
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
            {tp('Inspect vetted borrower listings on the manual Model A marketplace. Review credit grades and select individual loans.')}
          </p>
          <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs font-semibold text-brand-600 dark:text-brand-400">
            {tp('Start Lender Journey →')}
          </div>
        </div>
      </div>

      <div className="pt-4 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span>{tp('Already have an account?')}</span>
        <button type="button"
          onClick={() => setCurrentScreen('LOGIN')}
          className="font-bold text-brand-600 dark:text-brand-400 hover:underline"
        >
          {tp("Sign In")}
        </button>
      </div>
    </div>
  );

  // Screen 2: Explicit Registration
  const renderRegister = () => (
    <div className="max-w-md mx-auto py-6 space-y-6">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setCurrentScreen('ENTRY')}
          className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white font-medium"
        >
          <ArrowLeft className="w-4 h-4" />
          {tp('Back to Role Selection')}
        </button>
        <Badge variant="brand" size="sm">
          {selectedRole === 'BORROWER' ? 'Borrower Registration' : 'Lender Registration'}
        </Badge>
      </div>

      <div className="space-y-1">
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          {tp('Create Your Bankscart Account')}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {tp('Selected Role:')} <strong className="text-slate-800 dark:text-slate-200">{selectedRole}</strong>
        </p>
      </div>

      {errorMessage && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      <form onSubmit={handleRegister} className="space-y-4">
        <Input
          label={tp('Email Address')}
          type="email"
          placeholder={tp('name@example.com')}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />

        <div className="space-y-1">
          <Input
            label={tp('Password (min. 12 characters)')}
            type="password"
            placeholder="••••••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <p className="text-xs text-slate-400 leading-tight">
            {tp('Must contain at least 12 characters, including uppercase, lowercase, and numbers.')}
          </p>
        </div>

        {/* Consents with NO pre-checked boxes */}
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={termsAccepted}
              onChange={(e) => setTermsAccepted(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              required
            />
            <span className="text-slate-700 dark:text-slate-300 leading-tight">
              {tp('I agree to the')} <span className="text-brand-600 dark:text-brand-400 font-semibold underline">{tp('Bankscart Platform Terms of Service')}</span> (v1.0).
            </span>
          </label>

          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={privacyAccepted}
              onChange={(e) => setPrivacyAccepted(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              required
            />
            <span className="text-slate-700 dark:text-slate-300 leading-tight">
              <LegalPhrase text={'I consent to personal data processing under the'} /> <span className="text-brand-600 dark:text-brand-400 font-semibold underline">{tp('Data Privacy Policy')}</span> (DPDP Act 2023).
            </span>
          </label>
        </div>

        <Button
          type="submit"
          variant="brand"
          size="lg"
          className="w-full"
          disabled={loading}
          rightIcon={loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
        >
          {loading ? 'Creating Account...' : 'Continue to Email Verification'}
        </Button>
      </form>

      <div className="text-center pt-2 text-xs text-slate-500">
        {tp('Already registered?')}{' '}
        <button type="button" onClick={() => setCurrentScreen('LOGIN')} className="font-bold text-brand-600 dark:text-brand-400 hover:underline">
          {tp('Sign In')}
        </button>
      </div>
    </div>
  );

  // Screen 3: Email Verification Pending & Development Simulator
  const renderEmailPending = () => (
    <div className="max-w-md mx-auto py-8 text-center space-y-6">
      <div className="w-16 h-16 rounded-2xl bg-sky-50 dark:bg-sky-950/60 text-brand-600 dark:text-brand-400 flex items-center justify-center mx-auto shadow-inner">
        <Mail className="w-8 h-8" />
      </div>

      <div className="space-y-2">
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          {tp('Verify Your Email Address')}
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
          {tp('We have issued a verification link to')} <strong className="text-slate-900 dark:text-slate-200">{email}</strong>{tp('. Please click the link to confirm your identity.')}
        </p>
      </div>

      {successMessage && (
        <div role="status" className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 text-xs text-emerald-700 dark:text-emerald-300">
          {successMessage}
        </div>
      )}

      {errorMessage && (
        <div role="alert" className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 text-xs text-rose-700 dark:text-rose-300">
          {errorMessage}
        </div>
      )}

      {/* Development / Sandbox Simulation Banner */}
      {devVerificationLink && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-left space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            {tp('Sandbox only')}
          </div>
          <p className="text-xs text-amber-800 dark:text-amber-400 leading-normal">
            {tp("Email isn't set up yet, so no email was sent; a copy is kept in the sandbox outbox for our staff. In the sandbox you can confirm your address here:")}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full text-xs border-amber-400 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40"
            onClick={() => {
              if (devToken) handleExecuteVerification(devToken);
            }}
          >
            {tp("Confirm my email (sandbox)")}
          </Button>
        </div>
      )}

      <div className="pt-2 space-y-2">
        <Button
          type="button"
          variant="outline"
          size="md"
          className="w-full"
          disabled={loading || resendCooldown > 0}
          onClick={handleResendVerification}
        >
          {resendCooldown > 0 ? tpv('Resend Link ({s}s)', { s: resendCooldown }) : tp('Resend Verification Link')}
        </Button>

        <button
          type="button"
          onClick={() => setCurrentScreen('REGISTER')}
          className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
        >
          {tp("Change email address")}
        </button>
      </div>
    </div>
  );

  // Screen 4: Email Verified Success
  const renderEmailSuccess = () => (
    <div className="max-w-md mx-auto py-8 text-center space-y-6">
      <div className="w-16 h-16 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto shadow-inner">
        <CheckCircle2 className="w-8 h-8" />
      </div>

      <div className="space-y-2">
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          {tp('Email Verified Successfully!')}
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
          {tp('Your email address has been authenticated. Let us now complete your basic')} {selectedRole?.toLowerCase()} {tp('profile.')}
        </p>
      </div>

      <Button
        type="button"
        variant="brand"
        size="lg"
        className="w-full"
        rightIcon={<ArrowRight className="w-4 h-4" />}
        onClick={() => setCurrentScreen('PROFILE')}
      >
        {tp("Complete Basic Profile")}
      </Button>
    </div>
  );

  // Screen 5: Email Verification Expired
  const renderEmailExpired = () => (
    <div className="max-w-md mx-auto py-8 text-center space-y-6">
      <div className="w-16 h-16 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
        <Clock className="w-8 h-8" />
      </div>

      <div className="space-y-2">
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          {tp('Verification Link Expired')}
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          {tp('Verification links remain valid for 24 hours. Please request a new link to proceed.')}
        </p>
      </div>

      <Button
        type="button"
        variant="brand"
        size="lg"
        className="w-full"
        onClick={handleResendVerification}
      >
        {tp("Send Fresh Verification Link")}
      </Button>
    </div>
  );

  // Screen 6: Email Verification Failure
  const renderEmailFailure = () => (
    <div className="max-w-md mx-auto py-8 text-center space-y-6">
      <div className="w-16 h-16 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
        <AlertCircle className="w-8 h-8" />
      </div>

      <div className="space-y-2">
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          {tp('Verification Unsuccessful')}
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          {tp('The token provided was unrecognized or may have already been consumed.')}
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <Button
          type="button"
          variant="outline"
          size="md"
          onClick={() => setCurrentScreen('REGISTER')}
        >
          {tp("Return to Registration")}
        </Button>
      </div>
    </div>
  );

  // Screen 7: Foundational Profile Completion (No PAN / Aadhaar Required in Phase 17)
  const renderProfile = () => (
    <div className="max-w-md mx-auto py-6 space-y-6">
      <div className="space-y-1">
        <Badge variant="brand" size="sm">
          {tp('Step 3 of 4: Basic Profile')}
        </Badge>
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          {selectedRole === 'BORROWER' ? 'Borrower Contact Profile' : 'Lender Contact Profile'}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {tp("Minimum contact details required for account setup. Formal identity verification (KYC) occurs in subsequent steps.")}
        </p>
      </div>

      {errorMessage && (
        <div role="alert" className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 text-xs text-rose-700 dark:text-rose-300">
          {errorMessage}
        </div>
      )}

      <form onSubmit={handleSaveProfile} className="space-y-4">
        <Input
          label={tp('Full Legal Name (as per official ID)')}
          type="text"
          placeholder={tp('e.g. Rajesh Kumar Sharma')}
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          required
        />

        <Input
          label={tp('10-Digit Mobile Number')}
          type="tel"
          placeholder="9876543210"
          value={mobileNumber}
          onChange={(e) => setMobileNumber(e.target.value)}
          required
        />

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            {tp('Preferred Communication Channel')}
          </label>
          <div className="grid grid-cols-3 gap-2 text-xs">
            {(['EMAIL', 'SMS', 'WHATSAPP'] as const).map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => setPreferredCommunication(ch)}
                className={`py-2 px-3 rounded-lg font-medium border text-center transition-all ${
                  preferredCommunication === ch
                    ? 'border-brand-600 bg-brand-50 dark:bg-brand-950 text-brand-700 dark:text-brand-300 font-bold'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                {ch}
              </button>
            ))}
          </div>
        </div>

        {/* Lender-specific Model A Risk Acknowledgement */}
        {selectedRole === 'LENDER' && (
          <AgreeToTerms
            checked={riskAcknowledged}
            onChange={setRiskAcknowledged}
            linkLabel="risk notice"
            title={tp('Risk notice for lenders')}
          >
            <p><LegalPhrase text={'Peer-to-peer lending is unsecured and carries the risk of losing your capital.'} /></p>
            <p><LegalPhrase text={"Bankscart does not guarantee the return of principal or the payment of interest. Returns are not assured (RBI NBFC-P2P Directions, 2025, paragraph 46)."} /></p>
            <p><LegalPhrase text={"You choose each loan yourself; your money is never pooled or invested automatically."} /></p>
          </AgreeToTerms>
        )}

        <Button
          type="submit"
          variant="brand"
          size="lg"
          className="w-full"
          disabled={loading}
          rightIcon={loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
        >
          {loading ? 'Saving Profile...' : 'Complete & View Progress'}
        </Button>
      </form>
    </div>
  );

  // Screen 8: Onboarding Progress Dashboard
  const renderDashboard = () => (
    <div className="max-w-xl mx-auto py-6 space-y-6">
      <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            {tp('Onboarding Progress Summary')}
          </h2>
          <p className="text-xs text-slate-500">
            {tp('Account Type:')} <strong className="text-brand-600 dark:text-brand-400">{selectedRole}</strong>
          </p>
        </div>
        <Badge variant="success" size="md" dot>
          {tp('Active Progress')}
        </Badge>
      </div>

      {/* Progress Stepper */}
      <div className="space-y-3">
        {[
          { id: 'ROLE_SELECTION', label: tp('1. Role Selection'), desc: tpv('Role selected as {role}', { role: tp(String(selectedRole ?? '')) }), done: true },
          { id: 'ACCOUNT_REGISTRATION', label: tp('2. Account Creation'), desc: 'Credentials & Terms accepted', done: true },
          { id: 'EMAIL_VERIFICATION', label: tp('3. Email Verification'), desc: 'Single-use cryptographic confirmation', done: true },
          { id: 'BASIC_PROFILE', label: tp('4. Contact Profile'), desc: 'Name, phone & preferences saved', done: completedSteps.includes('BASIC_PROFILE') },
          { id: 'KYC_VERIFICATION', label: '5. Regulatory Identity (KYC)', desc: 'PAN & Aadhaar verification', done: false, upcoming: true },
          { id: 'BANK_ACCOUNT', label: tp('6. Escrow Bank Verification'), desc: 'Penny drop bank account check', done: false, upcoming: true },
        ].map((s) => (
          <div
            key={s.id}
            className={`p-3.5 rounded-xl border flex items-start gap-3 transition-colors ${
              s.done
                ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20'
                : s.upcoming
                ? 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 opacity-70'
                : 'border-brand-300 dark:border-brand-800 bg-white dark:bg-[#111827]'
            }`}
          >
            <div className="mt-0.5">
              {s.done ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Clock className="w-5 h-5 text-slate-400" />
              )}
            </div>
            <div className="flex-1">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">{s.label}</h4>
                {s.done ? (
                  <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{tp('Completed')}</span>
                ) : (
                  <span className="text-xs text-slate-400">{tp('Next Stage')}</span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{s.desc}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-400">
        <p className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
          {tp('Foundational Onboarding Completed')}
        </p>
        <p className="leading-relaxed">
          {tp('Your initial identity and contact profile have been recorded safely on the server. You can exit this screen and resume whenever you return.')}
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <Button
          type="button"
          variant="brand"
          size="lg"
          className="flex-1"
          onClick={() => setCurrentScreen('VERIFICATION_SANDBOX')}
        >
          Proceed to Identity & Bank Verification Sandbox <ArrowRight className="w-4 h-4 ml-1.5" />
        </Button>
        {onCompleted && (
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={onCompleted}
          >
            {tp("Dashboard")}
          </Button>
        )}
      </div>
    </div>
  );

  // Screen 9: Sign In View
  const renderLogin = () => (
    <div className="max-w-md mx-auto py-6 space-y-6">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setCurrentScreen('ENTRY')}
          className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 font-medium"
        >
          <ArrowLeft className="w-4 h-4" />
          {tp('Back')}
        </button>
        <Badge variant="neutral" size="sm">
          {tp('Account Login')}
        </Badge>
      </div>

      <div className="space-y-1">
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          {tp('Sign In to Bankscart')}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {tp('Enter your credentials to resume your onboarding progress or manage your account.')}
        </p>
      </div>

      {errorMessage && (
        <div role="alert" className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 text-xs text-rose-700 dark:text-rose-300">
          {errorMessage}
        </div>
      )}

      <form onSubmit={handleLogin} className="space-y-4">
        <Input
          label={tp('Email Address')}
          type="email"
          placeholder={tp('name@example.com')}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />

        <Input
          label={tp('Password')}
          type="password"
          placeholder="••••••••••••"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />

        <Button
          type="submit"
          variant="brand"
          size="lg"
          className="w-full"
          disabled={loading}
          rightIcon={loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
        >
          {loading ? 'Authenticating...' : 'Sign In & Resume'}
        </Button>
      </form>

      <div className="text-center pt-2 text-xs text-slate-500">
        {tp('New to Bankscart?')}{' '}
        <button type="button" onClick={() => setCurrentScreen('ENTRY')} className="font-bold text-brand-600 dark:text-brand-400 hover:underline">
          {tp('Create Account')}
        </button>
      </div>
    </div>
  );

  return (
    <div className="w-full min-h-[500px] flex flex-col items-center justify-center gap-4 p-4">
      {/* Phase 82: the same Account → Identity → Details → Done tracker the customer sees after sign-in. */}
      {ACCOUNT_SCREENS.includes(currentScreen) && (
        <div className="w-full max-w-md">
          <OnboardingProgress steps={ACCOUNT_STEPS} showNextAction={false} />
        </div>
      )}
      {currentScreen === 'ENTRY' && renderEntry()}
      {currentScreen === 'ROLE_SELECTION' && renderEntry()}
      {currentScreen === 'REGISTER' && renderRegister()}
      {currentScreen === 'LOGIN' && renderLogin()}
      {currentScreen === 'EMAIL_PENDING' && renderEmailPending()}
      {currentScreen === 'EMAIL_SUCCESS' && renderEmailSuccess()}
      {currentScreen === 'EMAIL_EXPIRED' && renderEmailExpired()}
      {currentScreen === 'EMAIL_FAILURE' && renderEmailFailure()}
      {currentScreen === 'PROFILE' && renderProfile()}
      {currentScreen === 'PROGRESS_DASHBOARD' && renderDashboard()}
      {currentScreen === 'VERIFICATION_SANDBOX' && (
        <VerificationDashboard
          onBack={() => setCurrentScreen('PROGRESS_DASHBOARD')}
          onComplete={onCompleted}
        />
      )}
    </div>
  );
}
