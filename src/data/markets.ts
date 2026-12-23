import {
  CandlePoint,
  CryptoSymbol,
  FiatCurrencyCode,
  FiatCurrencyConfig,
  MarketPair,
  NigerianPaymentMethod,
  OrderBookLevel,
  P2PCryptoAsset,
  P2POffer,
  P2PSettlementNetwork,
  SecuritySettings,
  Timeframe,
  WalletBalance,
  WalletTransaction,
} from '../types/exchange';

export const USDT_TO_NGN_RATE = 1645;

export const MIN_USDT_FIAT_NGN = 1000;
export const MIN_CONVERT_BTC_NGN = 10000;
export const MIN_CONVERT_OTHER_NGN = 5000;
export const PLATFORM_FEE_NGN = 0;

export function calculatePaystackPassThrough(targetNgn: number): {
  paystackFeeNgn: number;
  totalNgn: number;
} {
  const targetKobo = Math.max(0, Math.round(targetNgn * 100));
  if (targetKobo === 0) return { paystackFeeNgn: 0, totalNgn: 0 };
  let grossKobo = Math.ceil(targetKobo / 0.985);
  if (grossKobo >= 250_000) {
    grossKobo = Math.ceil((targetKobo + 10_000) / 0.985);
    if (grossKobo - targetKobo > 200_000) {
      grossKobo = targetKobo + 200_000;
    }
  }
  const paystackFeeKobo = Math.max(0, grossKobo - targetKobo);
  return {
    paystackFeeNgn: Number((paystackFeeKobo / 100).toFixed(2)),
    totalNgn: Number((grossKobo / 100).toFixed(2)),
  };
}

export function calculateCryptoPlatformFeeNgn(
  amountNgn: number,
  quotedFee?: { feeNgn: number; feeUsd: number } | null
): {
  feeNgn: number;
  feeUsd: number;
  tierLabel: string;
} {
  if (!Number.isFinite(amountNgn) || amountNgn <= 0) {
    return { feeNgn: 0, feeUsd: 0, tierLabel: 'Service fee' };
  }
  if (
    quotedFee &&
    Number.isFinite(quotedFee.feeNgn) &&
    quotedFee.feeNgn >= 0 &&
    Number.isFinite(quotedFee.feeUsd) &&
    quotedFee.feeUsd >= 0
  ) {
    return {
      feeNgn: Math.round(quotedFee.feeNgn),
      feeUsd: quotedFee.feeUsd,
      tierLabel: 'Service fee',
    };
  }
  return { feeNgn: 0, feeUsd: 0, tierLabel: 'Service fee' };
}

export const FIAT_CURRENCY_LIST: FiatCurrencyCode[] = ['USD', 'NGN', 'GHS', 'KES', 'GBP', 'EUR'];

