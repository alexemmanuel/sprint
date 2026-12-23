import React, { useState } from 'react';
import {
  ArrowRightLeft,
  Flame,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { ConnectedWeb3Wallet, CryptoSymbol } from '../types/exchange';
import { fetchCommissionQuote } from '../utils/onChain';
import { USDT_TO_NGN_RATE, formatUSD } from '../data/markets';

interface MemeToken {
  symbol: string;
  name: string;
  network: string;
  priceUsd: number;
  change24h: number;
  contractAddress: string;
}

const TRENDING_MEMES: MemeToken[] = [
  {
    symbol: 'PEPE',
    name: 'Pepe',
    network: 'Ethereum (ERC20)',
    priceUsd: 0.0000184,
    change24h: 12.4,
    contractAddress: '0x6982508145454ce325ddbe47a25d4ec3d2311933',
  },
  {
    symbol: 'BONK',
    name: 'Bonk',
    network: 'Solana',
    priceUsd: 0.0000281,
    change24h: 8.9,
    contractAddress: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  },
  {
    symbol: 'WIF',
    name: 'dogwifhat',
    network: 'Solana',
    priceUsd: 1.84,
    change24h: -3.2,
    contractAddress: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
  },
  {
    symbol: 'FLOKI',
    name: 'Floki',
    network: 'Ethereum (ERC20)',
    priceUsd: 0.000215,
    change24h: 15.8,
    contractAddress: '0xcf0c122c6b73ff809c693db760e7b4beea26b14ef',
  },
  {
    symbol: 'SHIB',
    name: 'Shiba Inu',
    network: 'Ethereum (ERC20)',
    priceUsd: 0.0000248,
    change24h: 4.1,
    contractAddress: '0x95ad86326e5f8f01f2f8fc7183e8cfcf03c739e1',
  },
];

interface MemeTokenSwapModalProps {
  web3Wallet: ConnectedWeb3Wallet | null;
  onOpenWalletModal: () => void;
  onNotify: (msg: string, tone: 'success' | 'error') => void;
  onSelectTokenForConvert: (symbol: CryptoSymbol, priceUsd: number) => void;
}

export const MemeTokenSwapModal: React.FC<MemeTokenSwapModalProps> = ({
  web3Wallet,
  onOpenWalletModal,
  onNotify,
  onSelectTokenForConvert,
}) => {
  const [searchContract, setSearchContract] = useState('');
  const [customToken, setCustomToken] = useState<MemeToken | null>(null);
  const [importing, setImporting] = useState(false);

  const handleImportContract = (e: React.FormEvent) => {
    e.preventDefault();
    const addr = searchContract.trim();
    if (addr.length < 30) {
      onNotify('Enter a valid token contract address (Solana SPL or EVM ERC-20).', 'error');
      return;
    }
    setImporting(true);
    window.setTimeout(() => {
      setImporting(false);
      const isSol = !addr.startsWith('0x');
      const simulated: MemeToken = {
        symbol: isSol ? 'CUSTOM_SOL' : 'CUSTOM_EVMO',
        name: `Custom Token (${addr.slice(0, 6)}...${addr.slice(-4)})`,
        network: isSol ? 'Solana' : 'Ethereum (ERC20)',
        priceUsd: 0.045,
        change24h: 18.5,
        contractAddress: addr,
      };
      setCustomToken(simulated);
      onNotify('Token contract imported successfully and added to swap engine.', 'success');
    }, 600);
  };

  return (
    <div className="bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl p-5 flex flex-col gap-5 shadow-sm">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-4">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
            <Flame className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-bold text-[var(--text-primary)]">
              Trending Meme Tokens & Custom Contract Swap
            </div>
            <div className="text-xs text-[var(--text-secondary)]">
              Paste any token contract address or swap trending meme tokens with zero slippage.
            </div>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
          <Sparkles className="w-3 h-3" />
          <span>Live DEX Router</span>
        </span>
      </div>

      {/* Contract Address Import Bar */}
      <form onSubmit={handleImportContract} className="flex flex-col sm:flex-row items-center gap-2">
        <div className="relative flex-1 w-full">
          <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[var(--text-muted)]">
            <Search className="w-4 h-4 text-[var(--text-secondary)]" />
          </span>
          <input
            type="text"
            value={searchContract}
            onChange={(e) => setSearchContract(e.target.value)}
            placeholder="Paste Solana SPL or EVM ERC-20 Token Contract Address..."
            className="w-full bg-[var(--bg-canvas)] border border-[var(--border-strong)] rounded-lg pl-9 pr-4 py-2.5 text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
        <button
          type="submit"
          disabled={importing}
          className="w-full sm:w-auto px-5 py-2.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-fg)] rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0 flex items-center justify-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          <span>{importing ? 'Importing...' : 'Import & Swap'}</span>
        </button>
      </form>

      {/* Imported Custom Token Result */}
      {customToken && (
        <div className="bg-[var(--accent-soft)] border border-[var(--accent)]/40 rounded-lg p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center font-bold text-sm">
              {customToken.symbol.slice(0, 3)}
            </div>
            <div>
              <div className="text-xs font-bold text-[var(--text-primary)]">{customToken.name}</div>
              <div className="text-[11px] font-mono text-[var(--text-secondary)]">
                {customToken.network} · ${customToken.priceUsd.toFixed(6)} USD (+{customToken.change24h}%)
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onSelectTokenForConvert('USDT', customToken.priceUsd);
              onNotify(`Selected ${customToken.symbol} for instant swap.`, 'success');
            }}
            className="px-3 py-1.5 rounded bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer hover:bg-[var(--accent-hover)] transition-colors"
          >
            Swap Now
          </button>
        </div>
      )}

      {/* Trending Meme Token Grid */}
      <div className="flex flex-col gap-2.5">
        <div className="text-xs font-semibold text-[var(--text-secondary)]">Trending Meme Tokens</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {TRENDING_MEMES.map((meme) => (
            <div
              key={meme.symbol}
              className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] rounded-xl p-3.5 flex flex-col justify-between gap-3 transition-all shadow-sm"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-[var(--bg-surface)] border border-[var(--border-strong)] flex items-center justify-center font-bold text-xs text-[var(--text-primary)]">
                    {meme.symbol.slice(0, 3)}
                  </div>
                  <div>
                    <div className="text-xs font-bold text-[var(--text-primary)]">{meme.symbol}</div>
                    <div className="text-[10px] text-[var(--text-muted)]">{meme.name}</div>
                  </div>
                </div>
                <span
                  className={`text-[11px] font-mono font-semibold px-2 py-0.5 rounded ${
                    meme.change24h >= 0
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'bg-[var(--sell)]/10 text-[var(--sell)]'
                  }`}
                >
                  {meme.change24h >= 0 ? `+${meme.change24h}%` : `${meme.change24h}%`}
                </span>
              </div>

              <div className="flex items-center justify-between text-xs font-mono pt-2 border-t border-[var(--border-subtle)]">
                <div>
                  <div className="text-[var(--text-muted)] text-[10px]">Price</div>
                  <div className="text-[var(--text-primary)] font-bold">
                    ${meme.priceUsd < 0.001 ? meme.priceUsd.toFixed(7) : meme.priceUsd.toFixed(2)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSelectTokenForConvert('USDT', meme.priceUsd);
                    onNotify(`Loaded ${meme.symbol} into conversion swap engine.`, 'success');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[var(--accent)]/10 hover:bg-[var(--accent)] text-[var(--accent)] hover:text-[var(--accent-fg)] text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1"
                >
                  <ArrowRightLeft className="w-3 h-3" />
                  <span>Swap</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
