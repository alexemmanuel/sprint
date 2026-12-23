import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Lock,
  MessageSquare,
  Plus,
  Send,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  FIAT_CURRENCIES,
  MIN_USDT_FIAT_NGN,
  NIGERIAN_PAYMENT_METHODS,
  P2P_ASSET_NETWORKS,
  P2P_NETWORK_LABELS,
  USDT_TO_NGN_RATE,
  fiatToUsd,
  formatFiat,
  getMinFiatAmount,
  ngnToUsd,
  usdToFiat,
} from '../data/markets';
import {
  ConnectedWeb3Wallet,
  FiatCurrencyCode,
  NigerianPaymentMethod,
  P2PChatMessage,
  P2PCryptoAsset,
  P2POffer,
  P2POrder,
  P2PSettlementNetwork,
  UserProfile,
} from '../types/exchange';
import { CoinIcon } from './CoinIcon';
import { ActionResult } from '../hooks/useExchangeState';
import { BroadcastResult, LiveOnChainBalances } from '../utils/onChain';
import { subscribeToP2POrderMessages } from '../firebase';

interface P2PMarketplaceViewProps {
  selectedFiat: FiatCurrencyCode;
  firebaseUser: User | null;
  offers: P2POffer[];
  orders: P2POrder[];
  web3Wallet: ConnectedWeb3Wallet | null;
  profile: UserProfile;
  vaultExists: boolean;
  liveBalances: LiveOnChainBalances | null;
  onCreateOrder: (
    offer: P2POffer,
    fiatNGN: number,
    paymentMethod: NigerianPaymentMethod,
    sellerPayoutAccount?: { accountNumber: string; accountHolder: string }
  ) => Promise<{ ok: boolean; message: string; order?: P2POrder }>;
  onSendMessage: (order: P2POrder, text: string) => Promise<ActionResult>;
  onMarkPaid: (order: P2POrder) => Promise<ActionResult>;
  onSettleOnChain: (order: P2POrder) => Promise<BroadcastResult>;
  onCancelOrder: (order: P2POrder) => Promise<ActionResult>;
  onPublishAd: (ad: {
    side: 'buy' | 'sell';
    asset: P2PCryptoAsset;
    network: P2PSettlementNetwork;
    priceNGN: number;
    availableCrypto: number;
    minNGN: number;
    maxNGN: number;
    paymentMethods: NigerianPaymentMethod[];
    accountNumber: string;
    accountHolder: string;
    terms: string;
  }) => Promise<ActionResult>;
  onCloseOffer: (offerId: string) => Promise<ActionResult>;
  onUnlockVault: (passphrase: string) => Promise<ActionResult>;
  onNotify: (msg: string, tone: 'success' | 'error') => void;
  onGoToWallet: () => void;
  onOpenWalletModal: () => void;
}

const P2P_ASSETS: P2PCryptoAsset[] = ['USDT', 'BTC', 'ETH', 'USDC'];

function readLiveBalanceForP2P(
  liveBalances: LiveOnChainBalances | null,
  asset: P2PCryptoAsset,
  network: P2PSettlementNetwork
): string | null {
  if (!liveBalances) return null;
  if (network === 'bitcoin') return liveBalances.bitcoin?.balance ?? null;
  if (network === 'solana') return liveBalances.solana?.balance ?? null;
  const evmRow = liveBalances.evm[network];
  if (!evmRow || evmRow.error) return null;
  if (asset === 'USDT') return evmRow.usdtBalance;
  if (asset === 'USDC') return evmRow.usdcBalance;
  if (asset === 'ETH') return evmRow.nativeBalance;
  return null;
}

