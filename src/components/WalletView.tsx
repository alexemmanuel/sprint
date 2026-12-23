import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Shield,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  ASSET_NETWORKS,
  USDT_TO_NGN_RATE,
  calculateCryptoPlatformFeeNgn,
  formatFiat,
  formatUSD,
  usdToFiat,
} from '../data/markets';
import {
  ConnectedWeb3Wallet,
  CryptoSymbol,
  FiatCurrencyCode,
  MarketPair,
  P2PSettlementNetwork,
  SecuritySettings,
  WalletBalance,
  WalletTransaction,
} from '../types/exchange';
import { CoinIcon } from './CoinIcon';
import { ActionResult } from '../hooks/useExchangeState';
import {
  BroadcastResult,
  LiveOnChainBalances,
  LiveSendAsset,
  LiveSendNetworkId,
  fetchCommissionQuote,
} from '../utils/onChain';
import { LiveChainPanel } from './LiveChainPanel';

interface WalletViewProps {
  selectedFiat: FiatCurrencyCode;
  balances: WalletBalance[];
  markets: MarketPair[];
  transactions: WalletTransaction[];
  web3Wallet: ConnectedWeb3Wallet | null;
  security: SecuritySettings;
  onOpenWalletConnect: () => void;
  onVerifySignature: () => Promise<ActionResult>;
  onTransferInternal: (
    asset: CryptoSymbol,
    from: 'funding' | 'trading',
    to: 'funding' | 'trading',
    amount: number
  ) => ActionResult;
  onSubmitWithdraw: (
    asset: CryptoSymbol,
    networkOptionId: string,
    address: string,
    amountStr: string,
    twoFactorCode: string
  ) => Promise<BroadcastResult>;
  onUpdateSecurity: (patch: Partial<SecuritySettings>) => void;
  onAddWhitelistedAddress: (label: string, network: string, address: string) => void;
  onNotify: (msg: string, tone: 'success' | 'error') => void;
  onGoToP2P: () => void;
  vaultExists: boolean;
  liveBalances: LiveOnChainBalances | null;
  liveBalancesLoading: boolean;
  onRefreshBalances: () => Promise<void>;
  onEncryptVault: (passphrase: string) => Promise<ActionResult>;
  onUnlockVault: (passphrase: string) => Promise<ActionResult>;
  onBroadcastTransfer: (input: {
    networkId: LiveSendNetworkId;
    asset: LiveSendAsset;
    toAddress: string;
    amount: string;
  }) => Promise<BroadcastResult>;
}

function readLiveChainBalance(
  liveBalances: LiveOnChainBalances | null,
  asset: CryptoSymbol,
  chainId: LiveSendNetworkId
): string | null {
  if (!liveBalances) return null;
  if (chainId === 'bitcoin') return liveBalances.bitcoin?.balance ?? null;
  if (chainId === 'solana') return liveBalances.solana?.balance ?? null;
  if (chainId === 'tron') {
    if (!liveBalances.tron || liveBalances.tron.error) return null;
    return asset === 'USDT' ? liveBalances.tron.usdtBalance : liveBalances.tron.balance;
  }
  if (chainId === 'sui') return liveBalances.sui?.error ? null : liveBalances.sui?.balance ?? null;
  if (chainId === 'xrp') return liveBalances.xrp?.error ? null : liveBalances.xrp?.balance ?? null;
  const evmRow = liveBalances.evm[chainId];
  if (!evmRow || evmRow.error) return null;
  if (asset === 'USDT') return evmRow.usdtBalance;
  if (asset === 'USDC') return evmRow.usdcBalance;
  return evmRow.nativeBalance;
}

/** Deterministic SVG QR matrix generated from an address string */
const AddressQR: React.FC<{ value: string }> = ({ value }) => {
  const size = 21;
  const cells = useMemo(() => {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) {
      hash ^= value.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const grid: boolean[][] = [];
    for (let r = 0; r < size; r++) {
      const row: boolean[] = [];
      for (let c = 0; c < size; c++) {
        // Finder patterns in 3 corners
        const inTopLeft = r < 7 && c < 7;
        const inTopRight = r < 7 && c >= size - 7;
        const inBottomLeft = r >= size - 7 && c < 7;
        if (inTopLeft || inTopRight || inBottomLeft) {
          const lr = inBottomLeft ? r - (size - 7) : r;
          const lc = inTopRight ? c - (size - 7) : c;
          const border = lr === 0 || lr === 6 || lc === 0 || lc === 6;
          const center = lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4;
          row.push(border || center);
        } else {
          hash = Math.imul(hash ^ (r * 31 + c * 17), 2246822519);
          row.push((hash >>> 24) % 2 === 0);
        }
      }
      grid.push(row);
    }
    return grid;
  }, [value]);

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="w-36 h-36 bg-white p-2 rounded-md border border-[var(--border-subtle)] shrink-0"
      role="img"
      aria-label="Deposit address QR code"
    >
      {cells.map((row, r) =>
        row.map((on, c) =>
          on ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0A2016" /> : null
        )
      )}
    </svg>
  );
};

