export type AppView = 'home' | 'quick' | 'trade' | 'p2p' | 'markets' | 'wallet' | 'browser';

export type FiatCurrencyCode = 'NGN' | 'USD' | 'GHS' | 'KES' | 'GBP' | 'EUR';

export interface FiatCurrencyConfig {
  code: FiatCurrencyCode;
  symbol: string;
  name: string;
  ratePerUSD: number;
  decimals: number;
  paymentRails: string[];
  accountPlaceholder: string;
}

export type MarketMode = 'spot' | 'perpetual';

export type Timeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

export type CryptoSymbol = 'BTC' | 'ETH' | 'SOL' | 'BNB' | 'XRP' | 'TRX' | 'USDT' | 'USDC';

export interface MarketPair {
  symbol: string; // e.g. 'BTCUSDT'
  displayPair: string; // e.g. 'BTC/USDT'
  base: CryptoSymbol;
  quote: 'USDT';
  name: string;
  category: 'Layer 1' | 'Ecosystem' | 'Payments';
  price: number;
  prevPrice: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume24h: number; // in quote USDT
  fundingRate: number; // percentage, e.g. 0.0102
  priceDecimals: number;
  qtyDecimals: number;
  sparkline: number[];
}

export interface CandlePoint {
  time: number; // unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface OrderBookLevel {
  price: number;
  quantity: number;
  total: number;
}

export interface MarketTrade {
  id: string;
  price: number;
  quantity: number;
  time: number;
  isBuyerMaker: boolean; // true = sell pressure, false = buy pressure
}

export type OrderSide = 'buy' | 'sell';
export type OrderType = 'limit' | 'market' | 'conditional';

export interface ExchangeOrder {
  id: string;
  pair: string;
  base: CryptoSymbol;
  mode: MarketMode;
  side: OrderSide;
  type: OrderType;
  price: number;
  triggerPrice?: number;
  quantity: number;
  filledQuantity: number;
  leverage?: number;
  marginMode?: 'Cross' | 'Isolated';
  takeProfit?: number;
  stopLoss?: number;
  status: 'open' | 'filled' | 'cancelled';
  createdAt: number;
}

export interface PerpetualPosition {
  id: string;
  pair: string;
  base: CryptoSymbol;
  side: 'long' | 'short';
  size: number; // base units
  entryPrice: number;
  leverage: number;
  marginMode: 'Cross' | 'Isolated';
  marginUsed: number; // USDT
  liquidationPrice: number;
  takeProfit?: number;
  stopLoss?: number;
  openedAt: number;
}

export interface ExecutedTrade {
  id: string;
  pair: string;
  mode: MarketMode;
  side: OrderSide;
  price: number;
  quantity: number;
  total: number;
  fee: number;
  timestamp: number;
}

export type NigerianPaymentMethod =
  | 'Opay'
  | 'PalmPay'
  | 'Kuda Bank'
  | 'Moniepoint'
  | 'GTBank'
  | 'Access Bank'
  | 'Zenith Bank';

export type P2PCryptoAsset = 'USDT' | 'BTC' | 'ETH' | 'USDC';

export type P2PSettlementNetwork =
  | 'ethereum'
  | 'base'
  | 'bsc'
  | 'arbitrum'
  | 'polygon'
  | 'optimism'
  | 'solana'
  | 'bitcoin';

export interface P2POffer {
  id: string;
  ownerUid: string;
  merchantName: string;
  advertiserHandle?: string;
  advertiserEvmAddress: string;
  advertiserSolAddress: string;
  advertiserBtcAddress: string;
  verified: boolean;
  ordersCount: number;
  completionRate: number;
  avgReleaseMins: number;
  side: 'buy' | 'sell'; // from taker's perspective: 'buy' means taker buys crypto from advertiser
  asset: P2PCryptoAsset;
  network: P2PSettlementNetwork;
  priceNGN: number;
  availableCrypto: number;
  minNGN: number;
  maxNGN: number;
  paymentMethods: NigerianPaymentMethod[];
  bankAccount: {
    bankName: NigerianPaymentMethod;
    accountNumber: string;
    accountHolder: string;
  };
  terms: string;
  status: 'active' | 'paused' | 'closed';
  createdAt: number;
  isUserAd?: boolean;
}

export interface P2PChatMessage {
  id: string;
  orderId: string;
  senderUid: string;
  senderName: string;
  sender: 'buyer' | 'seller' | 'system';
  text: string;
  txHash?: string;
  explorerUrl?: string;
  timestamp: number;
}

export interface P2POrder {
  id: string;
  offerId: string;
  offerOwnerUid: string;
  takerUid: string;
  buyerUid: string;
  sellerUid: string;
  buyerName: string;
  sellerName: string;
  merchantName: string;
  buyerWalletAddress: string;
  sellerWalletAddress: string;
  side: 'buy' | 'sell'; // from taker's perspective
  asset: P2PCryptoAsset;
  network: P2PSettlementNetwork;
  fiatNGN: number;
  cryptoAmount: number;
  unitPriceNGN: number;
  paymentMethod: NigerianPaymentMethod;
  bankAccount: {
    bankName: NigerianPaymentMethod;
    accountNumber: string;
    accountHolder: string;
  };
  status: 'awaiting_payment' | 'paid_verifying' | 'completed' | 'cancelled';
  txHash?: string;
  explorerUrl?: string;
  createdAt: number;
  expiresAt: number;
  messages: P2PChatMessage[];
}

