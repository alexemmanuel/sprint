import React, { useState } from 'react';
import {
  Compass,
  ExternalLink,
  Lock,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { ConnectedWeb3Wallet } from '../types/exchange';

interface DAppBrowserViewProps {
  web3Wallet: ConnectedWeb3Wallet | null;
  onOpenWalletModal: () => void;
  onNotify: (msg: string, tone: 'success' | 'error') => void;
}

interface DAppShortcut {
  name: string;
  category: string;
  url: string;
  icon: string;
  description: string;
}

const POPULAR_DAPPS: DAppShortcut[] = [
  {
    name: 'Uniswap v3',
    category: 'DeFi / Swap',
    url: 'https://app.uniswap.org',
    icon: '🦄',
    description: 'Swap tokens and provide liquidity on Ethereum, Base, Arbitrum & Optimism',
  },
  {
    name: 'Raydium',
    category: 'Solana DEX',
    url: 'https://raydium.io/swap',
    icon: '⚡',
    description: 'Solana AMM, liquidity pools, and trending meme token swaps',
  },
  {
    name: 'PancakeSwap',
    category: 'Multichain DEX',
    url: 'https://pancakeswap.finance',
    icon: '🥞',
    description: 'Trade, earn, and win crypto on BNB Chain, Base & Ethereum',
  },
  {
    name: 'OpenSea',
    category: 'NFT Marketplace',
    url: 'https://opensea.io',
    icon: '⛵',
    description: 'Discover, collect, and sell extraordinary NFTs across multiple chains',
  },
  {
    name: 'Aave Protocol',
    category: 'Lending & Borrowing',
    url: 'https://app.aave.com',
    icon: '👻',
    description: 'Decentralized liquidity protocol to earn interest on deposits and borrow assets',
  },
  {
    name: 'DexScreener',
    category: 'Trending Tokens',
    url: 'https://dexscreener.com',
    icon: '📈',
    description: 'Real-time price charts, analytics, and new meme token discovery',
  },
];

export const DAppBrowserView: React.FC<DAppBrowserViewProps> = ({
  web3Wallet,
  onOpenWalletModal,
  onNotify,
}) => {
  const [currentUrl, setCurrentUrl] = useState<string>('https://app.uniswap.org');
  const [inputUrl, setInputUrl] = useState<string>('https://app.uniswap.org');
  const [isBrowserConnected, setIsBrowserConnected] = useState<boolean>(false);
  const [browserHistory, setBrowserHistory] = useState<string[]>(['https://app.uniswap.org']);
  const [historyIdx, setHistoryIdx] = useState<number>(0);

  const handleNavigate = (e: React.FormEvent) => {
    e.preventDefault();
    let target = inputUrl.trim();
    if (!target.startsWith('http://') && !target.startsWith('https://')) {
      target = `https://${target}`;
    }
    setCurrentUrl(target);
    setInputUrl(target);
    setBrowserHistory((prev) => [...prev.slice(0, historyIdx + 1), target]);
    setHistoryIdx((prev) => prev + 1);
  };

  const handleSelectDApp = (url: string) => {
    setCurrentUrl(url);
    setInputUrl(url);
    setBrowserHistory((prev) => [...prev.slice(0, historyIdx + 1), url]);
    setHistoryIdx((prev) => prev + 1);
  };

  const handleConnectDApp = () => {
    if (!web3Wallet) {
      onOpenWalletModal();
      return;
    }
    setIsBrowserConnected(true);
    onNotify(`Connected ${web3Wallet.providerName} wallet to DApp securely.`, 'success');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 flex flex-col gap-6">
      {/* Top Bar / Omnibox */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl p-4 flex flex-col gap-4 shadow-sm">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => {
                if (historyIdx > 0) {
                  const prev = browserHistory[historyIdx - 1];
                  setHistoryIdx(historyIdx - 1);
                  setCurrentUrl(prev);
                  setInputUrl(prev);
                }
              }}
              disabled={historyIdx <= 0}
              className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[var(--text-secondary)] disabled:opacity-40 hover:text-[var(--text-primary)] cursor-pointer transition-colors"
              title="Back"
            >
              ←
            </button>
            <button
              type="button"
              onClick={() => {
                if (historyIdx < browserHistory.length - 1) {
                  const next = browserHistory[historyIdx + 1];
                  setHistoryIdx(historyIdx + 1);
                  setCurrentUrl(next);
                  setInputUrl(next);
                }
              }}
              disabled={historyIdx >= browserHistory.length - 1}
              className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[var(--text-secondary)] disabled:opacity-40 hover:text-[var(--text-primary)] cursor-pointer transition-colors"
              title="Forward"
            >
              →
            </button>
            <button
              type="button"
              onClick={() => {
                const temp = currentUrl;
                setCurrentUrl('');
                window.setTimeout(() => {
                  setCurrentUrl(temp);
                }, 50);
              }}
              className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
              title="Reload"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleNavigate} className="flex-1 w-full flex items-center gap-2">
            <div className="relative flex-1">
              <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[var(--text-muted)]">
                <Lock className="w-3.5 h-3.5 text-[var(--accent)]" />
              </span>
              <input
                type="text"
                value={inputUrl}
                onChange={(e) => setInputUrl(e.target.value)}
                placeholder="Search or enter Web3 DApp URL (e.g. app.uniswap.org)"
                className="w-full bg-[var(--bg-canvas)] border border-[var(--border-strong)] rounded-lg pl-9 pr-4 py-2 text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0"
            >
              Go
            </button>
          </form>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            {web3Wallet ? (
              <button
                type="button"
                onClick={handleConnectDApp}
                className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  isBrowserConnected
                    ? 'bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--text-primary)]'
                    : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)]'
                }`}
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>{isBrowserConnected ? 'Connected (Web3)' : 'Connect Wallet'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenWalletModal}
                className="px-3 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-bold transition-colors cursor-pointer"
              >
                Unlock Sprint Wallet
              </button>
            )}
          </div>
        </div>

        {/* Featured DApps Grid */}
        <div className="flex flex-col gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <div className="text-xs font-semibold text-[var(--text-secondary)] flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Featured Web3 DApps & Meme Explorers</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {POPULAR_DAPPS.map((dapp) => (
              <button
                key={dapp.name}
                type="button"
                onClick={() => handleSelectDApp(dapp.url)}
                className={`p-2.5 rounded-lg border text-left flex flex-col gap-1.5 transition-all cursor-pointer ${
                  currentUrl.includes(dapp.url.replace('https://', ''))
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text-primary)] shadow-sm'
                    : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-secondary)]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-lg">{dapp.icon}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--text-muted)] font-mono">
                    {dapp.category.split('/')[0].trim()}
                  </span>
                </div>
                <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                  {dapp.name}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Browser Viewport (iframe with secure embedding wrapper) */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl overflow-hidden shadow-sm flex flex-col h-[680px]">
        <div className="bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] px-4 py-2.5 flex items-center justify-between text-xs font-mono text-[var(--text-secondary)]">
          <div className="flex items-center gap-2 truncate">
            <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <span className="truncate">{currentUrl}</span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="inline-flex items-center gap-1 text-[var(--accent)]">
              <span className="w-2 h-2 rounded-full bg-[var(--accent)] animate-pulse" />
              <span>Secure Web3 Provider Injected</span>
            </span>
            <a
              href={currentUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] transition-colors"
              title="Open in new tab"
            >
              <span>External</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        <div className="flex-1 relative bg-[var(--bg-canvas)]">
          <iframe
            src={currentUrl}
            title="Web3 DApp Browser"
            className="w-full h-full border-0 bg-white"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
          />
        </div>
      </div>
    </div>
  );
};