export const FIAT_CURRENCIES: Record<FiatCurrencyCode, FiatCurrencyConfig> = {
  NGN: {
    code: 'NGN',
    symbol: '₦',
    name: 'Nigerian Naira',
    ratePerUSD: USDT_TO_NGN_RATE,
    decimals: 0,
    paymentRails: ['Opay', 'PalmPay', 'Kuda Bank', 'Moniepoint', 'GTBank', 'Access Bank', 'Zenith Bank'],
    accountPlaceholder: '10-digit NUBAN or Opay/PalmPay phone (e.g. 8142093341)',
  },
  USD: {
    code: 'USD',
    symbol: '$',
    name: 'US Dollar',
    ratePerUSD: 1,
    decimals: 2,
    paymentRails: ['ACH Bank Transfer', 'Debit / Credit Card', 'Apple Pay', 'Wire Transfer'],
    accountPlaceholder: 'Routing & Account No. or Card ending (e.g. ACH-4829)',
  },
  GHS: {
    code: 'GHS',
    symbol: '₵',
    name: 'Ghanaian Cedi',
    ratePerUSD: 15.8,
    decimals: 2,
    paymentRails: ['MTN MoMo', 'Telecel Cash', 'GCB Bank', 'Ecobank Ghana'],
    accountPlaceholder: 'MoMo number or bank account (e.g. 0244123456)',
  },
  KES: {
    code: 'KES',
    symbol: 'KSh',
    name: 'Kenyan Shilling',
    ratePerUSD: 129.5,
    decimals: 0,
    paymentRails: ['M-Pesa', 'Airtel Money', 'Equity Bank', 'KCB Bank'],
    accountPlaceholder: 'M-Pesa number or bank account (e.g. 0712345678)',
  },
  GBP: {
    code: 'GBP',
    symbol: '£',
    name: 'British Pound',
    ratePerUSD: 0.79,
    decimals: 2,
    paymentRails: ['Faster Payments', 'Monzo', 'Revolut', 'Debit Card'],
    accountPlaceholder: 'Sort Code & Account No. (e.g. 04-00-04 / 12345678)',
  },
  EUR: {
    code: 'EUR',
    symbol: '€',
    name: 'Euro',
    ratePerUSD: 0.92,
    decimals: 2,
    paymentRails: ['SEPA Instant', 'Revolut', 'Wise', 'Debit Card'],
    accountPlaceholder: 'IBAN (e.g. DE89 3704 0044 0532 0130 00)',
  },
};

export const NIGERIAN_PAYMENT_METHODS: NigerianPaymentMethod[] = [
  'Opay',
  'PalmPay',
  'Kuda Bank',
  'Moniepoint',
  'GTBank',
  'Access Bank',
  'Zenith Bank',
];

export const INITIAL_MARKETS: MarketPair[] = [
  {
    symbol: 'BTCUSDT',
    displayPair: 'BTC/USDT',
    base: 'BTC',
    quote: 'USDT',
    name: 'Bitcoin',
    category: 'Layer 1',
    price: 96420.5,
    prevPrice: 96390.0,
    change24h: 2.84,
    high24h: 97280.0,
    low24h: 93610.0,
    volume24h: 2_845_120_400,
    fundingRate: 0.0104,
    priceDecimals: 2,
    qtyDecimals: 4,
    sparkline: [93800, 94150, 94600, 94320, 95100, 95480, 95910, 96250, 96010, 96420.5],
  },
  {
    symbol: 'ETHUSDT',
    displayPair: 'ETH/USDT',
    base: 'ETH',
    quote: 'USDT',
    name: 'Ethereum',
    category: 'Layer 1',
    price: 3418.75,
    prevPrice: 3416.2,
    change24h: 3.42,
    high24h: 3472.4,
    low24h: 3294.1,
    volume24h: 1_492_850_000,
    fundingRate: 0.0112,
    priceDecimals: 2,
    qtyDecimals: 4,
    sparkline: [3302, 3318, 3340, 3330, 3365, 3388, 3392, 3405, 3410, 3418.75],
  },
  {
    symbol: 'SOLUSDT',
    displayPair: 'SOL/USDT',
    base: 'SOL',
    quote: 'USDT',
    name: 'Solana',
    category: 'Layer 1',
    price: 238.64,
    prevPrice: 239.1,
    change24h: 5.18,
    high24h: 244.8,
    low24h: 225.4,
    volume24h: 894_320_000,
    fundingRate: 0.0145,
    priceDecimals: 2,
    qtyDecimals: 2,
    sparkline: [226, 228.5, 231, 229.8, 233.4, 236.2, 235.1, 237.8, 239.2, 238.64],
  },
  {
    symbol: 'BNBUSDT',
    displayPair: 'BNB/USDT',
    base: 'BNB',
    quote: 'USDT',
    name: 'BNB',
    category: 'Ecosystem',
    price: 654.3,
    prevPrice: 654.8,
    change24h: -0.64,
    high24h: 663.9,
    low24h: 648.2,
    volume24h: 412_640_000,
    fundingRate: 0.0085,
    priceDecimals: 2,
    qtyDecimals: 3,
    sparkline: [661, 660, 658.5, 659.2, 657.1, 656.4, 655.0, 653.8, 654.9, 654.3],
  },
  {
    symbol: 'XRPUSDT',
    displayPair: 'XRP/USDT',
    base: 'XRP',
    quote: 'USDT',
    name: 'Ripple',
    category: 'Payments',
    price: 1.4285,
    prevPrice: 1.4272,
    change24h: 4.61,
    high24h: 1.462,
    low24h: 1.351,
    volume24h: 628_900_000,
    fundingRate: 0.012,
    priceDecimals: 4,
    qtyDecimals: 1,
    sparkline: [1.36, 1.375, 1.382, 1.39, 1.384, 1.402, 1.415, 1.421, 1.419, 1.4285],
  },
  {
    symbol: 'TRXUSDT',
    displayPair: 'TRX/USDT',
    base: 'TRX',
    quote: 'USDT',
    name: 'TRON',
    category: 'Payments',
    price: 0.2054,
    prevPrice: 0.2056,
    change24h: -0.38,
    high24h: 0.2089,
    low24h: 0.2031,
    volume24h: 198_450_000,
    fundingRate: 0.0062,
    priceDecimals: 4,
    qtyDecimals: 0,
    sparkline: [0.207, 0.2068, 0.2061, 0.2059, 0.2065, 0.2058, 0.2052, 0.2049, 0.2057, 0.2054],
  },
];