export const WalletView: React.FC<WalletViewProps> = ({
  selectedFiat,
  balances,
  markets,
  transactions,
  web3Wallet,
  security,
  onOpenWalletConnect,
  onVerifySignature,
  onTransferInternal,
  onSubmitWithdraw,
  onUpdateSecurity,
  onAddWhitelistedAddress,
  onNotify,
  onGoToP2P,
  vaultExists,
  liveBalances,
  liveBalancesLoading,
  onRefreshBalances,
  onEncryptVault,
  onUnlockVault,
  onBroadcastTransfer,
}) => {
  const [hideBalances, setHideBalances] = useState(false);
  const [walletTab, setWalletTab] = useState<'assets' | 'history' | 'security'>('assets');
  const [modalMode, setModalMode] = useState<'deposit' | 'withdraw' | 'transfer' | null>(null);
  const [modalAsset, setModalAsset] = useState<CryptoSymbol>('USDT');
  const [selectedNetwork, setSelectedNetwork] = useState<string>('ARBITRUM');
  const [copiedAddr, setCopiedAddr] = useState(false);

  // Withdraw fields
  const [withdrawAddr, setWithdrawAddr] = useState('');
  const [withdrawAmt, setWithdrawAmt] = useState('');
  const [twoFactorInput, setTwoFactorInput] = useState('');
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [withdrawResult, setWithdrawResult] = useState<BroadcastResult | null>(null);
  const [withdrawVaultPass, setWithdrawVaultPass] = useState('');
  const [withdrawUnlockBusy, setWithdrawUnlockBusy] = useState(false);
  const [withdrawFeeQuote, setWithdrawFeeQuote] = useState<{
    active: boolean;
    feeNgn: number;
    feeUsd: number;
  }>({ active: false, feeNgn: 0, feeUsd: 0 });

  // Transfer fields
  const [transferFrom, setTransferFrom] = useState<'funding' | 'trading'>('funding');
  const [transferAmt, setTransferAmt] = useState('');

  // Security inputs
  const [phishingDraft, setPhishingDraft] = useState(security.antiPhishingCode);
  const [wlLabel, setWlLabel] = useState('');
  const [wlNetwork, setWlNetwork] = useState('ARBITRUM');
  const [wlAddress, setWlAddress] = useState('');

  const priceMap = useMemo(() => {
    const map: Record<string, number> = { USDT: 1, USDC: 1 };
    for (const m of markets) map[m.base] = m.price;
    return map;
  }, [markets]);

  useEffect(() => {
    if (modalMode !== 'withdraw') return;
    const qty = Number(withdrawAmt);
    const assetPrice =
      modalAsset === 'USDT' || modalAsset === 'USDC' ? 1 : priceMap[modalAsset] ?? 0;
    const txNgn =
      Number.isFinite(qty) && qty > 0 && assetPrice > 0 ? qty * assetPrice * USDT_TO_NGN_RATE : 0;
    if (txNgn <= 0) {
      setWithdrawFeeQuote({ active: false, feeNgn: 0, feeUsd: 0 });
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetchCommissionQuote(txNgn).then((q) => {
        if (!cancelled) setWithdrawFeeQuote(q);
      });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [modalMode, modalAsset, withdrawAmt, priceMap]);

  const totals = useMemo(() => {
    let funding = 0;
    let trading = 0;
    let locked = 0;
    for (const b of balances) {
      const px = priceMap[b.symbol] ?? 0;
      funding += b.funding * px;
      trading += b.trading * px;
      locked += b.locked * px;
    }
    return {
      total: funding + trading + locked,
      funding,
      trading,
      locked,
    };
  }, [balances, priceMap]);

  const supportedChainAssets = useMemo(
    () => balances.filter((b) => (ASSET_NETWORKS[b.symbol] || []).length > 0),
    [balances]
  );

  const openActionModal = (mode: 'deposit' | 'withdraw' | 'transfer', asset: CryptoSymbol) => {
    const resolvedAsset =
      (mode === 'deposit' || mode === 'withdraw') && (ASSET_NETWORKS[asset] || []).length === 0
        ? 'USDT'
        : asset;
    setModalAsset(resolvedAsset);
    const nets = ASSET_NETWORKS[resolvedAsset] || ASSET_NETWORKS.USDT;
    setSelectedNetwork(nets[0]?.id || 'ARBITRUM');
    setWithdrawAddr('');
    setWithdrawAmt('');
    setTwoFactorInput('');
    setWithdrawBusy(false);
    setWithdrawResult(null);
    setWithdrawVaultPass('');
    setTransferAmt('');
    setModalMode(mode);
  };

  const networksForAsset = ASSET_NETWORKS[modalAsset] || ASSET_NETWORKS.USDT;
  const activeNetworkObj =
    networksForAsset.find((n) => n.id === selectedNetwork) || networksForAsset[0];
  const depositAddress = useMemo(() => {
    if (!web3Wallet?.accounts || !activeNetworkObj) return '';
    if (activeNetworkObj.id === 'BTC_SEGWIT') return web3Wallet.accounts.btcNativeSegwit;
    if (activeNetworkObj.id === 'BTC_LEGACY') return web3Wallet.accounts.btcLegacy;
    if (activeNetworkObj.id === 'SOL') return web3Wallet.accounts.solAddress;
    if (activeNetworkObj.id === 'TRC20' || activeNetworkObj.id === 'TRON') {
      return web3Wallet.accounts.trxAddress || '';
    }
    if (activeNetworkObj.id === 'SUI') return web3Wallet.accounts.suiAddress || '';
    if (activeNetworkObj.id === 'XRP') return web3Wallet.accounts.xrpAddress || '';
    if (
      ['ERC20', 'BASE', 'ROBINHOOD', 'AVAX', 'BEP20', 'ARBITRUM', 'POLYGON', 'OPTIMISM'].includes(
        activeNetworkObj.id
      )
    ) {
      return web3Wallet.accounts.evmAddress;
    }
    return '';
  }, [web3Wallet, activeNetworkObj]);
  const liveChainWithdrawBalance = useMemo(() => {
    if (!activeNetworkObj) return null;
    return readLiveChainBalance(liveBalances, modalAsset, activeNetworkObj.chainId);
  }, [liveBalances, modalAsset, activeNetworkObj]);
  const currentAssetBalance = balances.find((b) => b.symbol === modalAsset);

  const mask = (text: string) => (hideBalances ? '••••••' : text);

  const escapeCsvCell = (raw: string | number | undefined, guardFormula = false): string => {
    let str = raw === undefined || raw === null ? '' : String(raw);
    if (guardFormula && /^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const handleExportTransactionsCsv = () => {
    if (transactions.length === 0) {
      onNotify('No transactions available to export yet.', 'error');
      return;
    }

    const formatTxType = (type: WalletTransaction['type']) => {
      if (type === 'fiat_deposit') return 'Card / Fiat Order';
      if (type === 'fiat_sell') return 'USDT Sell';
      if (type === 'convert') return 'Convert';
      return type.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    };

    const headers = [
      'Reference ID',
      'Timestamp (UTC ISO)',
      'Local Date',
      'Type',
      'Direction',
      'Asset',
      'Amount',
      'Est. USD Value',
      'Network',
      'Address',
      'Status',
      'Details',
    ];

    const rows = transactions.map((tx) => {
      const isOutflow = tx.type === 'withdraw' || tx.type === 'p2p_sell' || tx.type === 'fiat_sell';
      const direction = tx.type === 'transfer' ? 'Internal' : isOutflow ? 'Outflow' : 'Inflow';
      const decimals = tx.asset === 'USDT' || tx.asset === 'USDC' ? 2 : 6;
      const unitUsd = priceMap[tx.asset] ?? 1;
      const estUsd = (tx.amount * unitUsd).toFixed(2);
      const dt = new Date(tx.timestamp);

      return [
        escapeCsvCell(tx.id, true),
        escapeCsvCell(dt.toISOString()),
        escapeCsvCell(dt.toLocaleString(), true),
        escapeCsvCell(formatTxType(tx.type), true),
        escapeCsvCell(direction),
        escapeCsvCell(tx.asset),
        escapeCsvCell(tx.amount.toFixed(decimals)),
        escapeCsvCell(estUsd),
        escapeCsvCell(tx.network || '', true),
        escapeCsvCell(tx.address || '', true),
        escapeCsvCell(tx.status, true),
        escapeCsvCell(tx.note, true),
      ].join(',');
    });

    const csvContent = `\uFEFF${headers.join(',')}\r\n${rows.join('\r\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sprint-transaction-ledger-${dateStamp}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);

    onNotify(
      `Exported ${transactions.length} ledger ${transactions.length === 1 ? 'record' : 'records'} to CSV.`,
      'success'
    );
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-8 py-6 flex flex-col gap-6">
      {/* Top Equity Overview */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <span>Total Unified Equity</span>
            <button
              type="button"
              onClick={() => setHideBalances((v) => !v)}
              aria-label={hideBalances ? 'Show balances' : 'Hide balances'}
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {hideBalances ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
          <div className="flex flex-wrap items-baseline gap-3 font-mono tabular-nums">
            <span className="text-3xl font-bold text-[var(--text-primary)]">
              {mask(`$${formatUSD(totals.total, 2)} USD`)}
            </span>
            {selectedFiat !== 'USD' && (
              <span className="text-sm text-[var(--text-secondary)]">
                ≈ {mask(formatFiat(usdToFiat(totals.total, selectedFiat), selectedFiat, 0))}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-[var(--text-secondary)] mt-2 font-mono tabular-nums">
            <span>
              Funding (P2P):{' '}
              <span className="text-[var(--text-primary)]">{mask(`$${formatUSD(totals.funding, 2)}`)}</span>
            </span>
            <span>
              Unified Trading:{' '}
              <span className="text-[var(--text-primary)]">{mask(`$${formatUSD(totals.trading, 2)}`)}</span>
            </span>
            <span>
              In Orders / Smart Vault:{' '}
              <span className="text-[var(--accent)] font-semibold">{mask(`$${formatUSD(totals.locked, 2)}`)}</span>
            </span>
          </div>
        </div>

        {/* Primary Wallet Actions */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => openActionModal('deposit', 'USDT')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <ArrowDownLeft className="w-3.5 h-3.5" />
            <span>Deposit</span>
          </button>
          <button
            type="button"
            onClick={() => openActionModal('withdraw', 'USDT')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>Withdraw</span>
          </button>
          <button
            type="button"
            onClick={() => openActionModal('transfer', 'USDT')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>Transfer</span>
          </button>
          <button
            type="button"
            onClick={onGoToP2P}
            className="px-4 py-2 text-xs font-semibold bg-[var(--accent-soft)] hover:bg-[var(--bg-hover)] text-[var(--accent)] border border-[var(--accent)]/30 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            P2P Marketplace
          </button>
        </div>
      </div>

      {/* Secure Web3 Wallet Integration Strip */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-md bg-[var(--accent-soft)] border border-[var(--accent)]/30 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5 text-[var(--accent)]" />
          </div>
          <div>
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              {web3Wallet ? `${web3Wallet.providerName} Connected` : 'Multi-Chain Self-Custody Wallet'}
            </div>
            {web3Wallet ? (
              <div className="text-xs text-[var(--text-secondary)] mt-1 font-mono tabular-nums flex flex-col gap-0.5">
                <div>
                  EVM ({web3Wallet.chainName}):{' '}
                  <span className="text-[var(--text-primary)]">{web3Wallet.accounts.evmAddress}</span>
                </div>
                <div>
                  BTC ({web3Wallet.btcAddressFormat === 'segwit_bc1q' ? 'bc1q' : '1...'} Payment Only):{' '}
                  <span className="text-[var(--text-primary)]">
                    {web3Wallet.btcAddressFormat === 'segwit_bc1q'
                      ? web3Wallet.accounts.btcNativeSegwit
                      : web3Wallet.accounts.btcLegacy}
                  </span>{' '}
                  · SOL:{' '}
                  <span className="text-[var(--text-primary)]">
                    {web3Wallet.accounts.solAddress.slice(0, 8)}...
                    {web3Wallet.accounts.solAddress.slice(-6)}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                Create or import a 12-word seed wallet (BTC bc1q/1... payment-only, SOL, ETH, Base, Robinhood EVM) or connect Sprint Wallet, MetaMask, Phantom, Solflare, Robinhood, Coinbase, or Trust.
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {web3Wallet && !web3Wallet.signatureVerified && (
            <button
              type="button"
              onClick={async () => {
                const res = await onVerifySignature();
                onNotify(res.message, res.ok ? 'success' : 'error');
              }}
              className="px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] rounded-md hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap cursor-pointer"
            >
              Sign Ownership Proof
            </button>
          )}
          <button
            type="button"
            onClick={onOpenWalletConnect}
            className="px-4 py-2 text-xs font-semibold bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            {web3Wallet ? 'Manage Wallet' : 'Connect Wallet'}
          </button>
        </div>
      </div>

      {/* Section Tabs & Panels (only shown when user is active) */}
      {web3Wallet && (
        <>
          <LiveChainPanel
            web3Wallet={web3Wallet}
            vaultExists={vaultExists}
            liveBalances={liveBalances}
            liveBalancesLoading={liveBalancesLoading}
            onRefreshBalances={onRefreshBalances}
            onEncryptVault={onEncryptVault}
            onUnlockVault={onUnlockVault}
            onBroadcastTransfer={onBroadcastTransfer}
            onNotify={onNotify}
          />
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-6">
              {[
                { id: 'assets' as const, label: 'Balances' },
                { id: 'history' as const, label: `Transaction Ledger (${transactions.length})` },
                { id: 'security' as const, label: 'Security & Whitelist' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setWalletTab(t.id)}
                  className={`relative pb-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    walletTab === t.id
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t.label}
                  {walletTab === t.id && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--accent)]" />
                  )}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExportTransactionsCsv}
              disabled={transactions.length === 0}
              title={
                transactions.length === 0
                  ? 'Complete a transaction to export your CSV ledger'
                  : 'Export transaction ledger to CSV for tax & record-keeping'
              }
              className="mb-2 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] disabled:opacity-50 disabled:cursor-not-allowed text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Export CSV</span>
            </button>
          </div>

      {/* Balances Table */}
      {walletTab === 'assets' && (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
              <tr>
                <th className="py-3 px-4 font-medium">Asset</th>
                <th className="py-3 px-4 font-medium text-right">Funding (P2P)</th>
                <th className="py-3 px-4 font-medium text-right">Unified Trading</th>
                <th className="py-3 px-4 font-medium text-right">In Orders / Smart Vault</th>
                <th className="py-3 px-4 font-medium text-right">
                  {selectedFiat === 'USD' ? 'Value (USD)' : `Value (USD / ${selectedFiat})`}
                </th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
              {balances.map((b) => {
                const totalQty = b.funding + b.trading + b.locked;
                const usdVal = totalQty * (priceMap[b.symbol] ?? 0);
                const dec = b.symbol === 'USDT' || b.symbol === 'USDC' ? 2 : 5;
                return (
                  <tr key={b.symbol} className="hover:bg-[var(--bg-hover)]">
                    <td className="py-3.5 px-4 font-sans">
                      <div className="flex items-center gap-2.5">
                        <CoinIcon symbol={b.symbol} size={24} />
                        <div>
                          <div className="font-semibold text-[var(--text-primary)]">{b.symbol}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">{b.name}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right text-[var(--text-primary)]">
                      {mask(b.funding.toFixed(dec))}
                    </td>
                    <td className="py-3.5 px-4 text-right text-[var(--text-primary)]">
                      {mask(b.trading.toFixed(dec))}
                    </td>
                    <td className="py-3.5 px-4 text-right text-[var(--text-secondary)]">
                      {mask(b.locked.toFixed(dec))}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="text-[var(--text-primary)] font-semibold">
                        {mask(`$${formatUSD(usdVal, 2)}`)}
                      </div>
                      {selectedFiat !== 'USD' && (
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {mask(formatFiat(usdToFiat(usdVal, selectedFiat), selectedFiat, 0))}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right font-sans">
                      <div className="inline-flex items-center gap-3">
                        {(ASSET_NETWORKS[b.symbol] || []).length > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => openActionModal('deposit', b.symbol)}
                              className="text-[var(--accent)] hover:text-[var(--accent-hover)] font-semibold cursor-pointer"
                            >
                              Deposit
                            </button>
                            <button
                              type="button"
                              onClick={() => openActionModal('withdraw', b.symbol)}
                              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium cursor-pointer"
                            >
                              Withdraw
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => openActionModal('transfer', b.symbol)}
                          className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium cursor-pointer"
                        >
                          Transfer
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Transaction History */}
      {walletTab === 'history' && (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                Transaction Ledger ({transactions.length})
              </h3>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                Download your full deposit, withdrawal, conversion, and settlement history as a tax-ready CSV file.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportTransactionsCsv}
              disabled={transactions.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-[var(--accent-fg)] rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Ledger CSV</span>
            </button>
          </div>
          <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
              <tr>
                <th className="py-3 px-4 font-medium">Reference / Time</th>
                <th className="py-3 px-4 font-medium">Type</th>
                <th className="py-3 px-4 font-medium text-right">Amount</th>
                <th className="py-3 px-4 font-medium">Details</th>
                <th className="py-3 px-4 font-medium text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
              {transactions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center font-sans text-[var(--text-muted)]">
                    No transactions yet. Deposits, withdrawals, conversions, and P2P settlements will appear here.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-[var(--bg-hover)]">
                    <td className="py-3.5 px-4">
                      <div className="text-[var(--text-primary)]">{tx.id}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {new Date(tx.timestamp).toLocaleString()}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-sans capitalize text-[var(--text-primary)]">
                      {tx.type === 'fiat_deposit'
                        ? 'Card / Fiat Order'
                        : tx.type === 'fiat_sell'
                        ? 'USDT Sell'
                        : tx.type === 'convert'
                        ? 'Convert'
                        : tx.type.replace('_', ' ')}
                    </td>
                    <td
                      className={`py-3.5 px-4 text-right font-semibold ${
                        tx.status === 'Pending Payment'
                          ? 'text-[var(--warning)]'
                          : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {tx.type === 'withdraw' || tx.type === 'p2p_sell' || tx.type === 'fiat_sell'
                        ? '-'
                        : '+'}
                      {tx.amount.toFixed(tx.asset === 'USDT' || tx.asset === 'USDC' ? 2 : 6)}{' '}
                      {tx.asset}
                    </td>
                    <td className="py-3.5 px-4 font-sans text-[var(--text-secondary)]">
                      <div>{tx.note}</div>
                      {tx.explorerUrl && (
                        <a
                          href={tx.explorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)] hover:underline mt-0.5"
                        >
                          <span>View Explorer Tx</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </td>
                    <td
                      className={`py-3.5 px-4 text-right font-sans font-medium ${
                        tx.status === 'Completed' ? 'text-[var(--accent)]' : 'text-[var(--warning)]'
                      }`}
                    >
                      {tx.status}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {/* Security & Whitelist Center */}
      {walletTab === 'security' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Protection Controls */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg p-5 flex flex-col gap-5">
            <h2 className="text-base font-bold text-[var(--text-primary)]">Account Security Controls</h2>

            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
              <div className="flex items-start gap-3">
                <KeyRound className="w-4 h-4 text-[var(--accent)] mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    2FA Authenticator for Withdrawals
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    Requires a 6-digit TOTP verification code before broadcasting on-chain withdrawals.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onUpdateSecurity({ twoFactorEnabled: !security.twoFactorEnabled });
                  onNotify(
                    security.twoFactorEnabled ? '2FA withdrawal check paused.' : '2FA withdrawal protection enabled.',
                    'success'
                  );
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors shrink-0 cursor-pointer ${
                  security.twoFactorEnabled
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/40'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                }`}
              >
                {security.twoFactorEnabled ? 'Enabled' : 'Disabled'}
              </button>
            </div>

            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
              <div className="flex items-start gap-3">
                <Lock className="w-4 h-4 text-[var(--accent)] mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    Withdrawal Address Whitelist
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    Restrict outgoing crypto transfers strictly to pre-approved wallet addresses below.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onUpdateSecurity({
                    withdrawalWhitelistEnabled: !security.withdrawalWhitelistEnabled,
                  });
                  onNotify(
                    security.withdrawalWhitelistEnabled
                      ? 'Withdrawal whitelist disabled.'
                      : 'Withdrawal whitelist enabled.',
                    'success'
                  );
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors shrink-0 cursor-pointer ${
                  security.withdrawalWhitelistEnabled
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/40'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                }`}
              >
                {security.withdrawalWhitelistEnabled ? 'Active' : 'Off'}
              </button>
            </div>

            {/* Anti-Phishing Code */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                <Shield className="w-4 h-4 text-[var(--accent)]" />
                <span>Anti-Phishing Security Code</span>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Included in all official Sprint email alerts and withdrawal confirmations.
              </p>
              <div className="flex items-center gap-2 mt-1">
                <input
                  type="text"
                  value={phishingDraft}
                  onChange={(e) => setPhishingDraft(e.target.value)}
                  maxLength={20}
                  placeholder="Set your anti-phishing code (min 4 chars)"
                  className="flex-1 bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded px-3 h-10 text-xs font-mono text-[var(--text-primary)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const code = phishingDraft.trim();
                    if (code.length < 4) {
                      onNotify('Enter at least 4 characters for your anti-phishing code.', 'error');
                      return;
                    }
                    onUpdateSecurity({ antiPhishingCode: code });
                    onNotify('Anti-phishing code saved.', 'success');
                  }}
                  className="px-4 h-10 text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded cursor-pointer"
                >
                  Save Code
                </button>
              </div>
            </div>
          </div>

          {/* Whitelisted Addresses Book */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg p-5 flex flex-col gap-4">
            <h2 className="text-base font-bold text-[var(--text-primary)]">Approved Withdrawal Addresses</h2>

            <div className="flex flex-col gap-2.5">
              {security.whitelistedAddresses.length === 0 ? (
                <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded px-4 py-5 text-xs text-[var(--text-muted)] text-center">
                  No whitelisted addresses added yet.
                </div>
              ) : (
                security.whitelistedAddresses.map((w) => (
                  <div
                    key={w.id}
                    className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded px-3.5 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--text-primary)]">
                        {w.label} · <span className="text-[var(--accent)]">{w.network}</span>
                      </div>
                      <div className="text-[11px] font-mono text-[var(--text-secondary)] truncate mt-0.5">
                        {w.address}
                      </div>
                    </div>
                    <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0" />
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!wlLabel.trim() || wlAddress.trim().length < 18) {
                  onNotify('Provide a label and valid wallet address (min 18 chars).', 'error');
                  return;
                }
                onAddWhitelistedAddress(wlLabel, wlNetwork, wlAddress);
                setWlLabel('');
                setWlAddress('');
                onNotify('Address added to withdrawal whitelist.', 'success');
              }}
              className="pt-3 border-t border-[var(--border-subtle)] flex flex-col gap-2.5"
            >
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={wlLabel}
                  onChange={(e) => setWlLabel(e.target.value)}
                  placeholder="Label (e.g. Ledger)"
                  className="col-span-2 bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-9 text-xs text-[var(--text-primary)]"
                />
                <select
                  value={wlNetwork}
                  onChange={(e) => setWlNetwork(e.target.value)}
                  className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-2 h-9 text-xs text-[var(--text-primary)]"
                >
                  <option value="ARBITRUM" className="bg-[var(--bg-surface)] text-[var(--text-primary)]">ARBITRUM</option>
                  <option value="BASE" className="bg-[var(--bg-surface)] text-[var(--text-primary)]">BASE</option>
                  <option value="BEP20" className="bg-[var(--bg-surface)] text-[var(--text-primary)]">BEP20</option>
                  <option value="POLYGON" className="bg-[var(--bg-surface)] text-[var(--text-primary)]">POLYGON</option>
                  <option value="OPTIMISM" className="bg-[var(--bg-surface)] text-[var(--text-primary)]">OPTIMISM</option>
                  <option value="ERC20" className="bg-[var(--bg-surface)] text-[var(--text-primary)]">ERC20</option>
                  <option value="SOL" className="bg-[var(--bg-surface)] text-[var(--text-primary)]">SOL</option>
                  <option value="BTC_SEGWIT" className="bg-[var(--bg-surface)] text-[var(--text-primary)]">BTC (bc1q)</option>
                </select>
              </div>
              <input
                type="text"
                value={wlAddress}
                onChange={(e) => setWlAddress(e.target.value)}
                placeholder="Paste destination blockchain address"
                className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-9 text-xs font-mono text-[var(--text-primary)]"
              />
              <button
                type="submit"
                className="self-start px-4 py-2 text-xs font-semibold bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded cursor-pointer"
              >
                Add Whitelisted Address
              </button>
            </form>
          </div>
        </div>
      )}
        </>
      )}

      {/* Deposit / Withdraw / Transfer Modal */}
      {modalMode && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
              <h2 className="text-base font-bold text-[var(--text-primary)] capitalize">
                {modalMode === 'transfer'
                  ? `Internal Transfer (${modalAsset})`
                  : `${modalMode} ${modalAsset}`}
              </h2>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                aria-label="Close modal"
                className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalMode === 'deposit' && (
              <div className="p-5 flex flex-col gap-4">
                {!web3Wallet ? (
                  <div className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded-md p-6 flex flex-col items-center text-center gap-3">
                    <Wallet className="w-7 h-7 text-[var(--accent)]" />
                    <div className="text-sm font-bold text-[var(--text-primary)]">Connect or Create a Wallet First</div>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      Connect your existing wallet or create a Sprint self-custody wallet to generate your receiving deposit addresses.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setModalMode(null);
                        onOpenWalletConnect();
                      }}
                      className="px-4 py-2 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md cursor-pointer"
                    >
                      Connect / Create Wallet
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="flex flex-col gap-1 text-xs">
                        <span className="text-[var(--text-secondary)]">Coin</span>
                        <select
                          value={modalAsset}
                          onChange={(e) => {
                            const sym = e.target.value as CryptoSymbol;
                            setModalAsset(sym);
                            setSelectedNetwork((ASSET_NETWORKS[sym] || ASSET_NETWORKS.USDT)[0].id);
                          }}
                          className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 text-[var(--text-primary)]"
                        >
                          {supportedChainAssets.map((b) => (
                            <option key={b.symbol} value={b.symbol} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                              {b.symbol} — {b.name}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="flex flex-col gap-1 text-xs">
                        <span className="text-[var(--text-secondary)]">Network</span>
                        <select
                          value={activeNetworkObj.id}
                          onChange={(e) => setSelectedNetwork(e.target.value)}
                          className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 text-[var(--text-primary)]"
                        >
                          {networksForAsset.map((n) => (
                            <option key={n.id} value={n.id} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                              {n.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    {depositAddress ? (
                      <div className="flex flex-col sm:flex-row items-center gap-4 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-4">
                        <AddressQR value={depositAddress} />
                        <div className="flex flex-col gap-2 min-w-0 flex-1">
                          <span className="text-[11px] text-[var(--text-secondary)]">
                            {activeNetworkObj.label} Receiving Address
                          </span>
                          <div className="text-xs font-mono break-all text-[var(--text-primary)]">
                            {depositAddress}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(depositAddress).catch(() => {});
                              setCopiedAddr(true);
                              window.setTimeout(() => setCopiedAddr(false), 1500);
                            }}
                            className="self-start inline-flex items-center gap-1.5 text-xs text-[var(--accent)] hover:text-[var(--accent-hover)] font-semibold cursor-pointer"
                          >
                            {copiedAddr ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{copiedAddr ? 'Copied' : 'Copy Address'}</span>
                          </button>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            Est. Arrival: {activeNetworkObj.mins} · Gas: {activeNetworkObj.feeLabel}
                            {modalAsset === 'BTC' ? ' · Payment only (no NFT/Taproot bc1p)' : ''}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-4 text-xs text-[var(--text-secondary)]">
                        Unable to derive a receiving address for {modalAsset} on {activeNetworkObj.label}.
                      </div>
                    )}

                    <div className="pt-3 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] leading-relaxed">
                      Send only <span className="text-[var(--text-primary)] font-semibold">{modalAsset}</span> via the{' '}
                      <span className="text-[var(--text-primary)] font-semibold">{activeNetworkObj.label}</span> network. Live balance updates directly from the blockchain RPC.
                    </div>
                  </>
                )}
              </div>
            )}

            {modalMode === 'withdraw' && (
              <div className="p-5 flex flex-col gap-3.5">
                {!web3Wallet ? (
                  <div className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded-md p-6 flex flex-col items-center text-center gap-3">
                    <Wallet className="w-7 h-7 text-[var(--accent)]" />
                    <div className="text-sm font-bold text-[var(--text-primary)]">Connect or Create a Wallet First</div>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      Real on-chain withdrawals are signed locally by your self-custody wallet before broadcasting to mainnet.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setModalMode(null);
                        onOpenWalletConnect();
                      }}
                      className="px-4 py-2 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md cursor-pointer"
                    >
                      Connect / Create Wallet
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setWithdrawBusy(true);
                      setWithdrawResult(null);
                      const res = await onSubmitWithdraw(
                        modalAsset,
                        activeNetworkObj.id,
                        withdrawAddr,
                        withdrawAmt,
                        twoFactorInput
                      );
                      setWithdrawBusy(false);
                      setWithdrawResult(res);
                      onNotify(res.message, res.ok ? 'success' : 'error');
                      if (res.ok) {
                        setWithdrawAmt('');
                      }
                    }}
                    className="flex flex-col gap-3.5"
                  >
                    {!web3Wallet.privateKeys && (
                      <div className="bg-[var(--bg-elevated)] border border-[var(--warning)]/40 rounded-md p-3 flex flex-col gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--warning)]">
                          <Lock className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {vaultExists
                              ? 'Unlock your encrypted vault to sign this mainnet withdrawal'
                              : 'Import or create a Sprint seed/key wallet to sign mainnet withdrawals'}
                          </span>
                        </div>
                        {vaultExists ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="password"
                              value={withdrawVaultPass}
                              onChange={(e) => setWithdrawVaultPass(e.target.value)}
                              placeholder="Vault passphrase"
                              className="flex-1 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded px-2.5 h-8 text-xs text-[var(--text-primary)]"
                            />
                            <button
                              type="button"
                              disabled={withdrawUnlockBusy || !withdrawVaultPass}
                              onClick={async () => {
                                setWithdrawUnlockBusy(true);
                                const res = await onUnlockVault(withdrawVaultPass);
                                setWithdrawUnlockBusy(false);
                                onNotify(res.message, res.ok ? 'success' : 'error');
                                if (res.ok) setWithdrawVaultPass('');
                              }}
                              className="px-3 h-8 text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-fg)] rounded cursor-pointer"
                            >
                              {withdrawUnlockBusy ? 'Unlocking...' : 'Unlock'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setModalMode(null);
                              onOpenWalletConnect();
                            }}
                            className="self-start px-3 py-1.5 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] rounded cursor-pointer"
                          >
                            Open Wallet Setup
                          </button>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                      <label className="flex flex-col gap-1 text-xs">
                        <span className="text-[var(--text-secondary)]">Asset</span>
                        <select
                          value={modalAsset}
                          onChange={(e) => {
                            const sym = e.target.value as CryptoSymbol;
                            setModalAsset(sym);
                            setSelectedNetwork((ASSET_NETWORKS[sym] || ASSET_NETWORKS.USDT)[0].id);
                            setWithdrawResult(null);
                          }}
                          className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 text-[var(--text-primary)]"
                        >
                          {supportedChainAssets.map((b) => (
                            <option key={b.symbol} value={b.symbol} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                              {b.symbol}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-1 text-xs">
                        <span className="text-[var(--text-secondary)]">Network</span>
                        <select
                          value={activeNetworkObj.id}
                          onChange={(e) => {
                            setSelectedNetwork(e.target.value);
                            setWithdrawResult(null);
                          }}
                          className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 text-[var(--text-primary)]"
                        >
                          {networksForAsset.map((n) => (
                            <option key={n.id} value={n.id} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                              {n.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <label className="flex flex-col gap-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--text-secondary)]">Destination Address</span>
                        <button
                          type="button"
                          onClick={() => {
                            if (activeNetworkObj.id === 'BTC_SEGWIT') {
                              setWithdrawAddr(web3Wallet.accounts.btcNativeSegwit);
                            } else if (activeNetworkObj.id === 'SOL') {
                              setWithdrawAddr(web3Wallet.accounts.solAddress);
                            } else if (activeNetworkObj.id === 'TRC20' || activeNetworkObj.id === 'TRON') {
                              setWithdrawAddr(web3Wallet.accounts.trxAddress || '');
                            } else if (activeNetworkObj.id === 'SUI') {
                              setWithdrawAddr(web3Wallet.accounts.suiAddress || '');
                            } else if (activeNetworkObj.id === 'XRP') {
                              setWithdrawAddr(web3Wallet.accounts.xrpAddress || '');
                            } else {
                              setWithdrawAddr(web3Wallet.accounts.evmAddress);
                            }
                          }}
                          className="text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          Use Connected Wallet
                        </button>
                      </div>
                      <input
                        type="text"
                        value={withdrawAddr}
                        onChange={(e) => setWithdrawAddr(e.target.value)}
                        placeholder={
                          activeNetworkObj.id === 'BTC_SEGWIT'
                            ? 'bc1q...'
                            : activeNetworkObj.id === 'SOL'
                            ? 'Solana address'
                            : '0x...'
                        }
                        className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 font-mono text-[var(--text-primary)]"
                      />
                    </label>

                    <label className="flex flex-col gap-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--text-secondary)]">Amount ({modalAsset})</span>
                        <span className="font-mono text-[var(--text-secondary)]">
                          On-Chain Bal:{' '}
                          {liveChainWithdrawBalance !== null
                            ? `${liveChainWithdrawBalance} ${modalAsset}`
                            : liveBalancesLoading
                            ? 'Checking...'
                            : '0.00'}
                        </span>
                      </div>
                      <input
                        type="number"
                        step="any"
                        value={withdrawAmt}
                        onChange={(e) => setWithdrawAmt(e.target.value)}
                        placeholder="0.00"
                        className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 font-mono text-[var(--text-primary)]"
                      />
                    </label>

                    {security.twoFactorEnabled && (
                      <label className="flex flex-col gap-1 text-xs">
                        <span className="text-[var(--text-secondary)]">2FA Authenticator Code (6 digits)</span>
                        <input
                          type="text"
                          maxLength={6}
                          value={twoFactorInput}
                          onChange={(e) => setTwoFactorInput(e.target.value.replace(/\D/g, ''))}
                          placeholder="e.g. 482910"
                          className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 font-mono tracking-widest text-[var(--text-primary)]"
                        />
                      </label>
                    )}

                    <div className="flex flex-col gap-1.5 text-xs pt-2 border-t border-[var(--border-subtle)] font-mono tabular-nums">
                      <div className="flex items-center justify-between">
                        <span className="font-sans text-[var(--text-secondary)]">Live Network Fee</span>
                        <span className="text-[var(--text-primary)]">{activeNetworkObj.feeLabel}</span>
                      </div>
                      {(() => {
                        const qty = Number(withdrawAmt);
                        const assetPrice =
                          modalAsset === 'USDT' || modalAsset === 'USDC'
                            ? 1
                            : markets.find((m) => m.base === modalAsset)?.price ?? 0;
                        const txNgn =
                          Number.isFinite(qty) && qty > 0 && assetPrice > 0
                            ? qty * assetPrice * USDT_TO_NGN_RATE
                            : 0;
                        const feeInfo = calculateCryptoPlatformFeeNgn(txNgn, withdrawFeeQuote);
                        return (
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-sans text-[var(--text-secondary)]">
                              Service Fee
                            </span>
                            <span className="text-[var(--text-primary)]">
                              {txNgn > 0 && feeInfo.feeNgn > 0
                                ? `₦${feeInfo.feeNgn.toLocaleString()}`
                                : withdrawFeeQuote.active
                                ? 'Calculated on confirm'
                                : '₦0'}
                            </span>
                          </div>
                        );
                      })()}
                    </div>

                    {withdrawResult && (
                      <div
                        className={`rounded-md border p-3 text-xs flex flex-col gap-1.5 ${
                          withdrawResult.ok
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--text-primary)]'
                            : 'bg-[var(--bg-elevated)] border-[var(--sell)]/40 text-[var(--sell)]'
                        }`}
                      >
                        <div className="font-medium break-words">{withdrawResult.message}</div>
                        {withdrawResult.explorerUrl && (
                          <a
                            href={withdrawResult.explorerUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:underline"
                          >
                            <span>View Transaction on Block Explorer</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={withdrawBusy || !web3Wallet.privateKeys}
                      className="w-full py-2.5 text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 disabled:cursor-not-allowed text-[var(--accent-fg)] rounded-md cursor-pointer"
                    >
                      {withdrawBusy ? 'Signing & Broadcasting Mainnet Tx...' : 'Sign & Broadcast Mainnet Withdrawal'}
                    </button>
                  </form>
                )}
              </div>
            )}

            {modalMode === 'transfer' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const to = transferFrom === 'funding' ? 'trading' : 'funding';
                  const res = onTransferInternal(
                    modalAsset,
                    transferFrom,
                    to,
                    parseFloat(transferAmt) || 0
                  );
                  onNotify(res.message, res.ok ? 'success' : 'error');
                  if (res.ok) setModalMode(null);
                }}
                className="p-5 flex flex-col gap-4"
              >
                <div className="flex items-center justify-between gap-3 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded p-3 text-xs">
                  <div>
                    <div className="text-[var(--text-muted)]">From</div>
                    <div className="font-semibold text-[var(--text-primary)] mt-0.5">
                      {transferFrom === 'funding' ? 'Funding Account (P2P)' : 'Unified Trading'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setTransferFrom((v) => (v === 'funding' ? 'trading' : 'funding'))
                    }
                    aria-label="Swap direction"
                    className="p-2 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--accent)] cursor-pointer"
                  >
                    <ArrowLeftRight className="w-4 h-4" />
                  </button>
                  <div className="text-right">
                    <div className="text-[var(--text-muted)]">To</div>
                    <div className="font-semibold text-[var(--text-primary)] mt-0.5">
                      {transferFrom === 'funding' ? 'Unified Trading' : 'Funding Account (P2P)'}
                    </div>
                  </div>
                </div>

                <label className="flex flex-col gap-1 text-xs">
                  <span className="text-[var(--text-secondary)]">Asset</span>
                  <select
                    value={modalAsset}
                    onChange={(e) => setModalAsset(e.target.value as CryptoSymbol)}
                    className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 text-[var(--text-primary)]"
                  >
                    {balances.map((b) => (
                      <option key={b.symbol} value={b.symbol} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                        {b.symbol}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">Amount</span>
                    <button
                      type="button"
                      onClick={() =>
                        setTransferAmt(
                          String(
                            transferFrom === 'funding'
                              ? currentAssetBalance?.funding ?? 0
                              : currentAssetBalance?.trading ?? 0
                          )
                        )
                      }
                      className="font-mono text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      Max:{' '}
                      {(transferFrom === 'funding'
                        ? currentAssetBalance?.funding ?? 0
                        : currentAssetBalance?.trading ?? 0
                      ).toFixed(4)}
                    </button>
                  </div>
                  <input
                    type="number"
                    step="any"
                    value={transferAmt}
                    onChange={(e) => setTransferAmt(e.target.value)}
                    placeholder="0.00"
                    className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 font-mono text-[var(--text-primary)]"
                  />
                </label>

                <button
                  type="submit"
                  className="w-full py-2.5 text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md cursor-pointer"
                >
                  Transfer Instantly (0 Fee)
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
