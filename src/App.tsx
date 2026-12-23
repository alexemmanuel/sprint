/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { CheckCircle2, X, XCircle } from 'lucide-react';
import { AppView, FiatCurrencyCode, Timeframe } from './types/exchange';
import { useMarketEngine } from './hooks/useMarketEngine';
import { useExchangeState } from './hooks/useExchangeState';
import {
  auth,
  fetchUserProfileFromFirestore,
  signInWithGoogle,
  signOutGoogle,
  syncUserProfileToFirestore,
} from './firebase';
import { Header } from './components/Header';
import { OnboardingGate } from './components/OnboardingGate';
import { ProfileHomeView } from './components/ProfileHomeView';
import { QuickCashConvertView } from './components/QuickCashConvertView';
import { TradeTerminalView } from './components/TradeTerminalView';
import { P2PMarketplaceView } from './components/P2PMarketplaceView';
import { MarketsView } from './components/MarketsView';
import { WalletView } from './components/WalletView';
import { WalletConnectModal } from './components/WalletConnectModal';
import { LegalDocType, LegalModal } from './components/LegalModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { JarvisAssistant } from './components/JarvisAssistant';
import { DAppBrowserView } from './components/DAppBrowserView';

interface ToastItem {
  id: string;
  message: string;
  tone: 'success' | 'error';
}