export const INITIAL_BALANCES: WalletBalance[] = [
  { symbol: 'USDT', name: 'Tether USD', funding: 0, trading: 0, locked: 0 },
  { symbol: 'BTC', name: 'Bitcoin', funding: 0, trading: 0, locked: 0 },
  { symbol: 'ETH', name: 'Ethereum', funding: 0, trading: 0, locked: 0 },
  { symbol: 'SOL', name: 'Solana', funding: 0, trading: 0, locked: 0 },
  { symbol: 'BNB', name: 'BNB', funding: 0, trading: 0, locked: 0 },
  { symbol: 'USDC', name: 'USD Coin', funding: 0, trading: 0, locked: 0 },
  { symbol: 'XRP', name: 'Ripple', funding: 0, trading: 0, locked: 0 },
  { symbol: 'TRX', name: 'TRON', funding: 0, trading: 0, locked: 0 },
];

export const INITIAL_TRANSACTIONS: WalletTransaction[] = [];

export const INITIAL_SECURITY_SETTINGS: SecuritySettings = {
  twoFactorEnabled: false,
  withdrawalWhitelistEnabled: false,
  antiPhishingCode: '',
  whitelistedAddresses: [],
};

export const INITIAL_P2P_OFFERS: P2POffer[] = [];

export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
};

export function generateSyntheticCandles(
  currentPrice: number,
  timeframe: Timeframe,
  count = 140
): CandlePoint[] {
  const step = TIMEFRAME_SECONDS[timeframe];
  const nowSec = Math.floor(Date.now() / 1000);
  const alignedNow = Math.floor(nowSec / step) * step;

  const volatility =
    timeframe === '1m'
      ? 0.0014
      : timeframe === '5m'
      ? 0.0028
      : timeframe === '15m'
      ? 0.0045
      : timeframe === '1h'
      ? 0.008
      : timeframe === '4h'
      ? 0.015
      : 0.025;

  const prices: number[] = new Array(count + 1);
  prices[count] = currentPrice;

  let seed = Math.floor(currentPrice * 100) + step;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = count - 1; i >= 0; i--) {
    const delta = (rand() - 0.492) * volatility;
    prices[i] = Math.max(currentPrice * 0.4, prices[i + 1] / (1 + delta));
  }

  const candles: CandlePoint[] = [];
  for (let i = 0; i < count; i++) {
    const open = prices[i];
    const close = prices[i + 1];
    const wickUp = rand() * volatility * 0.65 * Math.max(open, close);
    const wickDown = rand() * volatility * 0.65 * Math.min(open, close);
    const high = Math.max(open, close) + wickUp;
    const low = Math.max(0.0001, Math.min(open, close) - wickDown);
    const volume = (0.4 + rand() * 2.4) * (currentPrice > 1000 ? 48 : 18500);
    candles.push({
      time: alignedNow - (count - 1 - i) * step,
      open,
      high,
      low,
      close,
      volume,
    });
  }
  return candles;
}

