import React, { useEffect, useState } from 'react';
import {
  ExternalLink,
  KeyRound,
  Lock,
  RefreshCw,
  Send,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import { ConnectedWeb3Wallet } from '../types/exchange';
import { ActionResult } from '../hooks/useExchangeState';
import {
  BroadcastResult,
  LiveOnChainBalances,
  LiveSendAsset,
  LiveSendNetworkId,
  TreasuryFeeConfig,
  computeTieredOnChainFee,
  fetchCommissionQuote,
  fetchTreasuryFeeConfig,
} from '../utils/onChain';
import { USDT_TO_NGN_RATE } from '../data/markets';

interface LiveChainPanelProps {
  web3Wallet: ConnectedWeb3Wallet;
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
  onNotify: (msg: string, tone: 'success' | 'error') => void;
  compact?: boolean;
}

const NETWORK_OPTIONS: Array<{
  id: LiveSendNetworkId;
  label: string;
  nativeSymbol: string;
  supportsUsdt: boolean;
  supportsUsdc: boolean;
}> = [
  { id: 'ethereum', label: 'Ethereum Mainnet', nativeSymbol: 'ETH', supportsUsdt: true, supportsUsdc: true },
  { id: 'base', label: 'Base', nativeSymbol: 'ETH', supportsUsdt: false, supportsUsdc: true },
  { id: 'robinhood', label: 'Robinhood Chain (4663)', nativeSymbol: 'ETH', supportsUsdt: false, supportsUsdc: false },
  { id: 'avalanche', label: 'Avalanche C-Chain', nativeSymbol: 'AVAX', supportsUsdt: true, supportsUsdc: true },
  { id: 'bsc', label: 'BNB Smart Chain', nativeSymbol: 'BNB', supportsUsdt: true, supportsUsdc: true },
  { id: 'arbitrum', label: 'Arbitrum One', nativeSymbol: 'ETH', supportsUsdt: true, supportsUsdc: true },
  { id: 'polygon', label: 'Polygon PoS', nativeSymbol: 'POL', supportsUsdt: true, supportsUsdc: true },
  { id: 'optimism', label: 'OP Mainnet', nativeSymbol: 'ETH', supportsUsdt: true, supportsUsdc: true },
  { id: 'solana', label: 'Solana Mainnet', nativeSymbol: 'SOL', supportsUsdt: false, supportsUsdc: false },
  { id: 'bitcoin', label: 'Bitcoin (SegWit bc1q)', nativeSymbol: 'BTC', supportsUsdt: false, supportsUsdc: false },
  { id: 'tron', label: 'TRON Mainnet (TRX / TRC-20)', nativeSymbol: 'TRX', supportsUsdt: true, supportsUsdc: false },
  { id: 'sui', label: 'Sui Mainnet (GraphQL)', nativeSymbol: 'SUI', supportsUsdt: false, supportsUsdc: false },
  { id: 'xrp', label: 'XRP Ledger Mainnet', nativeSymbol: 'XRP', supportsUsdt: false, supportsUsdc: false },
];

export const LiveChainPanel: React.FC<LiveChainPanelProps> = ({
  web3Wallet,
  vaultExists,
  liveBalances,
  liveBalancesLoading,
  onRefreshBalances,
  onEncryptVault,
  onUnlockVault,
  onBroadcastTransfer,
  onNotify,
  compact = false,
}) => {
  const [vaultPass, setVaultPass] = useState('');
  const [vaultBusy, setVaultBusy] = useState(false);

  const [sendOpen, setSendOpen] = useState(false);
  const [sendNetwork, setSendNetwork] = useState<LiveSendNetworkId>('ethereum');
  const [sendAsset, setSendAsset] = useState<LiveSendAsset>('NATIVE');
  const [sendTo, setSendTo] = useState('');
  const [sendAmount, setSendAmount] = useState('');
  const [sendBusy, setSendBusy] = useState(false);
  const [lastBroadcast, setLastBroadcast] = useState<BroadcastResult | null>(null);
  const [treasuryConfig, setTreasuryConfig] = useState<TreasuryFeeConfig | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchTreasuryFeeConfig().then((cfg) => {
      if (!cancelled) setTreasuryConfig(cfg);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const isSprintWallet = web3Wallet.providerId === 'sprint' && web3Wallet.walletType !== 'external';
  const hasUnlockedKeys = Boolean(web3Wallet.privateKeys);
  const selectedNetCfg = NETWORK_OPTIONS.find((n) => n.id === sendNetwork) || NETWORK_OPTIONS[0];
  const hasChainTreasury = Boolean(
    treasuryConfig &&
      (sendNetwork === 'solana'
        ? treasuryConfig.addresses.solana
        : sendNetwork === 'bitcoin'
        ? treasuryConfig.addresses.bitcoin
        : sendNetwork === 'tron'
        ? treasuryConfig.addresses.tron
        : sendNetwork === 'sui'
        ? treasuryConfig.addresses.sui
        : sendNetwork === 'xrp'
        ? treasuryConfig.addresses.xrp
        : treasuryConfig.addresses.evm)
  );
  const missingLegacyChainKey =
    (sendNetwork === 'tron' && !web3Wallet.accounts.trxAddress) ||
    (sendNetwork === 'sui' && !web3Wallet.accounts.suiAddress) ||
    (sendNetwork === 'xrp' && !web3Wallet.accounts.xrpAddress);
  const [liveFeeQuote, setLiveFeeQuote] = useState<{ feeNgn: number; feeUsd: number } | null>(null);

  useEffect(() => {
    const qty = Number(sendAmount);
    if (!Number.isFinite(qty) || qty <= 0) {
      setLiveFeeQuote(null);
      return;
    }
    const approxSpotUsd = sendAsset === 'USDT' || sendAsset === 'USDC' ? 1 : 0;
    if (approxSpotUsd <= 0) {
      setLiveFeeQuote(null);
      return;
    }
    let cancelled = false;
    const txNgn = qty * approxSpotUsd * USDT_TO_NGN_RATE;
    const timer = window.setTimeout(() => {
      void fetchCommissionQuote(txNgn).then((q) => {
        if (!cancelled) {
          setLiveFeeQuote(q.active && q.feeNgn > 0 ? { feeNgn: q.feeNgn, feeUsd: q.feeUsd } : null);
        }
      });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [sendAmount, sendAsset]);

  const parsedSendAmt = Number(sendAmount);
  const feePreview = treasuryConfig
    ? computeTieredOnChainFee(
        sendNetwork,
        sendAsset,
        Number.isFinite(parsedSendAmt) && parsedSendAmt > 0 ? parsedSendAmt : 0,
        undefined,
        liveFeeQuote
      )
    : null;

  const handleVaultSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setVaultBusy(true);
    try {
      const res = hasUnlockedKeys
        ? await onEncryptVault(vaultPass)
        : await onUnlockVault(vaultPass);
      onNotify(res.message, res.ok ? 'success' : 'error');
      if (res.ok) setVaultPass('');
    } finally {
      setVaultBusy(false);
    }
  };

  const handleBroadcastSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendBusy(true);
    setLastBroadcast(null);
    try {
      const res = await onBroadcastTransfer({
        networkId: sendNetwork,
        asset: sendAsset,
        toAddress: sendTo,
        amount: sendAmount,
      });
      setLastBroadcast(res);
      onNotify(res.message, res.ok ? 'success' : 'error');
      if (res.ok) {
        setSendTo('');
        setSendAmount('');
      }
    } finally {
      setSendBusy(false);
    }
  };

  return (
    <div className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded-lg p-4 flex flex-col gap-3">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0" />
          <div>
            <div className="text-xs font-bold text-[var(--text-primary)]">
              Live Mainnet Balances &amp; Real On-Chain Signing
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              8 EVM chains (incl. Base, Robinhood, Avalanche) · Solana · Bitcoin · TRON · Sui · XRP
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void onRefreshBalances()}
            disabled={liveBalancesLoading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${liveBalancesLoading ? 'animate-spin' : ''}`} />
            <span>{liveBalancesLoading ? 'Syncing...' : 'Refresh'}</span>
          </button>
          {isSprintWallet && hasUnlockedKeys && (
            <button
              type="button"
              onClick={() => setSendOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md transition-colors cursor-pointer"
            >
              <Send className="w-3 h-3" />
              <span>{sendOpen ? 'Hide Send' : 'Send On-Chain'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Encrypted Vault Banner (Sprint Self-Custody Wallet) */}
      {isSprintWallet && (
        <form
          onSubmit={handleVaultSubmit}
          className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-md p-3 flex flex-col gap-2"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
            {hasUnlockedKeys ? (
              <>
                <Unlock className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>
                  {vaultExists
                    ? 'Vault Unlocked — Update AES-256-GCM Passphrase'
                    : 'Encrypt & Save Vault on This Device (AES-256-GCM)'}
                </span>
              </>
            ) : vaultExists ? (
              <>
                <Lock className="w-3.5 h-3.5 text-[var(--warning)]" />
                <span>Encrypted Vault Locked — Enter Passphrase to Enable Real Signing</span>
              </>
            ) : (
              <>
                <KeyRound className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>No Encrypted Vault Saved — Re-import Your BIP-39 Seed to Sign</span>
              </>
            )}
          </div>
          {(hasUnlockedKeys || vaultExists) && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                value={vaultPass}
                onChange={(e) => setVaultPass(e.target.value)}
                minLength={8}
                placeholder={
                  hasUnlockedKeys
                    ? 'Create passphrase (min 8 chars)'
                    : 'Enter vault passphrase to unlock'
                }
                className="flex-1 min-w-[180px] px-3 py-1.5 text-xs bg-[var(--bg-canvas)] border border-[var(--border-strong)] rounded-md text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                required
              />
              <button
                type="submit"
                disabled={vaultBusy || vaultPass.length < 8}
                className="px-3 py-1.5 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-fg)] rounded-md transition-colors cursor-pointer"
              >
                {vaultBusy
                  ? hasUnlockedKeys
                    ? 'Encrypting...'
                    : 'Unlocking...'
                  : hasUnlockedKeys
                  ? 'Save Encrypted Vault'
                  : 'Unlock Vault'}
              </button>
            </div>
          )}
        </form>
      )}

      {/* Real Live On-Chain Balances Grid */}
      <div className={`grid gap-2 ${compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'}`}>
        {Object.entries(liveBalances?.evm || {}).map(([netId, row]) => (
          <div
            key={netId}
            className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-md p-2.5 flex flex-col gap-1"
          >
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[var(--text-primary)] truncate">{row.name}</span>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">{row.nativeSymbol}</span>
            </div>
            {row.error ? (
              <div className="text-[10px] text-[var(--warning)] truncate" title={row.error}>
                RPC temporarily unavailable
              </div>
            ) : (
              <>
                <div className="text-xs font-mono font-bold tabular-nums text-[var(--text-primary)]">
                  {row.nativeBalance} {row.nativeSymbol}
                </div>
                {netId !== 'robinhood' && (
                  <div className="text-[10px] font-mono text-[var(--text-muted)] flex items-center gap-2">
                    {netId !== 'base' && <span>USDT {row.usdtBalance}</span>}
                    <span>USDC {row.usdcBalance}</span>
                  </div>
                )}
              </>
            )}
          </div>
        ))}

        {liveBalances?.solana && (
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-md p-2.5 flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[var(--text-primary)]">Solana Mainnet</span>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">SOL</span>
            </div>
            {liveBalances.solana.error ? (
              <div className="text-[10px] text-[var(--warning)] truncate">
                RPC temporarily unavailable
              </div>
            ) : (
              <div className="text-xs font-mono font-bold tabular-nums text-[var(--text-primary)]">
                {liveBalances.solana.balance} SOL
              </div>
            )}
          </div>
        )}

        {liveBalances?.bitcoin && (
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-md p-2.5 flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[var(--text-primary)]">Bitcoin (bc1q)</span>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">BTC</span>
            </div>
            {liveBalances.bitcoin.error ? (
              <div className="text-[10px] text-[var(--warning)] truncate">
                API temporarily unavailable
              </div>
            ) : (
              <>
                <div className="text-xs font-mono font-bold tabular-nums text-[var(--text-primary)]">
                  {liveBalances.bitcoin.balance} BTC
                </div>
                {Number(liveBalances.bitcoin.unconfirmedBtc) !== 0 && (
                  <div className="text-[10px] font-mono text-[var(--text-muted)]">
                    Pending: {liveBalances.bitcoin.unconfirmedBtc} BTC
                  </div>
                )}
              </>
            )}
          </div>
        )}
        {liveBalances?.tron && (
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-md p-2.5 flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[var(--text-primary)]">TRON Mainnet</span>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">TRX</span>
            </div>
            {liveBalances.tron.error ? (
              <div className="text-[10px] text-[var(--warning)] truncate" title={liveBalances.tron.error}>
                API temporarily unavailable
              </div>
            ) : (
              <>
                <div className="text-xs font-mono font-bold tabular-nums text-[var(--text-primary)]">
                  {liveBalances.tron.balance} TRX
                </div>
                <div className="text-[10px] font-mono text-[var(--text-muted)]">
                  USDT (TRC-20) {liveBalances.tron.usdtBalance}
                </div>
              </>
            )}
          </div>
        )}

        {liveBalances?.sui && (
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-md p-2.5 flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[var(--text-primary)]">Sui Mainnet</span>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">SUI</span>
            </div>
            {liveBalances.sui.error ? (
              <div className="text-[10px] text-[var(--warning)] truncate" title={liveBalances.sui.error}>
                GraphQL temporarily unavailable
              </div>
            ) : (
              <div className="text-xs font-mono font-bold tabular-nums text-[var(--text-primary)]">
                {liveBalances.sui.balance} SUI
              </div>
            )}
          </div>
        )}

        {liveBalances?.xrp && (
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-md p-2.5 flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[var(--text-primary)]">XRP Ledger</span>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">XRP</span>
            </div>
            {liveBalances.xrp.error ? (
              <div className="text-[10px] text-[var(--warning)] truncate" title={liveBalances.xrp.error}>
                RPC temporarily unavailable
              </div>
            ) : (
              <div className="text-xs font-mono font-bold tabular-nums text-[var(--text-primary)]">
                {liveBalances.xrp.balance} XRP
              </div>
            )}
          </div>
        )}
      </div>

      {/* Real Client-Signed On-Chain Send Form */}
      {isSprintWallet && hasUnlockedKeys && sendOpen && (
        <form
          onSubmit={handleBroadcastSubmit}
          className="bg-[var(--bg-surface)] border border-[var(--accent)]/40 rounded-md p-3.5 flex flex-col gap-3"
        >
          <div className="text-xs font-bold text-[var(--text-primary)]">
            Send Live Mainnet Transaction (Signed Locally in Browser)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1 text-[11px] text-[var(--text-secondary)]">
              <span>Network</span>
              <select
                value={sendNetwork}
                onChange={(e) => {
                  const next = e.target.value as LiveSendNetworkId;
                  setSendNetwork(next);
                  setSendAsset('NATIVE');
                }}
                className="px-2.5 py-2 text-xs bg-[var(--bg-canvas)] border border-[var(--border-strong)] rounded-md text-[var(--text-primary)]"
              >
                {NETWORK_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[var(--text-secondary)]">
              <span>Asset</span>
              <select
                value={sendAsset}
                onChange={(e) => setSendAsset(e.target.value as LiveSendAsset)}
                className="px-2.5 py-2 text-xs bg-[var(--bg-canvas)] border border-[var(--border-strong)] rounded-md text-[var(--text-primary)]"
              >
                <option value="NATIVE">{selectedNetCfg.nativeSymbol} (Native)</option>
                {selectedNetCfg.supportsUsdt && (
                  <option value="USDT">
                    {sendNetwork === 'tron' ? 'USDT (TRC-20)' : 'USDT (ERC-20 / BEP-20)'}
                  </option>
                )}
                {selectedNetCfg.supportsUsdc && <option value="USDC">USDC (ERC-20 / BEP-20)</option>}
              </select>
            </label>
          </div>

          {missingLegacyChainKey && (
            <div className="text-[11px] text-[var(--warning)] bg-[var(--warning)]/10 border border-[var(--warning)]/30 rounded px-2.5 py-2">
              This wallet was unlocked before {selectedNetCfg.label} support was added. Re-import your seed phrase locally to enable {selectedNetCfg.nativeSymbol} receiving and sending.
            </div>
          )}

          <label className="flex flex-col gap-1 text-[11px] text-[var(--text-secondary)]">
            <span>Recipient Address</span>
            <input
              type="text"
              value={sendTo}
              onChange={(e) => setSendTo(e.target.value)}
              placeholder={
                sendNetwork === 'bitcoin'
                  ? 'bc1q... / 1... / 3...'
                  : sendNetwork === 'solana'
                  ? 'Solana Base58 address'
                  : sendNetwork === 'tron'
                  ? 'T... (TRON Base58 address)'
                  : sendNetwork === 'sui'
                  ? '0x... (66-char Sui address)'
                  : sendNetwork === 'xrp'
                  ? 'r... (XRP classic address)'
                  : '0x...'
              }
              required
              className="px-3 py-2 text-xs font-mono bg-[var(--bg-canvas)] border border-[var(--border-strong)] rounded-md text-[var(--text-primary)]"
            />
          </label>

          <label className="flex flex-col gap-1 text-[11px] text-[var(--text-secondary)]">
            <span>Amount ({sendAsset === 'NATIVE' ? selectedNetCfg.nativeSymbol : sendAsset})</span>
            <input
              type="number"
              step="any"
              min="0"
              value={sendAmount}
              onChange={(e) => setSendAmount(e.target.value)}
              placeholder="0.001"
              required
              className="px-3 py-2 text-xs font-mono bg-[var(--bg-canvas)] border border-[var(--border-strong)] rounded-md text-[var(--text-primary)]"
            />
          </label>

          {hasChainTreasury && feePreview && treasuryConfig && (treasuryConfig.feeActive || feePreview.feeNgn > 0) && (
            <div className="text-[11px] text-[var(--text-secondary)] font-mono flex items-center justify-between gap-2 px-1">
              <span>Service Fee:</span>
              <span className="text-[var(--text-primary)]">
                {feePreview.feeNgn <= 0
                  ? 'Calculated on confirm'
                  : feePreview.activeForDust
                  ? `₦${feePreview.feeNgn.toLocaleString()} (≈ ${feePreview.amountStr} ${feePreview.symbol})`
                  : '₦0 (below dust minimum)'}
              </span>
            </div>
          )}

          <button
            type="submit"
            disabled={sendBusy}
            className="w-full py-2 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-fg)] rounded-md transition-colors cursor-pointer"
          >
            {sendBusy ? 'Signing & Broadcasting...' : 'Sign Locally & Broadcast to Mainnet'}
          </button>

          {lastBroadcast && (
            <div
              className={`text-[11px] rounded p-2.5 border ${
                lastBroadcast.ok
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--text-primary)]'
                  : 'bg-[var(--sell)]/10 border-[var(--sell)]/40 text-[var(--text-primary)]'
              }`}
            >
              <div>{lastBroadcast.message}</div>
              {lastBroadcast.explorerUrl && (
                <a
                  href={lastBroadcast.explorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 mt-1 text-[var(--accent)] font-semibold hover:underline"
                >
                  <span>View on Block Explorer</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}
        </form>
      )}
    </div>
  );
};
