import React from 'react';
import type { User } from 'firebase/auth';
import { Moon, Sun, Wallet, Zap } from 'lucide-react';
import { AppView, ConnectedWeb3Wallet, FiatCurrencyCode } from '../types/exchange';
import { FIAT_CURRENCIES, FIAT_CURRENCY_LIST, formatFiat } from '../data/markets';
import { PWAInstallButton } from './PWAInstallButton';

interface HeaderProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  selectedFiat: FiatCurrencyCode;
  onSelectFiat: (code: FiatCurrencyCode) => void;
  theme: 'light' | 'dark';
  onSetTheme: (theme: 'light' | 'dark') => void;
  web3Wallet: ConnectedWeb3Wallet | null;
  firebaseUser: User | null;
  isActiveUser: boolean;
  onOpenWalletModal: () => void;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'quick', label: 'USDT & Convert' },
  { id: 'trade', label: 'Trade' },
  { id: 'p2p', label: 'P2P' },
  { id: 'markets', label: 'Markets' },
  { id: 'wallet', label: 'Wallet' },
  { id: 'browser', label: 'Browser' },
];

export const Header: React.FC<HeaderProps> = ({
  activeView,
  onSelectView,
  selectedFiat,
  onSelectFiat,
  theme,
  onSetTheme,
  web3Wallet,
  firebaseUser,
  isActiveUser,
  onOpenWalletModal,
}) => {
  const shortAddress = web3Wallet
    ? `${web3Wallet.address.slice(0, 6)}...${web3Wallet.address.slice(-4)}`
    : null;
  const fiatCfg = FIAT_CURRENCIES[selectedFiat];

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border-subtle)]">
      {/* Primary Top Row — Sprint, Active-User Navigation, Icon-Only Theme Switch & Auth/Wallet */}
      <div className="bg-[var(--header-bg)] border-b border-[var(--header-border)] h-14 px-4 lg:px-6 flex items-center justify-between gap-3 flex-nowrap">
        {/* Left: Sprint Brand Wordmark */}
        <button
          type="button"
          onClick={() => {
            if (isActiveUser) onSelectView('home');
          }}
          title={isActiveUser ? 'Sprint Home & Profile' : 'Sprint'}
          className={`relative flex items-center gap-2 py-2 text-lg tracking-tight transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-white ${
            isActiveUser && activeView === 'home'
              ? 'font-extrabold text-white'
              : 'font-bold text-white/95 hover:text-white'
          }`}
        >
          <span className="w-6 h-6 rounded bg-white text-[#008A4A] dark:bg-[#0ECB81] dark:text-[#05160E] inline-flex items-center justify-center shrink-0">
            <Zap className="w-3.5 h-3.5 fill-current" />
          </span>
          <span style={{ fontFamily: 'var(--font-display)' }}>Sprint</span>
          {isActiveUser && activeView === 'home' && (
            <span className="absolute -bottom-1.5 left-0 right-0 h-[2.5px] bg-white dark:bg-[#0ECB81] rounded-full" />
          )}
        </button>

        {/* Center (Desktop): Primary Navigation ONLY visible when user is active */}
        {isActiveUser && (
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-x-5 lg:gap-x-7"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectView(item.id)}
                  className={`relative py-2.5 text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-white ${
                    isActive
                      ? 'font-extrabold text-white tracking-tight'
                      : 'font-medium text-emerald-100/80 dark:text-[#86A698] hover:text-white'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-white dark:bg-[#0ECB81] rounded-full" />
                  )}
                </button>
              );
            })}
          </nav>
        )}

        {/* Right: Install App Button + Icon-Only Theme Switch + Google Auth / Wallet Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton variant="header" />

          <div
            role="group"
            aria-label="Theme selection"
            className="inline-flex items-center bg-white/15 dark:bg-[#16231D] border border-white/25 dark:border-[#2C4339] rounded-md p-0.5"
          >
            <button
              type="button"
              onClick={() => onSetTheme('light')}
              aria-label="Light theme"
              title="Light theme"
              className={`p-1.5 rounded transition-colors cursor-pointer ${
                theme === 'light'
                  ? 'bg-white text-[#007E43] dark:bg-[#0ECB81] dark:text-[#05160E]'
                  : 'text-white/85 dark:text-[#86A698] hover:text-white'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onSetTheme('dark')}
              aria-label="Dark theme"
              title="Dark theme"
              className={`p-1.5 rounded transition-colors cursor-pointer ${
                theme === 'dark'
                  ? 'bg-white text-[#007E43] dark:bg-[#0ECB81] dark:text-[#05160E]'
                  : 'text-white/85 dark:text-[#86A698] hover:text-white'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
            </button>
          </div>

          {firebaseUser && (
            <button
              type="button"
              onClick={onOpenWalletModal}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-white ${
                web3Wallet
                  ? 'bg-white/15 hover:bg-white/25 text-white border border-white/30 dark:bg-[#16231D] dark:border-[#2C4339] dark:hover:border-[#0ECB81]/60 font-mono tabular-nums'
                  : 'bg-white text-[#007E43] hover:bg-emerald-50 dark:bg-[#0ECB81] dark:text-[#05160E] dark:hover:bg-[#16DF91]'
              }`}
            >
              <Wallet className="w-3.5 h-3.5 shrink-0" />
              <span>{shortAddress || 'Connect Wallet'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Mobile Navigation Row (ONLY visible when user is active) */}
      {isActiveUser && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden bg-[var(--header-bg)] border-b border-[var(--header-border)] px-4 flex items-center gap-5 overflow-x-auto"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`relative py-2.5 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'font-extrabold text-white tracking-tight'
                    : 'font-medium text-emerald-100/80 dark:text-[#86A698] hover:text-white'
                }`}
              >
                {item.label}
                {isActive && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-white dark:bg-[#0ECB81] rounded-full" />
                )}
              </button>
            );
          })}
        </nav>
      )}

      {/* Global Currency Selector Bar (ONLY visible when active, without 'Display Currency:' label) */}
      {isActiveUser && (
        <div className="bg-[var(--header-sub-bg)] px-4 lg:px-6 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            {FIAT_CURRENCY_LIST.map((code) => {
              const active = selectedFiat === code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => onSelectFiat(code)}
                  className={`px-2 py-0.5 rounded font-mono transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  {code}
                </button>
              );
            })}
          </div>

          {selectedFiat !== 'USD' && (
            <span className="font-mono tabular-nums text-[var(--text-secondary)]">
              1 USD = {formatFiat(fiatCfg.ratePerUSD, selectedFiat)} ({fiatCfg.name})
            </span>
          )}
        </div>
      )}
    </header>
  );
};