export function generateOrderBook(
  midPrice: number,
  priceDecimals: number,
  qtyDecimals: number,
  levels = 12
): { asks: OrderBookLevel[]; bids: OrderBookLevel[] } {
  const tick = Math.pow(10, -priceDecimals);
  const spreadStep = Math.max(tick, midPrice * 0.00012);
  const baseQty = midPrice > 10000 ? 0.35 : midPrice > 500 ? 4.5 : midPrice > 10 ? 42 : 4500;

  const asks: OrderBookLevel[] = [];
  let askCum = 0;
  for (let i = 1; i <= levels; i++) {
    const price = Number((midPrice + spreadStep * i * (0.85 + Math.random() * 0.35)).toFixed(priceDecimals));
    const quantity = Number((baseQty * (0.25 + Math.random() * 1.9)).toFixed(qtyDecimals));
    askCum += quantity;
    asks.push({ price, quantity, total: Number(askCum.toFixed(qtyDecimals)) });
  }
  asks.reverse();

  const bids: OrderBookLevel[] = [];
  let bidCum = 0;
  for (let i = 1; i <= levels; i++) {
    const price = Number(
      Math.max(tick, midPrice - spreadStep * i * (0.85 + Math.random() * 0.35)).toFixed(priceDecimals)
    );
    const quantity = Number((baseQty * (0.25 + Math.random() * 1.9)).toFixed(qtyDecimals));
    bidCum += quantity;
    bids.push({ price, quantity, total: Number(bidCum.toFixed(qtyDecimals)) });
  }

  return { asks, bids };
}

