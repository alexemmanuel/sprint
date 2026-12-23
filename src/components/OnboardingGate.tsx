import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRight,
  CheckCircle2,
  Globe,
  KeyRound,
  PlusCircle,
  ShieldCheck,
  UserCircle2,
  Wallet,
} from 'lucide-react';
import { ConnectedWeb3Wallet, FiatCurrencyCode } from '../types/exchange';
import { FIAT_CURRENCY_LIST } from '../data/markets';

interface OnboardingGateProps {
  firebaseUser: User | null;
  authLoading: boolean;
  authBusy: boolean;
  web3Wallet: ConnectedWeb3Wallet | null;
  selectedFiat: FiatCurrencyCode;
  onSelectFiat: (code: FiatCurrencyCode) => void;
  onGoogleSignIn: () => void;
  onGoogleSignOut: () => void;
  onOpenWalletModal: () => void;
}

export const OnboardingGate: React.FC<OnboardingGateProps> = ({
  firebaseUser,
  authLoading,
  authBusy,
  web3Wallet,
  selectedFiat,
  onSelectFiat,
  onGoogleSignIn,
  onGoogleSignOut,
  onOpenWalletModal,
}) => {
  const [setupTab, setSetupTab] = useState<'signin' | 'security'>('signin');
  const [showFiatMenu, setShowFiatMenu] = useState(false);

  return (
    <div className="max-w-5xl mx-auto px-4 lg:px-8 py-6 sm:py-10">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Main Login & Account Setup Column */}
        <section className="lg:col-span-7 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl overflow-hidden">
          {/* Top Bar */}
          <div className="px-5 h-14 flex items-center justify-between border-b border-[var(--border-subtle)]">
            <span className="w-9" aria-hidden="true" />
            <h1 className="text-base font-bold text-[var(--text-primary)] tracking-tight">
              Account Access
            </h1>
            <div className="flex items-center relative">
              <button
                type="button"
                onClick={() => setShowFiatMenu((v) => !v)}
                aria-label="Select currency"
                title={`Currency (${selectedFiat})`}
                className="w-9 h-9 rounded-full inline-flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
              >
                <Globe className="w-4 h-4" />
              </button>
              {showFiatMenu && (
                <div className="absolute right-0 top-11 z-20 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl shadow-lg p-1.5 flex items-center gap-1">
                  {FIAT_CURRENCY_LIST.map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => {
                        onSelectFiat(code);
                        setShowFiatMenu(false);
                      }}
                      className={`px-2.5 py-1.5 text-xs font-mono rounded-lg transition-colors cursor-pointer ${
                        selectedFiat === code
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-bold'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {code}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Identity Header Block */}
          <div className="px-6 pt-6 pb-5 flex items-center gap-4">
            {firebaseUser?.photoURL && firebaseUser.photoURL.startsWith('https://') ? (
              <img
                src={firebaseUser.photoURL}
                alt={firebaseUser.displayName || 'Account avatar'}
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-full object-cover border border-[var(--border-subtle)] shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-strong)] flex items-center justify-center text-[var(--text-secondary)] shrink-0">
                <UserCircle2 className="w-9 h-9 stroke-[1.5]" />
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xl font-bold text-[var(--text-primary)] truncate">
                {firebaseUser
                  ? firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Sprint Account'
                  : 'Welcome to Sprint'}
              </div>
              {firebaseUser?.email && (
                <div className="text-xs text-[var(--text-muted)] mt-1 truncate">
                  {firebaseUser.email}
                </div>
              )}
            </div>
          </div>

          {/* Horizontal Underline Tabs */}
          <div className="px-6 flex items-center gap-7 border-b border-[var(--border-subtle)]">
            {[
              { id: 'signin' as const, label: 'Sign In' },
              { id: 'security' as const, label: 'Security' },
            ].map((tab) => {
              const selected = setupTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSetupTab(tab.id)}
                  className={`relative pb-3 text-sm transition-colors whitespace-nowrap cursor-pointer ${
                    selected
                      ? 'font-bold text-[var(--text-primary)]'
                      : 'font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.label}
                  {selected && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-[var(--text-primary)] rounded-full" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Clean Interactive Tap List Rows */}
          <div className="divide-y divide-[var(--border-subtle)] px-2">
            {setupTab === 'signin' && (
              <>
                <button
                  type="button"
                  onClick={firebaseUser ? undefined : onGoogleSignIn}
                  disabled={authBusy || authLoading}
                  className="w-full px-4 min-h-[60px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer disabled:opacity-60"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29A11.98 11.98 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.98-3.09z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                      />
                    </svg>
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      Google Authentication
                    </span>
                  </div>
                  <div className="flex items-center shrink-0">
                    {firebaseUser ? (
                      <CheckCircle2 className="w-4 h-4 text-[var(--accent)]" />
                    ) : (
                      <ArrowRight className="w-4 h-4 text-[var(--text-muted)]" />
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!firebaseUser) {
                      onGoogleSignIn();
                    } else {
                      onOpenWalletModal();
                    }
                  }}
                  className="w-full px-4 min-h-[60px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <PlusCircle className="w-5 h-5 text-[var(--text-primary)] stroke-[1.75] shrink-0" />
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      Create New Wallet
                    </span>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!firebaseUser) {
                      onGoogleSignIn();
                    } else {
                      onOpenWalletModal();
                    }
                  }}
                  className="w-full px-4 min-h-[60px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <Wallet className="w-5 h-5 text-[var(--text-primary)] stroke-[1.75] shrink-0" />
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      Connect Existing Wallet
                    </span>
                  </div>
                  {web3Wallet ? (
                    <CheckCircle2 className="w-4 h-4 text-[var(--accent)] shrink-0" />
                  ) : (
                    <ArrowRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                  )}
                </button>
              </>
            )}

            {setupTab === 'security' && (
              <>
                <div className="px-4 py-4 flex items-start gap-3.5">
                  <ShieldCheck className="w-5 h-5 text-[var(--accent)] shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">
                      Verified Google Identity
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                      Every session is authenticated through Firebase Google Sign-In with owner-only Firestore rules.
                    </p>
                  </div>
                </div>
                <div className="px-4 py-4 flex items-start gap-3.5">
                  <KeyRound className="w-5 h-5 text-[var(--text-primary)] shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">
                      Device-Only Self-Custody Keys
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                      Your recovery phrase and private keys never leave your browser and are never transmitted to any server.
                    </p>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Bottom Full-Width Pill CTA */}
          <div className="px-6 pt-5 pb-6 flex flex-col gap-2.5 border-t border-[var(--border-subtle)] mt-2">
            {!firebaseUser ? (
              <button
                type="button"
                onClick={onGoogleSignIn}
                disabled={authBusy || authLoading}
                className="w-full h-12 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <span>{authBusy ? 'Signing in with Google...' : 'Continue with Google'}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onOpenWalletModal}
                  className="w-full h-12 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Wallet className="w-4 h-4" />
                  <span>Create or Connect Wallet</span>
                </button>
                <button
                  type="button"
                  onClick={onGoogleSignOut}
                  className="w-full h-11 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-sm font-semibold transition-colors cursor-pointer"
                >
                  Log Out
                </button>
              </>
            )}
          </div>
        </section>

        {/* Desktop Companion Panel: Activation Checklist */}
        <aside className="lg:col-span-5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 flex flex-col gap-5">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Activate Your Account
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
              Complete both steps to activate your account.
            </p>
          </div>

          <div className="divide-y divide-[var(--border-subtle)]">
            <div className="py-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  01. Google Sign-In
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">
                  {firebaseUser ? firebaseUser.email : 'Authenticate with your Google account'}
                </div>
              </div>
              <span
                className={`text-xs font-semibold shrink-0 ${
                  firebaseUser ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {firebaseUser ? 'Done' : 'Pending'}
              </span>
            </div>

            <div className="py-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  02. Multi-Chain Wallet
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">
                  Create a new Sprint Wallet or connect an existing one
                </div>
              </div>
              <span
                className={`text-xs font-semibold shrink-0 ${
                  web3Wallet ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {web3Wallet ? 'Done' : 'Pending'}
              </span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