const THEME_STORAGE_KEY = 'sprint_theme_v1';

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('home');
  const [selectedFiat, setSelectedFiat] = useState<FiatCurrencyCode>('USD');
  const [selectedSymbol, setSelectedSymbol] = useState<string>('BTCUSDT');
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');
  const [walletModalOpen, setWalletModalOpen] = useState<boolean>(false);
  const [legalDoc, setLegalDoc] = useState<LegalDocType | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // default to green & white light theme
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const market = useMarketEngine(selectedSymbol, timeframe);
  const exchange = useExchangeState(market.markets, firebaseUser);

  const notify = useCallback((message: string, tone: 'success' | 'error') => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  // Listen for Firebase Google Authentication state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Load persisted profile from Firestore when Google user signs in
  useEffect(() => {
    if (!firebaseUser) return;
    let cancelled = false;

    const hydrateProfile = async () => {
      try {
        const remote = await fetchUserProfileFromFirestore(firebaseUser);
        if (cancelled) return;
        const patch: Partial<typeof exchange.profile> = {};
        if (remote?.displayName && !exchange.profile.displayName) {
          patch.displayName = remote.displayName;
        } else if (!exchange.profile.displayName && firebaseUser.displayName) {
          patch.displayName = firebaseUser.displayName;
        }
        if (remote?.email && !exchange.profile.email) {
          patch.email = remote.email;
        } else if (!exchange.profile.email && firebaseUser.email) {
          patch.email = firebaseUser.email;
        }
        if (remote?.handle && !exchange.profile.handle) {
          patch.handle = remote.handle;
        }
        if (Object.keys(patch).length > 0) {
          exchange.updateProfile(patch);
        }
      } catch (error) {
        console.error('Failed to hydrate Firestore user profile:', error);
      }
    };

    void hydrateProfile();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseUser?.uid]);

  // Sync profile + wallet metadata to Firestore when authenticated
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    syncUserProfileToFirestore(firebaseUser, exchange.profile, exchange.web3Wallet).catch(
      (error) => {
        console.error('Failed to sync profile to Firestore:', error);
      }
    );
  }, [
    firebaseUser,
    exchange.profile.displayName,
    exchange.profile.handle,
    exchange.profile.email,
    exchange.profile.kycLevel,
    exchange.web3Wallet?.providerName,
    exchange.web3Wallet?.address,
  ]);

  const handleGoogleSignIn = useCallback(async () => {
    setAuthBusy(true);
    try {
      const user = await signInWithGoogle();
      notify(`Signed in as ${user.displayName || user.email || 'Google user'}.`, 'success');
    } catch (error) {
      const msg =
        error instanceof Error && error.message.includes('popup-closed-by-user')
          ? 'Google sign-in popup was closed before completing.'
          : 'Google sign-in failed. Please allow popups and try again.';
      notify(msg, 'error');
    } finally {
      setAuthBusy(false);
    }
  }, [notify]);

  const handleGoogleSignOut = useCallback(async () => {
    try {
      await signOutGoogle();
      notify('Signed out of Google account.', 'success');
    } catch {
      notify('Could not sign out. Please try again.', 'error');
    }
  }, [notify]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const isActiveUser = Boolean(firebaseUser && exchange.web3Wallet);

  const handleSelectPairAndTrade = (symbol: string) => {
    if (!isActiveUser) return;
    setSelectedSymbol(symbol);
    setActiveView('trade');
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      <Header
        activeView={activeView}
        onSelectView={setActiveView}
        selectedFiat={selectedFiat}
        onSelectFiat={setSelectedFiat}
        theme={theme}
        onSetTheme={setTheme}
        web3Wallet={exchange.web3Wallet}
        firebaseUser={firebaseUser}
        isActiveUser={isActiveUser}
        onOpenWalletModal={() => setWalletModalOpen(true)}
      />

      <main className="flex-1">
        {!isActiveUser ? (
          <OnboardingGate
            firebaseUser={firebaseUser}
            authLoading={authLoading}
            authBusy={authBusy}
            web3Wallet={exchange.web3Wallet}
            selectedFiat={selectedFiat}
            onSelectFiat={setSelectedFiat}
            onGoogleSignIn={handleGoogleSignIn}
            onGoogleSignOut={handleGoogleSignOut}
            onOpenWalletModal={() => setWalletModalOpen(true)}
          />
        ) : (
          <>
            {activeView === 'home' && (
              <ProfileHomeView
                profile={exchange.profile}
                firebaseUser={firebaseUser}
                selectedFiat={selectedFiat}
                theme={theme}
                balances={exchange.balances}
                markets={market.markets}
                transactions={exchange.transactions}
                tradesCount={exchange.trades.length}
                totalVolumeUSD={exchange.trades.reduce((sum, t) => sum + t.total, 0)}
                web3Wallet={exchange.web3Wallet}
                security={exchange.security}
                onSetTheme={setTheme}
                onSelectFiat={setSelectedFiat}
                onUpdateProfile={exchange.updateProfile}
                onUpdateSecurity={exchange.updateSecuritySettings}
                onVerifySignature={exchange.verifyWalletSignature}
                onSubmitKycLevel1={exchange.submitKycLevel1}
                onSubmitKycLevel2={exchange.submitKycLevel2}
                onNavigate={setActiveView}
                onOpenWalletModal={() => setWalletModalOpen(true)}
                onOpenLegal={setLegalDoc}
                onGoogleSignOut={handleGoogleSignOut}
                onNotify={notify}
              />
            )}

            {activeView === 'quick' && (
              <QuickCashConvertView
                selectedFiat={selectedFiat}
                balances={exchange.balances}
                markets={market.markets}
                conversions={exchange.conversions}
                transactions={exchange.transactions}
                web3Wallet={exchange.web3Wallet}
                profile={exchange.profile}
                onDepositUsdt={exchange.depositUsdtByFiat}
                onRecordPaystackOrder={exchange.recordPaystackOrder}
                onConfirmPaystackSettlement={exchange.confirmPaystackSettlement}
                onSellUsdt={exchange.sellUsdtToFiat}
                onConvertCrypto={exchange.convertCrypto}
                onNotify={notify}
                onOpenTradeChart={handleSelectPairAndTrade}
                onOpenWalletModal={() => setWalletModalOpen(true)}
                onGoToP2P={() => setActiveView('p2p')}
                onGoToVerify={() => setActiveView('home')}
              />
            )}

            {activeView === 'trade' && (
              <TradeTerminalView
                theme={theme}
                selectedFiat={selectedFiat}
                markets={market.markets}
                activePair={market.activePair}
                onSelectSymbol={setSelectedSymbol}
                timeframe={timeframe}
                onTimeframeChange={setTimeframe}
                candles={market.candles}
                isLoadingCandles={market.isLoadingCandles}
                asks={market.asks}
                bids={market.bids}
                recentTrades={market.recentTrades}
                balances={exchange.balances}
                orders={exchange.orders}
                positions={exchange.positions}
                trades={exchange.trades}
                onPlaceOrder={exchange.placeOrder}
                onCancelOrder={exchange.cancelOrder}
                onClosePosition={exchange.closePosition}
                onNotify={notify}
                onGoToP2P={() => setActiveView('quick')}
              />
            )}

            {activeView === 'p2p' && (
              <P2PMarketplaceView
                selectedFiat={selectedFiat}
                firebaseUser={firebaseUser}
                offers={exchange.p2pOffers}
                orders={exchange.p2pOrders}
                web3Wallet={exchange.web3Wallet}
                profile={exchange.profile}
                vaultExists={exchange.vaultExists}
                liveBalances={exchange.liveBalances}
                onCreateOrder={exchange.createP2POrder}
                onSendMessage={exchange.sendP2PMessage}
                onMarkPaid={exchange.markP2PPaid}
                onSettleOnChain={exchange.settleP2POrderOnChain}
                onCancelOrder={exchange.cancelP2POrder}
                onPublishAd={exchange.publishP2PAd}
                onCloseOffer={exchange.closeP2POffer}
                onUnlockVault={exchange.unlockDeviceVault}
                onNotify={notify}
                onGoToWallet={() => setActiveView('wallet')}
                onOpenWalletModal={() => setWalletModalOpen(true)}
              />
            )}

            {activeView === 'markets' && (
              <MarketsView
                selectedFiat={selectedFiat}
                markets={market.markets}
                onTradePair={handleSelectPairAndTrade}
                onGoToP2P={() => setActiveView('p2p')}
              />
            )}

            {activeView === 'wallet' && (
              <WalletView
                selectedFiat={selectedFiat}
                balances={exchange.balances}
                markets={market.markets}
                transactions={exchange.transactions}
                web3Wallet={exchange.web3Wallet}
                security={exchange.security}
                onOpenWalletConnect={() => setWalletModalOpen(true)}
                onVerifySignature={exchange.verifyWalletSignature}
                onTransferInternal={exchange.transferInternal}
                onSubmitWithdraw={exchange.submitWithdraw}
                onUpdateSecurity={exchange.updateSecuritySettings}
                onAddWhitelistedAddress={exchange.addWhitelistedAddress}
                onNotify={notify}
                onGoToP2P={() => setActiveView('p2p')}
                vaultExists={exchange.vaultExists}
                liveBalances={exchange.liveBalances}
                liveBalancesLoading={exchange.liveBalancesLoading}
                onRefreshBalances={exchange.refreshLiveBalances}
                onEncryptVault={exchange.encryptAndSaveVault}
                onUnlockVault={exchange.unlockDeviceVault}
                onBroadcastTransfer={exchange.broadcastOnChainTransfer}
              />
            )}

            {activeView === 'browser' && (
              <DAppBrowserView
                web3Wallet={exchange.web3Wallet}
                onOpenWalletModal={() => setWalletModalOpen(true)}
                onNotify={notify}
              />
            )}
          </>
        )}
      </main>

      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] mt-8">
        <div className="max-w-[1440px] mx-auto px-4 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
          <span className="font-medium text-[var(--text-muted)]">
            © {new Date().getFullYear()} Sprint Exchange
          </span>
          <div className="flex items-center gap-5">
            <PWAInstallButton variant="button" />
            <button
              type="button"
              onClick={() => setLegalDoc('privacy')}
              className="hover:text-[var(--accent)] transition-colors cursor-pointer"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => setLegalDoc('terms')}
              className="hover:text-[var(--accent)] transition-colors cursor-pointer"
            >
              Terms &amp; Conditions
            </button>
          </div>
        </div>
      </footer>

      <OfflineIndicator />

      {isActiveUser && firebaseUser && (
        <JarvisAssistant
          firebaseUser={firebaseUser}
          profile={exchange.profile}
          web3Wallet={exchange.web3Wallet}
          activeView={activeView}
          selectedFiat={selectedFiat}
          walletConnected={Boolean(exchange.web3Wallet)}
          vaultUnlocked={Boolean(exchange.web3Wallet?.privateKeys)}
          onNotify={notify}
        />
      )}

      <LegalModal
        doc={legalDoc}
        onSelectDoc={setLegalDoc}
        onClose={() => setLegalDoc(null)}
      />

      <WalletConnectModal
        open={walletModalOpen}
        onClose={() => setWalletModalOpen(false)}
        web3Wallet={exchange.web3Wallet}
        onConnectProvider={exchange.connectWalletProvider}
        onCreateWalletFromSeed={exchange.createWalletFromSeed}
        onImportBySeed={exchange.importWalletBySeed}
        onImportByPrivateKey={exchange.importWalletByPrivateKey}
        onSwitchEvmNetwork={exchange.switchEvmNetwork}
        onSwitchBtcFormat={exchange.switchBtcAddressFormat}
        onVerifySignature={exchange.verifyWalletSignature}
        onDisconnect={exchange.disconnectWeb3Wallet}
        onRemoveLocalWallet={exchange.removeInstalledSprintWallet}
        onNotify={notify}
        vaultExists={exchange.vaultExists}
        liveBalances={exchange.liveBalances}
        liveBalancesLoading={exchange.liveBalancesLoading}
        onRefreshBalances={exchange.refreshLiveBalances}
        onEncryptVault={exchange.encryptAndSaveVault}
        onUnlockVault={exchange.unlockDeviceVault}
        onBroadcastTransfer={exchange.broadcastOnChainTransfer}
      />

      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-18 right-4 z-50 flex flex-col gap-2 w-80 max-w-[calc(100vw-2rem)]"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className="flex items-start gap-2.5 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-md p-3.5 shadow-xl text-xs"
            >
              {t.tone === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 text-[var(--sell)] shrink-0 mt-0.5" />
              )}
              <div className="flex-1 min-w-0 text-[var(--text-primary)] leading-relaxed">
                {t.message}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