export function formatUSD(value: number, decimals = 2): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatNGN(value: number, decimals = 0): string {
  return `₦${value.toLocaleString('en-NG', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function fiatToUsd(fiatAmount: number, code: FiatCurrencyCode): number {
  const cfg = FIAT_CURRENCIES[code];
  return fiatAmount / cfg.ratePerUSD;
}

export function usdToFiat(usdAmount: number, code: FiatCurrencyCode): number {
  const cfg = FIAT_CURRENCIES[code];
  return usdAmount * cfg.ratePerUSD;
}

export function ngnToUsd(ngnAmount: number): number {
  return ngnAmount / USDT_TO_NGN_RATE;
}

export function ngnToFiat(ngnAmount: number, code: FiatCurrencyCode): number {
  if (code === 'NGN') return ngnAmount;
  return (ngnAmount / USDT_TO_NGN_RATE) * FIAT_CURRENCIES[code].ratePerUSD;
}

export function ceilToDecimals(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.ceil(value * factor - 1e-9) / factor;
}

export function getMinFiatAmount(ngnMinimum: number, code: FiatCurrencyCode): number {
  const cfg = FIAT_CURRENCIES[code];
  if (code === 'NGN') return ngnMinimum;
  return ceilToDecimals(ngnToFiat(ngnMinimum, code), cfg.decimals);
}

export function formatFiat(value: number, code: FiatCurrencyCode, customDecimals?: number): string {
  const cfg = FIAT_CURRENCIES[code];
  const dec = customDecimals ?? cfg.decimals;
  const formatted = value.toLocaleString('en-US', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });
  return code === 'KES' ? `${cfg.symbol} ${formatted}` : `${cfg.symbol}${formatted}`;
}

export function formatCompactVolume(value: number): string {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return value.toFixed(2);
}

// Never return fake placeholder addresses — callers must resolve exclusively from the user's connected self-custody wallet.
export function getDepositAddress(_asset: CryptoSymbol, _network: string): string {
  return '';
}

export interface NetworkOptionMeta {
  id: string;
  chainId:
    | P2PSettlementNetwork
    | 'robinhood'
    | 'avalanche'
    | 'tron'
    | 'sui'
    | 'xrp';
  sendAsset: 'NATIVE' | 'USDT' | 'USDC';
  label: string;
  feeLabel: string;
  mins: string;
}

export const P2P_NETWORK_LABELS: Record<P2PSettlementNetwork, string> = {
  ethereum: 'Ethereum Mainnet',
  base: 'Base',
  bsc: 'BNB Smart Chain',
  arbitrum: 'Arbitrum One',
  polygon: 'Polygon PoS',
  optimism: 'OP Mainnet',
  solana: 'Solana Mainnet',
  bitcoin: 'Bitcoin (bc1q)',
};

export const P2P_ASSET_NETWORKS: Record<
  P2PCryptoAsset,
  Array<{ id: P2PSettlementNetwork; label: string }>
> = {
  USDT: [
    { id: 'arbitrum', label: 'Arbitrum One (USDT)' },
    { id: 'bsc', label: 'BNB Smart Chain (USDT BEP20)' },
    { id: 'polygon', label: 'Polygon PoS (USDT)' },
    { id: 'optimism', label: 'OP Mainnet (USDT)' },
    { id: 'ethereum', label: 'Ethereum (USDT ERC20)' },
  ],
  USDC: [
    { id: 'base', label: 'Base (USDC)' },
    { id: 'arbitrum', label: 'Arbitrum One (USDC)' },
    { id: 'bsc', label: 'BNB Smart Chain (USDC BEP20)' },
    { id: 'polygon', label: 'Polygon PoS (USDC)' },
    { id: 'optimism', label: 'OP Mainnet (USDC)' },
    { id: 'ethereum', label: 'Ethereum (USDC ERC20)' },
  ],
  ETH: [
    { id: 'base', label: 'Base (ETH)' },
    { id: 'arbitrum', label: 'Arbitrum One (ETH)' },
    { id: 'optimism', label: 'OP Mainnet (ETH)' },
    { id: 'ethereum', label: 'Ethereum Mainnet (ETH)' },
  ],
  BTC: [{ id: 'bitcoin', label: 'Bitcoin Native SegWit (bc1q)' }],
};

// Only real, live mainnet networks supported by self-custody BIP-39 derivation + live RPC broadcast
export const ASSET_NETWORKS: Record<CryptoSymbol, NetworkOptionMeta[]> = {
  USDT: [
    { id: 'TRC20', chainId: 'tron', sendAsset: 'USDT', label: 'TRON (TRC20)', feeLabel: 'TRX energy/bandwidth', mins: '~30 secs' },
    { id: 'ARBITRUM', chainId: 'arbitrum', sendAsset: 'USDT', label: 'Arbitrum One (USDT)', feeLabel: 'ETH gas (~$0.05)', mins: '~15 secs' },
    { id: 'BEP20', chainId: 'bsc', sendAsset: 'USDT', label: 'BNB Smart Chain (BEP20)', feeLabel: 'BNB gas (~$0.05)', mins: '~15 secs' },
    { id: 'AVAX', chainId: 'avalanche', sendAsset: 'USDT', label: 'Avalanche C-Chain (USDT)', feeLabel: 'AVAX gas (~$0.03)', mins: '~15 secs' },
    { id: 'POLYGON', chainId: 'polygon', sendAsset: 'USDT', label: 'Polygon PoS (USDT)', feeLabel: 'POL gas (~$0.01)', mins: '~15 secs' },
    { id: 'OPTIMISM', chainId: 'optimism', sendAsset: 'USDT', label: 'OP Mainnet (USDT)', feeLabel: 'ETH gas (~$0.05)', mins: '~15 secs' },
    { id: 'ERC20', chainId: 'ethereum', sendAsset: 'USDT', label: 'Ethereum (ERC20)', feeLabel: 'ETH gas (live)', mins: '~1 min' },
  ],
  USDC: [
    { id: 'BASE', chainId: 'base', sendAsset: 'USDC', label: 'Base (USDC)', feeLabel: 'ETH gas (~$0.02)', mins: '~15 secs' },
    { id: 'ARBITRUM', chainId: 'arbitrum', sendAsset: 'USDC', label: 'Arbitrum One (USDC)', feeLabel: 'ETH gas (~$0.05)', mins: '~15 secs' },
    { id: 'BEP20', chainId: 'bsc', sendAsset: 'USDC', label: 'BNB Smart Chain (BEP20)', feeLabel: 'BNB gas (~$0.05)', mins: '~15 secs' },
    { id: 'AVAX', chainId: 'avalanche', sendAsset: 'USDC', label: 'Avalanche C-Chain (USDC)', feeLabel: 'AVAX gas (~$0.03)', mins: '~15 secs' },
    { id: 'POLYGON', chainId: 'polygon', sendAsset: 'USDC', label: 'Polygon PoS (USDC)', feeLabel: 'POL gas (~$0.01)', mins: '~15 secs' },
    { id: 'OPTIMISM', chainId: 'optimism', sendAsset: 'USDC', label: 'OP Mainnet (USDC)', feeLabel: 'ETH gas (~$0.05)', mins: '~15 secs' },
    { id: 'ERC20', chainId: 'ethereum', sendAsset: 'USDC', label: 'Ethereum (ERC20)', feeLabel: 'ETH gas (live)', mins: '~1 min' },
  ],
  BTC: [
    { id: 'BTC_SEGWIT', chainId: 'bitcoin', sendAsset: 'NATIVE', label: 'Bitcoin Native SegWit (bc1q)', feeLabel: 'Mempool live sat/vB', mins: '~10 mins' },
  ],
  ETH: [
    { id: 'BASE', chainId: 'base', sendAsset: 'NATIVE', label: 'Base Network (ETH)', feeLabel: 'ETH gas (~$0.01)', mins: '~15 secs' },
    { id: 'ROBINHOOD', chainId: 'robinhood', sendAsset: 'NATIVE', label: 'Robinhood Chain (ETH · 4663)', feeLabel: 'ETH gas (live)', mins: '~10 secs' },
    { id: 'ARBITRUM', chainId: 'arbitrum', sendAsset: 'NATIVE', label: 'Arbitrum One (ETH)', feeLabel: 'ETH gas (~$0.03)', mins: '~15 secs' },
    { id: 'OPTIMISM', chainId: 'optimism', sendAsset: 'NATIVE', label: 'OP Mainnet (ETH)', feeLabel: 'ETH gas (~$0.03)', mins: '~15 secs' },
    { id: 'ERC20', chainId: 'ethereum', sendAsset: 'NATIVE', label: 'Ethereum Mainnet (ETH)', feeLabel: 'ETH gas (live)', mins: '~1 min' },
  ],
  SOL: [
    { id: 'SOL', chainId: 'solana', sendAsset: 'NATIVE', label: 'Solana Mainnet (SOL)', feeLabel: '0.000005 SOL', mins: '~5 secs' },
  ],
  BNB: [
    { id: 'BEP20', chainId: 'bsc', sendAsset: 'NATIVE', label: 'BNB Smart Chain (BNB)', feeLabel: 'BNB gas (~$0.03)', mins: '~15 secs' },
  ],
  XRP: [
    { id: 'XRP', chainId: 'xrp', sendAsset: 'NATIVE', label: 'XRP Ledger Mainnet (XRP)', feeLabel: '~0.000012 XRP', mins: '~5 secs' },
  ],
  TRX: [
    { id: 'TRON', chainId: 'tron', sendAsset: 'NATIVE', label: 'TRON Mainnet (TRX)', feeLabel: 'Bandwidth / ~1 TRX', mins: '~30 secs' },
  ],
};