export interface WalletBalance {
  symbol: CryptoSymbol;
  name: string;
  funding: number; // P2P + Deposit/Withdraw balance
  trading: number; // Unified Spot/Derivatives balance
  locked: number; // In open orders or Smart Vault lock
}

export interface WalletTransaction {
  id: string;
  type:
    | 'deposit'
    | 'withdraw'
    | 'transfer'
    | 'p2p_buy'
    | 'p2p_sell'
    | 'fiat_deposit'
    | 'fiat_sell'
    | 'convert';
  asset: CryptoSymbol;
  amount: number;
  network?: string;
  address?: string;
  txHash?: string;
  explorerUrl?: string;
  note: string;
  status: 'Completed' | 'Processing' | 'Pending Payment';
  timestamp: number;
}

export interface ConversionRecord {
  id: string;
  fromAsset: CryptoSymbol;
  toAsset: CryptoSymbol;
  fromAmount: number;
  toAmount: number;
  usdValue: number;
  ngnEquivalent: number;
  fiatCode: FiatCurrencyCode;
  fiatEquivalent: number;
  unitPriceUSD: number;
  timestamp: number;
}

export type WalletProviderId =
  | 'sprint'
  | 'metamask'
  | 'phantom'
  | 'solflare'
  | 'robinhood'
  | 'coinbase'
  | 'trust';

export type KycLevel = 'Unverified' | 'Lv. 1 Standard' | 'Lv. 2 Advanced';

export interface KycSubmission {
  fullName: string;
  country: string;
  documentType: 'Passport' | 'National ID' | 'Drivers License';
  documentNumberLast4: string;
  dateOfBirth: string;
  submittedAt: number;
  addressLine?: string;
  city?: string;
  proofOfAddressType?: 'Utility Bill' | 'Bank Statement';
}

export interface UserProfile {
  displayName: string;
  handle: string;
  uid: string;
  email: string;
  kycLevel: KycLevel;
  kycSubmission?: KycSubmission;
  vipTier: string;
  joinedDate: string;
}

export type EvmNetworkId =
  | 'ethereum'
  | 'base'
  | 'robinhood'
  | 'avalanche'
  | 'bsc'
  | 'arbitrum'
  | 'polygon'
  | 'optimism';

export type BtcAddressFormat = 'segwit_bc1q' | 'legacy_1';

export interface MultiChainAccounts {
  btcNativeSegwit: string; // bc1q... payment address only (no Taproot/NFT)
  btcLegacy: string; // 1... legacy payment address only
  solAddress: string; // Base58 Solana address
  evmAddress: string; // 0x... shared across ETH, Base, Robinhood, Avalanche, BNB, Arbitrum, Polygon, Optimism
  trxAddress?: string; // T... TRON mainnet address (m/44'/195'/0'/0/0)
  suiAddress?: string; // 0x... 64-hex Sui mainnet address (m/44'/784'/0'/0'/0')
  xrpAddress?: string; // r... XRP Ledger mainnet classic address (m/44'/144'/0'/0/0)
}

export interface MultiChainPrivateKeys {
  btcWif?: string;
  solSecret?: string;
  evmPrivateKey?: string;
  trxPrivateKey?: string; // 64-char hex secp256k1 private key
  suiSecret?: string; // suiprivkey1... Bech32 Ed25519 secret key
  xrpPrivateKey?: string; // 64-char hex secp256k1 private key
}

export interface ConnectedWeb3Wallet {
  address: string; // Primary display address (EVM or SOL depending on provider)
  providerId: WalletProviderId;
  providerName: string;
  walletType: 'created' | 'imported_seed' | 'imported_key' | 'external';
  chainId: string;
  chainName: string;
  activeEvmNetwork: EvmNetworkId;
  btcAddressFormat: BtcAddressFormat;
  accounts: MultiChainAccounts;
  seedPhrase?: string[]; // 12 or 24 words for self-custody wallets created/imported in-app
  privateKeys?: MultiChainPrivateKeys;
  nativeEthBalance: string;
  signatureVerified: boolean;
  signatureHash?: string;
  connectedAt: number;
}

export interface SecuritySettings {
  twoFactorEnabled: boolean;
  withdrawalWhitelistEnabled: boolean;
  antiPhishingCode: string;
  whitelistedAddresses: Array<{
    id: string;
    label: string;
    network: string;
    address: string;
  }>;
}

export type SupportTicketType = 'complaint' | 'live_call';

export type SupportTicketCategory =
  | 'P2P Dispute'
  | 'Deposit / Withdraw'
  | 'Paystack Payment'
  | 'Account / Security'
  | 'Live Callback';

export type SupportTicketWindow =
  | 'Immediate'
  | 'Within 1 hour'
  | 'Scheduled'
  | 'Written Ticket';

export type SupportTicketStatus = 'open' | 'in_review' | 'resolved';

export interface SupportTicketRecord {
  id: string;
  ownerUid: string;
  ownerName: string;
  ownerEmail: string;
  ticketType: SupportTicketType;
  category: SupportTicketCategory;
  referenceId: string;
  contactPhone: string;
  preferredWindow: SupportTicketWindow;
  subject: string;
  details: string;
  status: SupportTicketStatus;
  createdAt: number;
  updatedAt: number;
}

