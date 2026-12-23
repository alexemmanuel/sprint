import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'row' | 'button' | 'header';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'button' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
      return;
    }
    setShowGuide(true);
  };

  const renderGuideModal = () => {
    if (!showGuide || typeof document === 'undefined') return null;

    return createPortal(
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sprint-install-title"
        onClick={() => setShowGuide(false)}
      >
        <div
          className="w-full max-w-sm rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] p-6 shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-3">
            <h3
              id="sprint-install-title"
              className="text-base font-bold text-[var(--text-primary)]"
            >
              {isIOS ? 'Install on iPhone / iPad' : 'Install Sprint App'}
            </h3>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              aria-label="Close"
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {isIOS ? (
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              1. Tap the <strong className="text-[var(--text-primary)]">Share</strong> button in
              Safari&apos;s toolbar.
              <br />
              2. Scroll down and tap{' '}
              <strong className="text-[var(--text-primary)]">Add to Home Screen</strong>.
            </p>
          ) : (
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              1. Open Sprint directly in{' '}
              <strong className="text-[var(--text-primary)]">Chrome</strong> or your mobile browser
              (outside any preview frame).
              <br />
              2. Tap the browser menu (<strong className="text-[var(--text-primary)]">⋮</strong>)
              and select <strong className="text-[var(--text-primary)]">Install app</strong> or{' '}
              <strong className="text-[var(--text-primary)]">Add to Home screen</strong>.
            </p>
          )}
          <button
            type="button"
            onClick={() => setShowGuide(false)}
            className="mt-5 w-full h-11 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer"
          >
            Got it
          </button>
        </div>
      </div>,
      document.body
    );
  };

  if (variant === 'header') {
    return (
      <>
        <button
          type="button"
          onClick={handleClick}
          aria-label="Install Sprint app"
          title={isInstallable ? 'Install Sprint app' : 'How to install Sprint app on your phone'}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md bg-white/15 hover:bg-white/25 text-white border border-white/25 dark:bg-[#16231D] dark:border-[#2C4339] dark:hover:border-[#0ECB81]/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Install App</span>
          <span className="sm:hidden">Install</span>
        </button>
        {renderGuideModal()}
      </>
    );
  }

  if (isInstallable) {
    if (variant === 'row') {
      return (
        <button
          type="button"
          onClick={handleClick}
          className="w-full px-4 min-h-[58px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
        >
          <div className="flex items-center gap-3.5">
            <Smartphone className="w-5 h-5 text-[var(--accent)] stroke-[1.75] shrink-0" />
            <span className="text-sm font-medium text-[var(--text-primary)]">
              Install Sprint App
            </span>
          </div>
          <span className="text-xs font-semibold text-[var(--accent)]">Install</span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-full bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] transition-colors whitespace-nowrap cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 text-[var(--accent)]" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        {variant === 'row' ? (
          <button
            type="button"
            onClick={() => setShowGuide(true)}
            className="w-full px-4 min-h-[58px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3.5">
              <Smartphone className="w-5 h-5 text-[var(--accent)] stroke-[1.75] shrink-0" />
              <span className="text-sm font-medium text-[var(--text-primary)]">
                Install Sprint on iOS
              </span>
            </div>
            <span className="text-xs font-semibold text-[var(--accent)]">Guide</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowGuide(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-full bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Smartphone className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Install on iOS</span>
          </button>
        )}
        {renderGuideModal()}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 inline-flex items-center gap-2 rounded-full bg-[var(--warning)] px-3.5 py-2 text-xs font-semibold text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline Mode — Cached app data active</span>
    </div>
  );
};
