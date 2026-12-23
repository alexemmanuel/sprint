import { ConnectedWeb3Wallet, WalletProviderId } from '../types/exchange';

export interface Eip1193Like {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  isMetaMask?: boolean;
  isCoinbaseWallet?: boolean;
  isTrust?: boolean;
  isTrustWallet?: boolean;
  isPhantom?: boolean;
  isRobinhood?: boolean;
  isSprint?: boolean;
  providers?: Eip1193Like[];
}

export interface SolanaProviderLike {
  isPhantom?: boolean;
  isSolflare?: boolean;
  isSprint?: boolean;
  connect: () => Promise<{ publicKey?: { toString: () => string } } | void>;
  publicKey?: { toString: () => string };
}

export interface Eip6963AnnouncedProvider {
  info: {
    uuid: string;
    name: string;
    rdns: string;
    icon?: string;
  };
  provider: Eip1193Like;
}

declare global {
  interface Window {
    ethereum?: Eip1193Like;
    phantom?: {
      solana?: SolanaProviderLike;
      ethereum?: Eip1193Like;
    };
    solana?: SolanaProviderLike;
    solflare?: SolanaProviderLike;
    trustwallet?: Eip1193Like;
    sprint?: {
      isSprint?: boolean;
      ethereum?: Eip1193Like;
      solana?: SolanaProviderLike;
      connect?: () => Promise<{ evmAddress?: string; solAddress?: string; btcNativeSegwit?: string }>;
    };
    sprintWallet?: {
      isSprint?: boolean;
      connect?: () => Promise<{ evmAddress?: string; solAddress?: string; btcNativeSegwit?: string }>;
    };
  }
}

export const INSTALLED_SPRINT_VAULT_KEY = 'sprint_app_wallet_installed_v1';

export interface DetectedWalletOption {
  id: WalletProviderId;
  name: string;
  chainsLabel: string;
  description: string;
  installed: boolean;
  installSource: 'extension' | 'local_app' | 'none';
  featured?: boolean;
}

export function loadInstalledSprintWallet(): ConnectedWeb3Wallet | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(INSTALLED_SPRINT_VAULT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ConnectedWeb3Wallet;
    if (
      parsed &&
      parsed.accounts &&
      (parsed.accounts.evmAddress ||
        parsed.accounts.solAddress ||
        parsed.accounts.btcNativeSegwit ||
        parsed.accounts.btcLegacy)
    ) {
      const { seedPhrase: _s, privateKeys: _k, ...publicWallet } = parsed;
      if (publicWallet.providerId === 'sprint' && publicWallet.providerName !== 'Sprint Wallet') {
        return { ...publicWallet, providerName: 'Sprint Wallet' };
      }
      return publicWallet;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveInstalledSprintWallet(wallet: ConnectedWeb3Wallet | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!wallet) {
      window.localStorage.removeItem(INSTALLED_SPRINT_VAULT_KEY);
      return;
    }
    const { seedPhrase: _s, privateKeys: _k, ...publicWallet } = wallet;
    window.localStorage.setItem(INSTALLED_SPRINT_VAULT_KEY, JSON.stringify(publicWallet));
  } catch {
    // ignore quota errors
  }
}