export const P2PMarketplaceView: React.FC<P2PMarketplaceViewProps> = ({
  selectedFiat,
  firebaseUser,
  offers,
  orders,
  web3Wallet,
  profile,
  vaultExists,
  liveBalances,
  onCreateOrder,
  onSendMessage,
  onMarkPaid,
  onSettleOnChain,
  onCancelOrder,
  onPublishAd,
  onCloseOffer,
  onUnlockVault,
  onNotify,
  onGoToWallet,
  onOpenWalletModal,
}) => {
  const [sectionTab, setSectionTab] = useState<'market' | 'my_orders'>('market');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [asset, setAsset] = useState<P2PCryptoAsset>('USDT');
  const [amountFilter, setAmountFilter] = useState<string>('');
  const [paymentFilter, setPaymentFilter] = useState<NigerianPaymentMethod | 'All'>('All');
  const [verifiedOnly, setVerifiedOnly] = useState<boolean>(false);

  const fiatMeta = FIAT_CURRENCIES[selectedFiat];
  const ngnToDisplay = (ngn: number) => usdToFiat(ngnToUsd(ngn), selectedFiat);
  const displayToNgn = (displayVal: number) =>
    Math.round(fiatToUsd(displayVal, selectedFiat) * USDT_TO_NGN_RATE);
  const formatDisplayFiat = (ngn: number, decimals?: number) =>
    formatFiat(ngnToDisplay(ngn), selectedFiat, decimals);
  const minDisplayAmount = getMinFiatAmount(MIN_USDT_FIAT_NGN, selectedFiat);

  // Trade Creation Modal
  const [selectedOffer, setSelectedOffer] = useState<P2POffer | null>(null);
  const [tradeFiatInput, setTradeFiatInput] = useState<string>(String(minDisplayAmount));
  const [selectedPayment, setSelectedPayment] = useState<NigerianPaymentMethod>('Opay');
  const [takerBankNumber, setTakerBankNumber] = useState<string>('');
  const [takerBankHolder, setTakerBankHolder] = useState<string>('');
  const [placingOrderBusy, setPlacingOrderBusy] = useState<boolean>(false);

  // Active Smart Vault Room Modal + Live Firestore Chat
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [liveMessages, setLiveMessages] = useState<P2PChatMessage[]>([]);
  const [chatInput, setChatInput] = useState<string>('');
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState<number>(Date.now());
  const [actionBusy, setActionBusy] = useState<boolean>(false);
  const [vaultPassInput, setVaultPassInput] = useState<string>('');
  const [vaultUnlockBusy, setVaultUnlockBusy] = useState<boolean>(false);

  // Post Ad Modal
  const [postAdOpen, setPostAdOpen] = useState<boolean>(false);
  const [adSide, setAdSide] = useState<'buy' | 'sell'>('buy');
  const [adAsset, setAdAsset] = useState<P2PCryptoAsset>('USDT');
  const [adNetwork, setAdNetwork] = useState<P2PSettlementNetwork>(P2P_ASSET_NETWORKS.USDT[0].id);
  const [adPrice, setAdPrice] = useState<string>('1.00');
  const [adQty, setAdQty] = useState<string>('500');
  const [adMinFiat, setAdMinFiat] = useState<string>('1');
  const [adMaxFiat, setAdMaxFiat] = useState<string>('250');
  const [adPayments, setAdPayments] = useState<NigerianPaymentMethod[]>(['Opay', 'Kuda Bank']);
  const [adAcctNumber, setAdAcctNumber] = useState<string>('');
  const [adAcctHolder, setAdAcctHolder] = useState<string>('');
  const [adTerms, setAdTerms] = useState<string>(
    'Instant on-chain release once bank transfer clears. Zero third-party payments.'
  );
  const [publishingAdBusy, setPublishingAdBusy] = useState<boolean>(false);

  useEffect(() => {
    setAmountFilter('');
    setAdPrice(selectedFiat === 'NGN' ? '1645' : String(Number(usdToFiat(1, selectedFiat).toFixed(2))));
    setAdMinFiat(String(getMinFiatAmount(MIN_USDT_FIAT_NGN, selectedFiat)));
    setAdMaxFiat(
      String(selectedFiat === 'NGN' ? 250000 : Math.round(usdToFiat(150, selectedFiat)))
    );
  }, [selectedFiat]);

  const activeOrder = useMemo(
    () => orders.find((o) => o.id === activeOrderId) || null,
    [orders, activeOrderId]
  );

  // Live chat listener strictly bound to the currently open order room
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified || !activeOrder) {
      setLiveMessages([]);
      return;
    }
    return subscribeToP2POrderMessages(firebaseUser, activeOrder, setLiveMessages);
  }, [firebaseUser?.uid, firebaseUser?.emailVerified, activeOrder?.id]);

  // 1-second timer for active countdown
  useEffect(() => {
    if (!activeOrder || activeOrder.status !== 'awaiting_payment') return;
    const t = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [activeOrder]);

  const filteredOffers = useMemo(() => {
    const rawVal = parseFloat(amountFilter);
    const ngnVal = Number.isFinite(rawVal) && rawVal > 0 ? displayToNgn(rawVal) : NaN;
    return offers
      .filter((o) => o.side === side && o.asset === asset && o.status === 'active')
      .filter((o) => (!verifiedOnly ? true : o.verified))
      .filter((o) =>
        paymentFilter === 'All' ? true : o.paymentMethods.includes(paymentFilter)
      )
      .filter((o) =>
        Number.isFinite(ngnVal) && ngnVal > 0
          ? ngnVal >= o.minNGN && ngnVal <= o.maxNGN
          : true
      )
      .sort((a, b) => (side === 'buy' ? a.priceNGN - b.priceNGN : b.priceNGN - a.priceNGN));
  }, [offers, side, asset, verifiedOnly, paymentFilter, amountFilter, selectedFiat]);

  const defaultNetworkForAsset = P2P_ASSET_NETWORKS[asset][0]?.id || 'arbitrum';
  const liveBalanceLabel = readLiveBalanceForP2P(liveBalances, asset, defaultNetworkForAsset);

  const handleOpenOffer = (offer: P2POffer) => {
    setSelectedOffer(offer);
    const offerMinDisp = Number(ngnToDisplay(offer.minNGN).toFixed(selectedFiat === 'NGN' ? 0 : 2));
    const parsedFilter = parseFloat(amountFilter);
    const defaultAmt =
      Number.isFinite(parsedFilter) && parsedFilter >= offerMinDisp ? parsedFilter : offerMinDisp;
    setTradeFiatInput(String(defaultAmt));
    setSelectedPayment(offer.paymentMethods[0]);
    setTakerBankNumber('');
    setTakerBankHolder(profile.displayName || firebaseUser?.displayName || '');
  };

  const handlePlaceP2POrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOffer || placingOrderBusy) return;
    setPlacingOrderBusy(true);
    try {
      const enteredVal = parseFloat(tradeFiatInput) || 0;
      const fiatNgn = selectedFiat === 'NGN' ? enteredVal : displayToNgn(enteredVal);
      const res = await onCreateOrder(
        selectedOffer,
        fiatNgn,
        selectedPayment,
        selectedOffer.side === 'sell'
          ? { accountNumber: takerBankNumber, accountHolder: takerBankHolder }
          : undefined
      );
      onNotify(res.message, res.ok ? 'success' : 'error');
      if (res.ok) {
        setSelectedOffer(null);
        if (res.order) {
          setActiveOrderId(res.order.id);
        }
      }
    } finally {
      setPlacingOrderBusy(false);
    }
  };

  const handleCopy = (label: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedField(label);
    window.setTimeout(() => setCopiedField(null), 1600);
  };

  const handleSubmitAd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (publishingAdBusy) return;
    setPublishingAdBusy(true);
    try {
      const rawPrice = parseFloat(adPrice) || 0;
      const rawMin = parseFloat(adMinFiat) || 0;
      const rawMax = parseFloat(adMaxFiat) || 0;
      const priceNGN =
        selectedFiat === 'NGN' ? rawPrice : fiatToUsd(rawPrice, selectedFiat) * USDT_TO_NGN_RATE;
      const minNGN = selectedFiat === 'NGN' ? rawMin : displayToNgn(rawMin);
      const maxNGN = selectedFiat === 'NGN' ? rawMax : displayToNgn(rawMax);
      const res = await onPublishAd({
        side: adSide,
        asset: adAsset,
        network: adNetwork,
        priceNGN: priceNGN || USDT_TO_NGN_RATE,
        availableCrypto: parseFloat(adQty) || 100,
        minNGN: Math.max(1000, minNGN),
        maxNGN: Math.max(1000, minNGN, maxNGN),
        paymentMethods: adPayments,
        accountNumber: adAcctNumber,
        accountHolder: adAcctHolder,
        terms: adTerms,
      });
      onNotify(res.message, res.ok ? 'success' : 'error');
      if (res.ok) {
        setPostAdOpen(false);
        setSide(adSide);
        setAsset(adAsset);
      }
    } finally {
      setPublishingAdBusy(false);
    }
  };

  const toggleAdPayment = (method: NigerianPaymentMethod) => {
    setAdPayments((prev) =>
      prev.includes(method) ? prev.filter((m) => m !== method) : [...prev, method]
    );
  };

  const formatCountdown = (expiresAt: number) => {
    const remSec = Math.max(0, Math.floor((expiresAt - nowTick) / 1000));
    const mins = Math.floor(remSec / 60);
    const secs = remSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const activeOrderDecimals =
    activeOrder && (activeOrder.asset === 'USDT' || activeOrder.asset === 'USDC') ? 4 : 6;
  const amIBuyer = Boolean(activeOrder && firebaseUser && activeOrder.buyerUid === firebaseUser.uid);
  const amISeller = Boolean(
    activeOrder && firebaseUser && activeOrder.sellerUid === firebaseUser.uid
  );

  const adPreviewAddress = useMemo(() => {
    if (!web3Wallet?.accounts) return '';
    if (adNetwork === 'solana') return web3Wallet.accounts.solAddress;
    if (adNetwork === 'bitcoin') return web3Wallet.accounts.btcNativeSegwit;
    return web3Wallet.accounts.evmAddress;
  }, [web3Wallet, adNetwork]);

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-8 py-6 flex flex-col gap-6">
      {/* P2P Header Banner */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[var(--border-subtle)]">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-[var(--text-primary)] tracking-tight">
            Live P2P Marketplace ({selectedFiat})
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1 max-w-2xl">
            Peer-to-peer multi-user marketplace with real-time chat and direct mainnet wallet-to-wallet settlement.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center bg-[var(--bg-surface)] p-1 rounded-md border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setSectionTab('market')}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
                sectionTab === 'market'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Live Offers ({offers.length})
            </button>
            <button
              type="button"
              onClick={() => setSectionTab('my_orders')}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
                sectionTab === 'my_orders'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              My Orders ({orders.length})
            </button>
          </div>
          <button
            type="button"
            onClick={() => setPostAdOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Post Ad</span>
          </button>
        </div>
      </div>

      {/* Wallet Gate Banner */}
      {!web3Wallet && (
        <div className="bg-[var(--bg-surface)] border border-[var(--warning)]/45 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Wallet className="w-5 h-5 text-[var(--accent)] shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-bold text-[var(--text-primary)]">
                Connect or Create a Self-Custody Wallet to Trade P2P
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Live P2P transfers crypto directly between buyer and seller mainnet addresses. Connect your wallet to publish ads or open orders.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenWalletModal}
            className="shrink-0 px-4 py-2 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md cursor-pointer"
          >
            Connect / Create Wallet
          </button>
        </div>
      )}

      {sectionTab === 'market' ? (
        <>
          {/* Filter Controls Bar */}
          <div className="flex flex-col gap-4 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg p-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center bg-[var(--bg-elevated)] p-1 rounded-md border border-[var(--border-subtle)]">
                  <button
                    type="button"
                    onClick={() => setSide('buy')}
                    className={`px-5 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer ${
                      side === 'buy'
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Buy
                  </button>
                  <button
                    type="button"
                    onClick={() => setSide('sell')}
                    className={`px-5 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer ${
                      side === 'sell'
                        ? 'bg-[var(--sell)] text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Sell
                  </button>
                </div>

                <div className="flex items-center gap-1" role="tablist" aria-label="P2P asset">
                  {P2P_ASSETS.map((a) => (
                    <button
                      key={a}
                      type="button"
                      role="tab"
                      aria-selected={asset === a}
                      onClick={() => setAsset(a)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
                        asset === a
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/40'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                      }`}
                    >
                      <CoinIcon symbol={a} size={16} />
                      <span>{a}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="text-xs text-[var(--text-secondary)] font-mono tabular-nums">
                {liveBalanceLabel !== null ? (
                  <>
                    On-Chain {asset} ({P2P_NETWORK_LABELS[defaultNetworkForAsset]}):{' '}
                    <span className="text-[var(--text-primary)] font-semibold">
                      {liveBalanceLabel} {asset}
                    </span>
                  </>
                ) : (
                  <span>Mainnet Wallet-to-Wallet Settlement</span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-[var(--border-subtle)]">
              <div className="flex items-center bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus-within:border-[var(--accent)] rounded px-3 h-10 w-full sm:w-64">
                <span className="text-xs font-mono text-[var(--accent)] font-bold mr-2">
                  {fiatMeta.symbol}
                </span>
                <input
                  type="number"
                  step="any"
                  min={minDisplayAmount}
                  value={amountFilter}
                  onChange={(e) => setAmountFilter(e.target.value)}
                  placeholder={`Enter ${selectedFiat} amount`}
                  className="w-full bg-transparent text-xs font-mono tabular-nums text-[var(--text-primary)] focus:outline-none"
                />
                {amountFilter && (
                  <button
                    type="button"
                    onClick={() => setAmountFilter('')}
                    aria-label="Clear amount"
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)] ml-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <select
                aria-label="Payment method filter"
                value={paymentFilter}
                onChange={(e) =>
                  setPaymentFilter(e.target.value as NigerianPaymentMethod | 'All')
                }
                className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)] cursor-pointer"
              >
                <option value="All" className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                  All Payment Rails
                </option>
                {NIGERIAN_PAYMENT_METHODS.map((m) => (
                  <option
                    key={m}
                    value={m}
                    className="bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  >
                    {m}
                  </option>
                ))}
              </select>

              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] ml-auto cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={verifiedOnly}
                  onChange={(e) => setVerifiedOnly(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>KYC-Verified Traders Only</span>
              </label>
            </div>
          </div>

          {/* Live Orderbook Table */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg overflow-hidden">
            {filteredOffers.length === 0 ? (
              <div className="py-16 px-6 text-center flex flex-col items-center gap-3">
                <p className="text-sm text-[var(--text-primary)] font-medium">
                  No live {side === 'buy' ? 'sell' : 'buy'} offers for {asset} right now.
                </p>
                <p className="text-xs text-[var(--text-secondary)] max-w-md">
                  All P2P ads here come from real signed-in users. Publish your own live offer to trade directly with another user.
                </p>
                <div className="flex items-center gap-2.5 mt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAdSide(side);
                      setAdAsset(asset);
                      setAdNetwork(P2P_ASSET_NETWORKS[asset][0].id);
                      setPostAdOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Post Live {asset} Ad</span>
                  </button>
                  {(amountFilter || paymentFilter !== 'All' || verifiedOnly) && (
                    <button
                      type="button"
                      onClick={() => {
                        setAmountFilter('');
                        setPaymentFilter('All');
                        setVerifiedOnly(false);
                      }}
                      className="px-4 py-2 text-xs font-semibold bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md cursor-pointer"
                    >
                      Reset Filters
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="text-[11px] text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                    <tr>
                      <th className="py-3 px-4 font-medium">Advertiser</th>
                      <th className="py-3 px-4 font-medium">Price ({selectedFiat})</th>
                      <th className="py-3 px-4 font-medium">Available / Limits</th>
                      <th className="py-3 px-4 font-medium">Network &amp; Payment Rails</th>
                      <th className="py-3 px-4 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {filteredOffers.map((offer) => {
                      const isMine = Boolean(firebaseUser && offer.ownerUid === firebaseUser.uid);
                      return (
                        <tr
                          key={offer.id}
                          className="hover:bg-[var(--bg-hover)] transition-colors"
                        >
                          <td className="py-4 px-4 align-top">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-[var(--text-primary)]">
                                {offer.merchantName}
                              </span>
                              {offer.verified && (
                                <ShieldCheck
                                  className="w-3.5 h-3.5 text-[var(--accent)] shrink-0"
                                  aria-label="KYC verified advertiser"
                                />
                              )}
                              {isMine && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)]">
                                  Your Ad
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-[var(--text-secondary)] mt-1 font-mono tabular-nums">
                              {offer.ordersCount} orders · {offer.completionRate}% · ~
                              {offer.avgReleaseMins}m
                            </div>
                          </td>

                          <td className="py-4 px-4 align-top">
                            <div className="text-base font-bold font-mono tabular-nums text-[var(--text-primary)]">
                              {formatDisplayFiat(
                                offer.priceNGN,
                                offer.asset === 'USDT' || offer.asset === 'USDC'
                                  ? 2
                                  : selectedFiat === 'NGN'
                                  ? 0
                                  : 2
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                              per 1 {offer.asset}
                            </div>
                          </td>

                          <td className="py-4 px-4 align-top font-mono tabular-nums text-xs">
                            <div className="text-[var(--text-primary)]">
                              <span className="text-[var(--text-muted)] font-sans mr-1.5">
                                Avail
                              </span>
                              {offer.availableCrypto.toLocaleString(undefined, {
                                maximumFractionDigits:
                                  offer.asset === 'USDT' || offer.asset === 'USDC' ? 2 : 4,
                              })}{' '}
                              {offer.asset}
                            </div>
                            <div className="text-[var(--text-secondary)] mt-1">
                              <span className="text-[var(--text-muted)] font-sans mr-1.5">
                                Limit
                              </span>
                              {formatDisplayFiat(offer.minNGN)} – {formatDisplayFiat(offer.maxNGN)}
                            </div>
                          </td>

                          <td className="py-4 px-4 align-top">
                            <div className="text-[11px] font-semibold text-[var(--accent)]">
                              {P2P_NETWORK_LABELS[offer.network]}
                            </div>
                            <div className="text-xs text-[var(--text-primary)] leading-relaxed mt-0.5">
                              {offer.paymentMethods.join(' · ')}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)] mt-1 line-clamp-1 max-w-xs">
                              {offer.terms}
                            </div>
                          </td>

                          <td className="py-4 px-4 align-middle text-right">
                            {isMine ? (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await onCloseOffer(offer.id);
                                  onNotify(res.message, res.ok ? 'success' : 'error');
                                }}
                                className="px-3.5 py-2 text-xs font-semibold rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--sell)] border border-[var(--border-strong)] transition-colors cursor-pointer"
                              >
                                Close Ad
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleOpenOffer(offer)}
                                className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                                  side === 'buy'
                                    ? 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)]'
                                    : 'bg-[var(--sell)] hover:bg-[var(--sell-hover)] text-white'
                                }`}
                              >
                                {side === 'buy' ? `Buy ${offer.asset}` : `Sell ${offer.asset}`}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : (
        /* My Live P2P Orders Tab */
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg overflow-hidden">
          {orders.length === 0 ? (
            <div className="py-16 px-6 text-center flex flex-col items-center gap-3">
              <p className="text-sm text-[var(--text-primary)] font-medium">
                No live P2P orders yet.
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Orders you create or receive from other traders appear here in real time.
              </p>
              <button
                type="button"
                onClick={() => setSectionTab('market')}
                className="px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] rounded-md cursor-pointer"
              >
                Browse Live Offers
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Order ID / Time</th>
                    <th className="py-3 px-4 font-medium">Role &amp; Counterparty</th>
                    <th className="py-3 px-4 font-medium text-right">Amount ({selectedFiat})</th>
                    <th className="py-3 px-4 font-medium text-right">Crypto / Chain</th>
                    <th className="py-3 px-4 font-medium">Payment Rail</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Trade Room</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
                  {orders.map((ord) => {
                    const isBuyer = Boolean(firebaseUser && ord.buyerUid === firebaseUser.uid);
                    const counterparty = isBuyer ? ord.sellerName : ord.buyerName;
                    return (
                      <tr key={ord.id} className="hover:bg-[var(--bg-hover)]">
                        <td className="py-3.5 px-4">
                          <div className="text-[var(--text-primary)] font-semibold">{ord.id}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {new Date(ord.createdAt).toLocaleString()}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-sans">
                          <span
                            className={
                              isBuyer
                                ? 'text-[var(--accent)] font-semibold'
                                : 'text-[var(--sell)] font-semibold'
                            }
                          >
                            {isBuyer ? 'Buying' : 'Selling'} {ord.asset}
                          </span>
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            with {counterparty}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right text-[var(--text-primary)] font-semibold">
                          {formatDisplayFiat(ord.fiatNGN)}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="text-[var(--text-primary)]">
                            {ord.cryptoAmount.toFixed(
                              ord.asset === 'USDT' || ord.asset === 'USDC' ? 4 : 6
                            )}{' '}
                            {ord.asset}
                          </div>
                          <div className="text-[10px] font-sans text-[var(--text-muted)]">
                            {P2P_NETWORK_LABELS[ord.network]}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-sans text-[var(--text-secondary)]">
                          {ord.paymentMethod}
                        </td>
                        <td className="py-3.5 px-4 font-sans">
                          <span
                            className={
                              ord.status === 'completed'
                                ? 'text-[var(--accent)] font-medium'
                                : ord.status === 'cancelled'
                                ? 'text-[var(--text-muted)]'
                                : 'text-[var(--warning)] font-medium'
                            }
                          >
                            {ord.status === 'awaiting_payment'
                              ? 'Awaiting Fiat'
                              : ord.status === 'paid_verifying'
                              ? 'Fiat Marked Paid'
                              : ord.status === 'completed'
                              ? 'Settled On-Chain'
                              : 'Cancelled'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right font-sans">
                          <button
                            type="button"
                            onClick={() => setActiveOrderId(ord.id)}
                            className="px-3 py-1.5 text-xs font-medium bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded cursor-pointer"
                          >
                            Open Room
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Step 1 Modal: Open Live P2P Order */}
      {selectedOffer && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <form
            onSubmit={handlePlaceP2POrder}
            className="w-full max-w-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  {selectedOffer.side === 'buy' ? 'Buy' : 'Sell'} {selectedOffer.asset} on{' '}
                  {P2P_NETWORK_LABELS[selectedOffer.network]}
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Counterparty: {selectedOffer.merchantName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOffer(null)}
                aria-label="Close modal"
                className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 flex flex-col gap-4 max-h-[82vh] overflow-y-auto">
              <div className="flex items-center justify-between text-xs pb-3 border-b border-[var(--border-subtle)]">
                <span className="text-[var(--text-secondary)]">Agreed Rate</span>
                <span className="font-mono tabular-nums font-bold text-[var(--accent)] text-sm">
                  {formatDisplayFiat(
                    selectedOffer.priceNGN,
                    selectedOffer.asset === 'USDT' || selectedOffer.asset === 'USDC'
                      ? 2
                      : selectedFiat === 'NGN'
                      ? 0
                      : 2
                  )}{' '}
                  / {selectedOffer.asset}
                </span>
              </div>

              <label className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">
                    {selectedOffer.side === 'buy'
                      ? `I want to pay (${selectedFiat})`
                      : `I want to receive (${selectedFiat})`}
                  </span>
                  <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                    Limit: {formatDisplayFiat(selectedOffer.minNGN)} –{' '}
                    {formatDisplayFiat(selectedOffer.maxNGN)}
                  </span>
                </div>
                <div className="flex items-center bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus-within:border-[var(--accent)] rounded px-3 h-11">
                  <span className="text-sm font-mono text-[var(--accent)] font-bold mr-2">
                    {fiatMeta.symbol}
                  </span>
                  <input
                    type="number"
                    step="any"
                    value={tradeFiatInput}
                    onChange={(e) => setTradeFiatInput(e.target.value)}
                    className="w-full bg-transparent text-sm font-mono tabular-nums text-[var(--text-primary)] focus:outline-none"
                  />
                  <span className="text-xs text-[var(--text-muted)] ml-2">{selectedFiat}</span>
                </div>
              </label>

              <div className="flex items-center justify-between bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded px-3.5 py-3 text-xs">
                <span className="text-[var(--text-secondary)]">
                  {selectedOffer.side === 'buy'
                    ? 'On-chain crypto you receive'
                    : 'On-chain crypto you will send'}
                </span>
                <span className="font-mono tabular-nums text-sm font-bold text-[var(--text-primary)]">
                  {(
                    Math.max(
                      0,
                      selectedFiat === 'NGN'
                        ? parseFloat(tradeFiatInput) || 0
                        : displayToNgn(parseFloat(tradeFiatInput) || 0)
                    ) / selectedOffer.priceNGN
                  ).toFixed(
                    selectedOffer.asset === 'USDT' || selectedOffer.asset === 'USDC' ? 4 : 6
                  )}{' '}
                  {selectedOffer.asset}
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs text-[var(--text-secondary)]">Fiat Payment Rail</span>
                <div className="flex flex-wrap gap-2">
                  {selectedOffer.paymentMethods.map((pm) => (
                    <button
                      key={pm}
                      type="button"
                      onClick={() => setSelectedPayment(pm)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded border transition-colors cursor-pointer ${
                        selectedPayment === pm
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                          : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {pm}
                    </button>
                  ))}
                </div>
              </div>

              {selectedOffer.side === 'sell' && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-[var(--text-secondary)]">Your Payout Account No.</span>
                    <input
                      type="text"
                      value={takerBankNumber}
                      onChange={(e) => setTakerBankNumber(e.target.value)}
                      placeholder="10-digit account"
                      required
                      className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 font-mono text-[var(--text-primary)]"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-[var(--text-secondary)]">Your Account Name</span>
                    <input
                      type="text"
                      value={takerBankHolder}
                      onChange={(e) => setTakerBankHolder(e.target.value)}
                      placeholder="Account holder name"
                      required
                      className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 text-[var(--text-primary)]"
                    />
                  </label>
                </div>
              )}

              <div className="text-xs text-[var(--text-secondary)] bg-[var(--bg-elevated)] p-3 rounded border border-[var(--border-subtle)]">
                <span className="text-[var(--text-primary)] font-semibold">Advertiser Terms: </span>
                {selectedOffer.terms}
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedOffer(null)}
                  className="px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={placingOrderBusy}
                  className={`px-5 py-2.5 text-xs font-semibold rounded-md transition-colors cursor-pointer disabled:opacity-50 ${
                    selectedOffer.side === 'buy'
                      ? 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)]'
                      : 'bg-[var(--sell)] hover:bg-[var(--sell-hover)] text-white'
                  }`}
                >
                  {placingOrderBusy ? 'Opening Order...' : 'Open Live Trade Order'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Step 2 & 3 Modal: Live Two-User Order Room + Real On-Chain Settlement */}
      {activeOrder && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-4xl bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg shadow-xl overflow-hidden grid grid-cols-1 md:grid-cols-12 max-h-[90vh]">
            {/* Left: Settlement Instructions & Direct On-Chain Execution */}
            <div className="md:col-span-7 p-5 flex flex-col gap-4 overflow-y-auto border-b md:border-b-0 md:border-r border-[var(--border-subtle)]">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-mono text-[var(--text-secondary)]">
                    {activeOrder.id} · {amIBuyer ? 'You are Buying Crypto' : 'You are Selling Crypto'}
                  </div>
                  <h2 className="text-lg font-bold text-[var(--text-primary)] mt-0.5">
                    {activeOrder.status === 'completed'
                      ? 'Settled On-Chain'
                      : activeOrder.status === 'cancelled'
                      ? 'Order Cancelled'
                      : activeOrder.status === 'paid_verifying'
                      ? amISeller
                        ? `Verify Fiat Receipt & Send ${activeOrder.asset} On-Chain`
                        : 'Fiat Marked Paid — Awaiting On-Chain Transfer'
                      : amIBuyer
                      ? `Transfer ${formatDisplayFiat(activeOrder.fiatNGN)} to ${activeOrder.sellerName}`
                      : `Await ${formatDisplayFiat(activeOrder.fiatNGN)} from ${activeOrder.buyerName}`}
                  </h2>
                </div>
                {activeOrder.status === 'awaiting_payment' && (
                  <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-[var(--warning)] bg-[var(--bg-elevated)] px-2.5 py-1.5 rounded border border-[var(--border-strong)] shrink-0">
                    <Clock className="w-3.5 h-3.5" />
                    <span>{formatCountdown(activeOrder.expiresAt)}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-3 py-3 border-y border-[var(--border-subtle)] font-mono tabular-nums">
                <div>
                  <div className="text-[11px] font-sans text-[var(--text-muted)]">
                    Total ({selectedFiat})
                  </div>
                  <div className="text-sm font-bold text-[var(--text-primary)] mt-0.5">
                    {formatDisplayFiat(activeOrder.fiatNGN)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-[var(--text-muted)]">Crypto Amount</div>
                  <div className="text-sm font-bold text-[var(--accent)] mt-0.5">
                    {activeOrder.cryptoAmount.toFixed(activeOrderDecimals)} {activeOrder.asset}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-[var(--text-muted)]">Chain</div>
                  <div className="text-xs font-sans font-semibold text-[var(--text-primary)] mt-1">
                    {P2P_NETWORK_LABELS[activeOrder.network]}
                  </div>
                </div>
              </div>

              {/* Fiat Bank Details */}
              <div className="flex flex-col gap-2 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-4">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Fiat Settlement Bank Account (Receives {formatDisplayFiat(activeOrder.fiatNGN)})
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Bank / Fintech</span>
                  <span className="text-[var(--text-primary)] font-medium">
                    {activeOrder.paymentMethod} ({activeOrder.bankAccount.bankName})
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Account Number</span>
                  <button
                    type="button"
                    onClick={() => handleCopy('acct', activeOrder.bankAccount.accountNumber)}
                    className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[var(--accent)] hover:text-[var(--accent-hover)] font-semibold cursor-pointer"
                  >
                    <span>{activeOrder.bankAccount.accountNumber}</span>
                    {copiedField === 'acct' ? (
                      <Check className="w-3.5 h-3.5 text-[var(--accent)]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Account Holder</span>
                  <span className="text-[var(--text-primary)] font-medium">
                    {activeOrder.bankAccount.accountHolder}
                  </span>
                </div>
              </div>

              {/* On-Chain Recipient Address */}
              <div className="flex flex-col gap-1.5 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">
                    Buyer Receiving Wallet ({P2P_NETWORK_LABELS[activeOrder.network]})
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy('wallet', activeOrder.buyerWalletAddress)}
                    className="inline-flex items-center gap-1 text-[var(--accent)] font-mono text-[11px] cursor-pointer"
                  >
                    {copiedField === 'wallet' ? 'Copied' : 'Copy Address'}
                  </button>
                </div>
                <div className="text-[11px] font-mono break-all text-[var(--text-secondary)]">
                  {activeOrder.buyerWalletAddress}
                </div>
              </div>

              {/* Seller Inline Vault Unlock Prompt */}
              {amISeller &&
                (activeOrder.status === 'awaiting_payment' ||
                  activeOrder.status === 'paid_verifying') &&
                !web3Wallet?.privateKeys &&
                vaultExists && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setVaultUnlockBusy(true);
                      try {
                        const res = await onUnlockVault(vaultPassInput);
                        onNotify(res.message, res.ok ? 'success' : 'error');
                        if (res.ok) setVaultPassInput('');
                      } finally {
                        setVaultUnlockBusy(false);
                      }
                    }}
                    className="bg-[var(--bg-elevated)] border border-[var(--warning)]/50 rounded-md p-3 flex flex-col gap-2"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--warning)]">
                      <Lock className="w-3.5 h-3.5" />
                      <span>Unlock Encrypted Vault to Sign Mainnet Transfer</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="password"
                        value={vaultPassInput}
                        onChange={(e) => setVaultPassInput(e.target.value)}
                        placeholder="Enter vault passphrase"
                        minLength={8}
                        required
                        className="flex-1 px-3 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded text-[var(--text-primary)]"
                      />
                      <button
                        type="submit"
                        disabled={vaultUnlockBusy}
                        className="px-3 py-1.5 text-xs font-bold bg-[var(--accent)] text-[var(--accent-fg)] rounded cursor-pointer disabled:opacity-50"
                      >
                        {vaultUnlockBusy ? 'Unlocking...' : 'Unlock'}
                      </button>
                    </div>
                  </form>
                )}

              {/* Action Controls */}
              <div className="flex flex-wrap items-center gap-3 mt-auto pt-2">
                {amIBuyer && activeOrder.status === 'awaiting_payment' && (
                  <>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={async () => {
                        setActionBusy(true);
                        try {
                          const res = await onMarkPaid(activeOrder);
                          onNotify(res.message, res.ok ? 'success' : 'error');
                        } finally {
                          setActionBusy(false);
                        }
                      }}
                      className="flex-1 py-2.5 px-4 text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-fg)] rounded-md transition-colors cursor-pointer"
                    >
                      {actionBusy ? 'Updating...' : 'I Have Paid Fiat — Notify Seller'}
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={async () => {
                        setActionBusy(true);
                        try {
                          const res = await onCancelOrder(activeOrder);
                          onNotify(res.message, res.ok ? 'success' : 'error');
                        } finally {
                          setActionBusy(false);
                        }
                      }}
                      className="py-2.5 px-4 text-xs font-medium bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md cursor-pointer"
                    >
                      Cancel
                    </button>
                  </>
                )}

                {amIBuyer && activeOrder.status === 'paid_verifying' && (
                  <div className="w-full py-2.5 px-4 text-xs font-medium text-center text-[var(--warning)] bg-[var(--bg-elevated)] rounded-md border border-[var(--border-strong)]">
                    Fiat marked as sent — awaiting {activeOrder.sellerName} to verify receipt and broadcast {activeOrder.asset} on {P2P_NETWORK_LABELS[activeOrder.network]}.
                  </div>
                )}

                {amISeller &&
                  (activeOrder.status === 'awaiting_payment' ||
                    activeOrder.status === 'paid_verifying') && (
                    <>
                      <button
                        type="button"
                        disabled={actionBusy || !web3Wallet?.privateKeys}
                        onClick={async () => {
                          setActionBusy(true);
                          try {
                            const res = await onSettleOnChain(activeOrder);
                            onNotify(res.message, res.ok ? 'success' : 'error');
                          } finally {
                            setActionBusy(false);
                          }
                        }}
                        className="flex-1 py-2.5 px-4 text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-fg)] rounded-md transition-colors cursor-pointer"
                      >
                        {actionBusy
                          ? 'Signing & Broadcasting Mainnet Tx...'
                          : `Confirm Fiat & Send ${activeOrder.cryptoAmount.toFixed(activeOrderDecimals)} ${activeOrder.asset} On-Chain`}
                      </button>
                      {activeOrder.status === 'awaiting_payment' && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={async () => {
                            setActionBusy(true);
                            try {
                              const res = await onCancelOrder(activeOrder);
                              onNotify(res.message, res.ok ? 'success' : 'error');
                            } finally {
                              setActionBusy(false);
                            }
                          }}
                          className="py-2.5 px-4 text-xs font-medium bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                    </>
                  )}

                {activeOrder.status === 'completed' && (
                  <div className="w-full flex flex-wrap items-center justify-between gap-3 bg-[var(--accent-soft)] border border-[var(--accent)]/40 rounded-md p-3">
                    <div className="text-xs">
                      <div className="text-[var(--accent)] font-semibold">
                        {activeOrder.cryptoAmount.toFixed(activeOrderDecimals)} {activeOrder.asset}{' '}
                        settled on {P2P_NETWORK_LABELS[activeOrder.network]}
                      </div>
                      {activeOrder.explorerUrl && (
                        <a
                          href={activeOrder.explorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 mt-1 text-[var(--text-primary)] font-mono text-[11px] hover:underline"
                        >
                          <span>View Block Explorer ({activeOrder.txHash?.slice(0, 10)}...)</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveOrderId(null);
                        onGoToWallet();
                      }}
                      className="px-3.5 py-1.5 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] rounded cursor-pointer whitespace-nowrap"
                    >
                      Open Wallet →
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Right: Live Real-Time Counterparty Chat */}
            <div className="md:col-span-5 flex flex-col bg-[var(--bg-canvas)] h-[420px] md:h-auto">
              <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                  <MessageSquare className="w-4 h-4 text-[var(--accent)]" />
                  <span>{amIBuyer ? activeOrder.sellerName : activeOrder.buyerName}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveOrderId(null)}
                  aria-label="Close P2P room"
                  className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 p-4 overflow-y-auto flex flex-col gap-3">
                {liveMessages.length === 0 ? (
                  <div className="text-xs text-[var(--text-muted)] text-center my-auto">
                    Real-time encrypted counterparty chat ready.
                  </div>
                ) : (
                  liveMessages.map((m) => {
                    const isMine = Boolean(firebaseUser && m.senderUid === firebaseUser.uid && m.sender !== 'system');
                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col max-w-[88%] ${
                          m.sender === 'system'
                            ? 'self-center items-center max-w-full'
                            : isMine
                            ? 'self-end items-end'
                            : 'self-start items-start'
                        }`}
                      >
                        <div
                          className={`px-3 py-2 rounded-md text-xs leading-relaxed ${
                            m.sender === 'system'
                              ? 'bg-[var(--bg-surface)] text-[var(--text-secondary)] text-center border border-[var(--border-subtle)]'
                              : isMine
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-medium'
                              : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                          }`}
                        >
                          <div>{m.text}</div>
                          {m.explorerUrl && (
                            <a
                              href={m.explorerUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 mt-1 text-[11px] font-semibold text-[var(--accent)] hover:underline"
                            >
                              <span>Verify on Explorer</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                        <span className="text-[10px] text-[var(--text-muted)] mt-1 font-mono">
                          {m.senderName} ·{' '}
                          {new Date(m.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const text = chatInput.trim();
                  if (!text) return;
                  setChatInput('');
                  const res = await onSendMessage(activeOrder, text);
                  if (!res.ok) onNotify(res.message, 'error');
                }}
                className="p-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center gap-2"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  maxLength={500}
                  placeholder="Message counterparty..."
                  className="flex-1 bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded px-3 h-9 text-xs text-[var(--text-primary)] focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Send message"
                  className="h-9 px-3 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Post Live P2P Ad Modal */}
      {postAdOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSubmitAd}
            className="w-full max-w-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                Publish Live P2P Ad ({selectedFiat})
              </h2>
              <button
                type="button"
                onClick={() => setPostAdOpen(false)}
                aria-label="Close modal"
                className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 flex flex-col gap-3.5 max-h-[82vh] overflow-y-auto">
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs">
                  <span className="text-[var(--text-secondary)]">Listing Direction</span>
                  <select
                    value={adSide}
                    onChange={(e) => setAdSide(e.target.value as 'buy' | 'sell')}
                    className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 text-[var(--text-primary)]"
                  >
                    <option value="buy" className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                      Users Buy From Me (I Sell Crypto)
                    </option>
                    <option value="sell" className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                      Users Sell To Me (I Buy Crypto)
                    </option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="text-[var(--text-secondary)]">Crypto Asset</span>
                  <select
                    value={adAsset}
                    onChange={(e) => {
                      const nextAsset = e.target.value as P2PCryptoAsset;
                      setAdAsset(nextAsset);
                      setAdNetwork(P2P_ASSET_NETWORKS[nextAsset][0].id);
                    }}
                    className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 text-[var(--text-primary)]"
                  >
                    {P2P_ASSETS.map((a) => (
                      <option
                        key={a}
                        value={a}
                        className="bg-[var(--bg-surface)] text-[var(--text-primary)]"
                      >
                        {a}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="flex flex-col gap-1 text-xs">
                <span className="text-[var(--text-secondary)]">On-Chain Settlement Network</span>
                <select
                  value={adNetwork}
                  onChange={(e) => setAdNetwork(e.target.value as P2PSettlementNetwork)}
                  className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 text-[var(--text-primary)]"
                >
                  {P2P_ASSET_NETWORKS[adAsset].map((n) => (
                    <option
                      key={n.id}
                      value={n.id}
                      className="bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    >
                      {n.label}
                    </option>
                  ))}
                </select>
              </label>

              {adPreviewAddress && (
                <div className="text-[11px] font-mono text-[var(--text-secondary)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded px-3 py-2 break-all">
                  Your Wallet ({P2P_NETWORK_LABELS[adNetwork]}):{' '}
                  <span className="text-[var(--text-primary)]">{adPreviewAddress}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs">
                  <span className="text-[var(--text-secondary)]">Fixed Price ({selectedFiat})</span>
                  <input
                    type="number"
                    step="any"
                    value={adPrice}
                    onChange={(e) => setAdPrice(e.target.value)}
                    className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 font-mono text-[var(--text-primary)]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="text-[var(--text-secondary)]">Available ({adAsset})</span>
                  <input
                    type="number"
                    step="any"
                    value={adQty}
                    onChange={(e) => setAdQty(e.target.value)}
                    className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 font-mono text-[var(--text-primary)]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs">
                  <span className="text-[var(--text-secondary)]">
                    Min Limit ({selectedFiat}, ≥ {minDisplayAmount})
                  </span>
                  <input
                    type="number"
                    step="any"
                    min={minDisplayAmount}
                    value={adMinFiat}
                    onChange={(e) => setAdMinFiat(e.target.value)}
                    className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 font-mono text-[var(--text-primary)]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="text-[var(--text-secondary)]">Max Limit ({selectedFiat})</span>
                  <input
                    type="number"
                    step="any"
                    min={minDisplayAmount}
                    value={adMaxFiat}
                    onChange={(e) => setAdMaxFiat(e.target.value)}
                    className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 font-mono text-[var(--text-primary)]"
                  />
                </label>
              </div>

              <div className="flex flex-col gap-1.5 text-xs">
                <span className="text-[var(--text-secondary)]">Accepted Payment Rails</span>
                <div className="flex flex-wrap gap-1.5">
                  {NIGERIAN_PAYMENT_METHODS.map((pm) => {
                    const selected = adPayments.includes(pm);
                    return (
                      <button
                        key={pm}
                        type="button"
                        onClick={() => toggleAdPayment(pm)}
                        className={`px-2.5 py-1 rounded border text-xs cursor-pointer ${
                          selected
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                            : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {pm}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs">
                  <span className="text-[var(--text-secondary)]">Settlement Account Number</span>
                  <input
                    type="text"
                    value={adAcctNumber}
                    onChange={(e) => setAdAcctNumber(e.target.value)}
                    placeholder="10-digit account"
                    required
                    className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 font-mono text-[var(--text-primary)]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="text-[var(--text-secondary)]">Account Holder Name</span>
                  <input
                    type="text"
                    value={adAcctHolder}
                    onChange={(e) => setAdAcctHolder(e.target.value)}
                    placeholder="Full account name"
                    required
                    className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 text-[var(--text-primary)]"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1 text-xs">
                <span className="text-[var(--text-secondary)]">Trade Terms</span>
                <textarea
                  rows={2}
                  value={adTerms}
                  onChange={(e) => setAdTerms(e.target.value)}
                  maxLength={400}
                  className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded p-2.5 text-[var(--text-primary)] resize-none"
                />
              </label>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setPostAdOpen(false)}
                  className="px-4 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={publishingAdBusy}
                  className="px-5 py-2.5 text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-fg)] rounded-md cursor-pointer"
                >
                  {publishingAdBusy ? 'Publishing...' : 'Publish Live Ad'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