/** Discover EIP-6963 browser extensions + injected window providers + Sprint Wallet */
export function detectWalletProviders(eip6963List: Eip6963AnnouncedProvider[]): DetectedWalletOption[] {
  const isBrowser = typeof window !== 'undefined';
  const eth = isBrowser ? window.ethereum : undefined;
  const subProviders: Eip1193Like[] = eth?.providers?.length ? eth.providers : eth ? [eth] : [];

  const hasRdns = (needle: string) =>
    eip6963List.some(
      (p) =>
        p.info.rdns.toLowerCase().includes(needle) || p.info.name.toLowerCase().includes(needle)
    );

  const hasSprintExtension =
    isBrowser &&
    Boolean(window.sprint || window.sprintWallet || eth?.isSprint || hasRdns('sprint'));
  const hasSprintLocal = Boolean(loadInstalledSprintWallet());

  const hasMetaMask =
    isBrowser &&
    (hasRdns('metamask') ||
      subProviders.some((p) => p.isMetaMask && !p.isPhantom && !p.isRobinhood));

  const hasPhantom =
    isBrowser &&
    Boolean(
      window.phantom?.solana?.isPhantom ||
        window.solana?.isPhantom ||
        window.phantom?.ethereum ||
        hasRdns('phantom')
    );

  const hasSolflare =
    isBrowser && Boolean(window.solflare?.isSolflare || hasRdns('solflare'));

  const hasRobinhood =
    isBrowser &&
    Boolean(subProviders.some((p) => p.isRobinhood) || hasRdns('robinhood'));

  const hasCoinbase =
    isBrowser &&
    Boolean(subProviders.some((p) => p.isCoinbaseWallet) || hasRdns('coinbase'));

  const hasTrust =
    isBrowser &&
    Boolean(
      window.trustwallet ||
        subProviders.some((p) => p.isTrust || p.isTrustWallet) ||
        hasRdns('trust')
    );

  return [
    {
      id: 'sprint',
      name: 'Sprint Wallet',
      chainsLabel: 'BTC (bc1q / 1...) · SOL · ETH · Base · Robinhood EVM',
      description: hasSprintExtension
        ? 'Sprint browser extension detected on this device'
        : hasSprintLocal
        ? 'Sprint multi-chain self-custody wallet detected & ready'
        : 'Create or import your Sprint 12-word seed wallet',
      installed: hasSprintExtension || hasSprintLocal,
      installSource: hasSprintExtension ? 'extension' : hasSprintLocal ? 'local_app' : 'none',
      featured: true,
    },
    {
      id: 'metamask',
      name: 'MetaMask',
      chainsLabel: 'ETH · Base · Arbitrum · BNB · Polygon',
      description: 'Connect EVM accounts via MetaMask extension',
      installed: hasMetaMask,
      installSource: hasMetaMask ? 'extension' : 'none',
    },
    {
      id: 'phantom',
      name: 'Phantom',
      chainsLabel: 'SOL · ETH · Base · BTC (Payment)',
      description: 'Connect Solana & EVM accounts via Phantom',
      installed: hasPhantom,
      installSource: hasPhantom ? 'extension' : 'none',
    },
    {
      id: 'solflare',
      name: 'Solflare',
      chainsLabel: 'SOL (Solana Mainnet)',
      description: 'Connect Solana wallet via Solflare extension',
      installed: hasSolflare,
      installSource: hasSolflare ? 'extension' : 'none',
    },
    {
      id: 'robinhood',
      name: 'Robinhood Wallet',
      chainsLabel: 'ETH · Base · Robinhood EVM · Arbitrum',
      description: 'Connect Robinhood Wallet browser extension',
      installed: hasRobinhood,
      installSource: hasRobinhood ? 'extension' : 'none',
    },
    {
      id: 'coinbase',
      name: 'Coinbase Wallet',
      chainsLabel: 'ETH · Base · SOL · EVM',
      description: 'Connect Coinbase Wallet / Smart Wallet',
      installed: hasCoinbase,
      installSource: hasCoinbase ? 'extension' : 'none',
    },
    {
      id: 'trust',
      name: 'Trust Wallet',
      chainsLabel: 'ETH · BNB · Base · SOL · BTC',
      description: 'Connect Trust Wallet browser extension',
      installed: hasTrust,
      installSource: hasTrust ? 'extension' : 'none',
    },
  ];
}

export function findEvmProviderForId(
  id: WalletProviderId,
  eip6963List: Eip6963AnnouncedProvider[]
): Eip1193Like | null {
  if (typeof window === 'undefined') return null;

  const byRdns = eip6963List.find(
    (p) =>
      p.info.rdns.toLowerCase().includes(id) || p.info.name.toLowerCase().includes(id)
  );
  if (byRdns) return byRdns.provider;

  const eth = window.ethereum;
  const subProviders: Eip1193Like[] = eth?.providers?.length ? eth.providers : eth ? [eth] : [];

  if (id === 'sprint') return window.sprint?.ethereum || subProviders.find((p) => p.isSprint) || null;
  if (id === 'metamask') return subProviders.find((p) => p.isMetaMask && !p.isPhantom) || null;
  if (id === 'phantom') return window.phantom?.ethereum || subProviders.find((p) => p.isPhantom) || null;
  if (id === 'robinhood') return subProviders.find((p) => p.isRobinhood) || null;
  if (id === 'coinbase') return subProviders.find((p) => p.isCoinbaseWallet) || null;
  if (id === 'trust') return window.trustwallet || subProviders.find((p) => p.isTrust || p.isTrustWallet) || null;
  return null;
}

export function findSolanaProviderForId(id: WalletProviderId): SolanaProviderLike | null {
  if (typeof window === 'undefined') return null;
  if (id === 'phantom') return window.phantom?.solana || (window.solana?.isPhantom ? window.solana : null);
  if (id === 'solflare') return window.solflare?.isSolflare ? window.solflare : null;
  if (id === 'sprint') return window.sprint?.solana || null;
  return null;
}
