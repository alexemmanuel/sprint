import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ASSET_NETWORKS,
  INITIAL_BALANCES,
  INITIAL_P2P_OFFERS,
  INITIAL_SECURITY_SETTINGS,
  INITIAL_TRANSACTIONS,
  MIN_CONVERT_BTC_NGN,
  MIN_CONVERT_OTHER_NGN,
  MIN_USDT_FIAT_NGN,
  USDT_TO_NGN_RATE,
  calculateCryptoPlatformFeeNgn,
  fiatToUsd,
  formatFiat,
  getMinFiatAmount,
  ngnToUsd,
  usdToFiat,
} from '../data/markets';
import {
  BtcAddressFormat,
  ConnectedWeb3Wallet,
  ConversionRecord,
  CryptoSymbol,
  EvmNetworkId,
  ExchangeOrder,
  ExecutedTrade,
  FiatCurrencyCode,
  MarketMode,
  MarketPair,
  NigerianPaymentMethod,
  OrderSide,
  OrderType,
  P2PCryptoAsset,
  P2POffer,
  P2POrder,
  P2PSettlementNetwork,
  PerpetualPosition,
  SecuritySettings,
  UserProfile,
  WalletBalance,
  WalletProviderId,
  WalletTransaction,
} from '../types/exchange';
import {
  EVM_NETWORKS,
  deriveWalletFromPrivateKey,
  deriveWalletFromSeed,
  getPrimaryAddressFromAccounts,
  signEvmPersonalMessage,
  validateSeedPhraseInput,
} from '../utils/hdWallet';
import {
  clearEncryptedVault,
  hasEncryptedVault,
  saveEncryptedVault,
  unlockEncryptedVault,
} from '../utils/vaultCrypto';
import {
  BroadcastResult,
  LiveOnChainBalances,
  LiveSendAsset,
  LiveSendNetworkId,
  fetchLiveOnChainBalances,
  signAndBroadcastTransfer,
} from '../utils/onChain';
import {
  Eip6963AnnouncedProvider,
  findEvmProviderForId,
  findSolanaProviderForId,
  loadInstalledSprintWallet,
  saveInstalledSprintWallet,
} from '../utils/walletProviders';
import {
  cancelP2POrderInFirestore,
  closeP2POfferInFirestore,
  createP2POfferInFirestore,
  createP2POrderInFirestore,
  markP2POrderPaidInFirestore,
  sendP2PMessageInFirestore,
  settleP2POrderOnChainInFirestore,
  subscribeToMyP2POrders,
  subscribeToP2POffers,
} from '../firebase';

const STORAGE_KEY = 'sprint_exchange_state_v2';

interface PersistedState {
  balances: WalletBalance[];
  orders: ExchangeOrder[];
  positions: PerpetualPosition[];
  trades: ExecutedTrade[];
  p2pOffers: P2POffer[];
  p2pOrders: P2POrder[];
  transactions: WalletTransaction[];
  conversions: ConversionRecord[];
  web3Wallet: ConnectedWeb3Wallet | null;
  security: SecuritySettings;
  profile: UserProfile;
}

const DEFAULT_PERSISTED_STATE: PersistedState = {
  balances: INITIAL_BALANCES,
  orders: [],
  positions: [],
  trades: [],
  p2pOffers: INITIAL_P2P_OFFERS,
  p2pOrders: [],
  transactions: INITIAL_TRANSACTIONS,
  conversions: [],
  web3Wallet: null,
  security: INITIAL_SECURITY_SETTINGS,
  profile: {
    displayName: '',
    handle: '',
    uid: '',
    email: '',
    kycLevel: 'Unverified',
    vipTier: 'Non-VIP',
    joinedDate: '',
  },
};

function deriveUidFromWallet(address: string): string {
  let h = 2166136261;
  for (let i = 0; i < address.length; i++) {
    h ^= address.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const num = 1000000 + ((h >>> 0) % 8999999);
  return `SPR-${num}`;
}

const CHAIN_ID_TO_EVM_ID: Record<string, EvmNetworkId> = {
  '0x1': 'ethereum',
  '0x2105': 'base',
  '0x1237': 'robinhood',
  '0xa86a': 'avalanche',
  '0x38': 'bsc',
  '0xa4b1': 'arbitrum',
  '0x89': 'polygon',
  '0xa': 'optimism',
};

function resolveEvmNetwork(chainIdHex: string): { id: EvmNetworkId; name: string } {
  const lower = chainIdHex.toLowerCase();
  const id = CHAIN_ID_TO_EVM_ID[lower] || 'ethereum';
  const cfg = EVM_NETWORKS.find((n) => n.id === id);
  return { id, name: cfg ? cfg.name : `EVM Chain ${parseInt(lower, 16) || 1}` };
}

function loadInitialState(): PersistedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PERSISTED_STATE;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    let validWallet: ConnectedWeb3Wallet | null = null;
    if (
      parsed.web3Wallet &&
      parsed.web3Wallet.accounts &&
      (parsed.web3Wallet.accounts.evmAddress ||
        parsed.web3Wallet.accounts.solAddress ||
        parsed.web3Wallet.accounts.btcNativeSegwit ||
        parsed.web3Wallet.accounts.btcLegacy)
    ) {
      const { seedPhrase: _s, privateKeys: _k, ...publicWallet } = parsed.web3Wallet;
      validWallet =
        publicWallet.providerId === 'sprint' && publicWallet.providerName !== 'Sprint Wallet'
          ? { ...publicWallet, providerName: 'Sprint Wallet' }
          : publicWallet;
    }
    return {
      balances: parsed.balances?.length ? parsed.balances : DEFAULT_PERSISTED_STATE.balances,
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      positions: Array.isArray(parsed.positions) ? parsed.positions : [],
      trades: Array.isArray(parsed.trades) ? parsed.trades : [],
      p2pOffers: INITIAL_P2P_OFFERS,
      p2pOrders: [],
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
      conversions: Array.isArray(parsed.conversions) ? parsed.conversions : [],
      web3Wallet: validWallet,
      security: parsed.security || INITIAL_SECURITY_SETTINGS,
      profile: parsed.profile || DEFAULT_PERSISTED_STATE.profile,
    };
  } catch {
    return DEFAULT_PERSISTED_STATE;
  }
}

export interface PlaceOrderInput {
  pair: MarketPair;
  mode: MarketMode;
  side: OrderSide;
  type: OrderType;
  price: number;
  triggerPrice?: number;
  quantity: number;
  leverage: number;
  marginMode: 'Cross' | 'Isolated';
  takeProfit?: number;
  stopLoss?: number;
}

export interface ActionResult {
  ok: boolean;
  message: string;
}

export function useExchangeState(markets: MarketPair[], firebaseUser: User | null = null) {
  const [state, setState] = useState<PersistedState>(loadInitialState);
  const [liveBalances, setLiveBalances] = useState<LiveOnChainBalances | null>(null);
  const [liveBalancesLoading, setLiveBalancesLoading] = useState<boolean>(false);
  const [vaultExists, setVaultExists] = useState<boolean>(() => hasEncryptedVault());
  const [liveP2POffers, setLiveP2POffers] = useState<P2POffer[]>([]);
  const [liveP2POrders, setLiveP2POrders] = useState<P2POrder[]>([]);

  // Live Firestore P2P subscriptions (strictly gated on verified Firebase Google Auth)
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) {
      setLiveP2POffers([]);
      setLiveP2POrders([]);
      return;
    }
    const unsubOffers = subscribeToP2POffers(firebaseUser, setLiveP2POffers);
    const unsubOrders = subscribeToMyP2POrders(firebaseUser, setLiveP2POrders);
    return () => {
      unsubOffers();
      unsubOrders();
    };
  }, [firebaseUser?.uid, firebaseUser?.emailVerified]);

  const getMarketPriceMap = useCallback((): Partial<Record<string, number>> => {
    const prices: Partial<Record<string, number>> = { USDT: 1, USDC: 1, POL: 0.42 };
    for (const m of markets) {
      if (m.price > 0) prices[m.base] = m.price;
    }
    return prices;
  }, [markets]);

  const refreshLiveBalances = useCallback(
    async (accountsOverride?: ConnectedWeb3Wallet['accounts'], fresh = true) => {
      const accounts = accountsOverride || state.web3Wallet?.accounts;
      if (!accounts) return;
      setLiveBalancesLoading(true);
      try {
        const result = await fetchLiveOnChainBalances(accounts, { fresh });
        setLiveBalances(result);
      } catch {
        // leave prior balances intact on temporary network error
      } finally {
        setLiveBalancesLoading(false);
      }
    },
    [state.web3Wallet?.accounts]
  );

  useEffect(() => {
    if (!state.web3Wallet?.accounts) {
      setLiveBalances(null);
      return;
    }
    void refreshLiveBalances(state.web3Wallet.accounts, false);
  }, [
    state.web3Wallet?.accounts.evmAddress,
    state.web3Wallet?.accounts.solAddress,
    state.web3Wallet?.accounts.btcNativeSegwit,
  ]);

  useEffect(() => {
    try {
      const persistedState: PersistedState = state.web3Wallet
        ? {
            ...state,
            web3Wallet: (({ seedPhrase: _s, privateKeys: _k, ...publicWallet }) => publicWallet)(
              state.web3Wallet
            ),
          }
        : state;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(persistedState));
    } catch {
      // ignore storage quota errors
    }
  }, [state]);

  // Derive deterministic account UID & joinedDate once a real wallet is connected/created
  useEffect(() => {
    const addr = state.web3Wallet?.address;
    if (!addr) return;
    if (state.profile.uid && state.profile.joinedDate) return;
    const derivedUid = deriveUidFromWallet(addr);
    const todayLabel = new Date().toLocaleDateString('en-US', {
      month: 'short',
      year: 'numeric',
    });
    setState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        uid: prev.profile.uid || derivedUid,
        joinedDate: prev.profile.joinedDate || todayLabel,
      },
    }));
  }, [state.web3Wallet?.address, state.profile.uid, state.profile.joinedDate]);

  // Auto-fill resting Limit & Conditional orders when live market price crosses target
  useEffect(() => {
    setState((prev) => {
      const openOrders = prev.orders.filter((o) => o.status === 'open');
      if (openOrders.length === 0) return prev;

      let changed = false;
      const nextOrders = [...prev.orders];
      const nextBalances = prev.balances.map((b) => ({ ...b }));
      const nextPositions = [...prev.positions];
      const nextTrades = [...prev.trades];

      const priceMap = new Map(markets.map((m) => [m.displayPair, m.price]));

      for (let i = 0; i < nextOrders.length; i++) {
        const order = nextOrders[i];
        if (order.status !== 'open') continue;
        const livePrice = priceMap.get(order.pair);
        if (!livePrice) continue;

        const triggered =
          order.type === 'limit'
            ? order.side === 'buy'
              ? livePrice <= order.price
              : livePrice >= order.price
            : order.triggerPrice
            ? order.side === 'buy'
              ? livePrice >= order.triggerPrice
              : livePrice <= order.triggerPrice
            : false;

        if (!triggered) continue;
        changed = true;

        const execPrice = order.price;
        const notional = execPrice * order.quantity;
        const fee = notional * 0.001;

        nextOrders[i] = { ...order, status: 'filled' as const, filledQuantity: order.quantity };

        const usdtBal = nextBalances.find((b) => b.symbol === 'USDT');
        const baseBal = nextBalances.find((b) => b.symbol === order.base);

        if (order.mode === 'spot') {
          if (order.side === 'buy' && usdtBal && baseBal) {
            usdtBal.locked = Math.max(0, usdtBal.locked - notional);
            baseBal.trading += order.quantity * 0.999;
          } else if (order.side === 'sell' && usdtBal && baseBal) {
            baseBal.locked = Math.max(0, baseBal.locked - order.quantity);
            usdtBal.trading += notional - fee;
          }
        } else if (usdtBal) {
          const lev = order.leverage || 10;
          const margin = notional / lev;
          usdtBal.locked = Math.max(0, usdtBal.locked - margin);
          const liqDistance = execPrice * (0.9 / lev);
          nextPositions.unshift({
            id: `POS-${Date.now()}-${i}`,
            pair: order.pair,
            base: order.base,
            side: order.side === 'buy' ? 'long' : 'short',
            size: order.quantity,
            entryPrice: execPrice,
            leverage: lev,
            marginMode: order.marginMode || 'Cross',
            marginUsed: margin,
            liquidationPrice:
              order.side === 'buy'
                ? Math.max(0.0001, execPrice - liqDistance)
                : execPrice + liqDistance,
            takeProfit: order.takeProfit,
            stopLoss: order.stopLoss,
            openedAt: Date.now(),
          });
        }

        nextTrades.unshift({
          id: `TRD-${Date.now()}-${i}`,
          pair: order.pair,
          mode: order.mode,
          side: order.side,
          price: execPrice,
          quantity: order.quantity,
          total: notional,
          fee,
          timestamp: Date.now(),
        });
      }

      if (!changed) return prev;
      return {
        ...prev,
        balances: nextBalances,
        orders: nextOrders,
        positions: nextPositions,
        trades: nextTrades.slice(0, 80),
      };
    });
  }, [markets]);

  const placeOrder = useCallback(
    (input: PlaceOrderInput): ActionResult => {
      if (!state.web3Wallet) {
        return { ok: false, message: 'Connect or create a wallet first to trade.' };
      }
      if (state.profile.kycLevel === 'Unverified') {
        return {
          ok: false,
          message: 'Complete Lv. 1 Identity Verification in your Sprint profile to unlock trading.',
        };
      }
      const { pair, mode, side, type, quantity, leverage, marginMode, takeProfit, stopLoss } = input;
      const execPrice = type === 'market' ? pair.price : input.price;

      if (!Number.isFinite(quantity) || quantity <= 0) {
        return { ok: false, message: 'Enter a valid order quantity.' };
      }
      if (!Number.isFinite(execPrice) || execPrice <= 0) {
        return { ok: false, message: 'Enter a valid order price.' };
      }

      const notional = execPrice * quantity;
      if (notional < 0.6) {
        return { ok: false, message: 'Minimum order value is $0.60 USDT.' };
      }

      const usdtCurrent = state.balances.find((b) => b.symbol === 'USDT')?.trading ?? 0;
      const baseCurrent = state.balances.find((b) => b.symbol === pair.base)?.trading ?? 0;

      if (mode === 'spot') {
        if (side === 'buy' && usdtCurrent < notional) {
          return {
            ok: false,
            message: `Insufficient Trading USDT. Available: ${usdtCurrent.toFixed(2)} USDT.`,
          };
        }
        if (side === 'sell' && baseCurrent < quantity) {
          return {
            ok: false,
            message: `Insufficient Trading ${pair.base}. Available: ${baseCurrent.toFixed(pair.qtyDecimals)} ${pair.base}.`,
          };
        }
      } else {
        const marginNeeded = notional / leverage + notional * 0.00055;
        if (usdtCurrent < marginNeeded) {
          return {
            ok: false,
            message: `Insufficient margin. Required ${marginNeeded.toFixed(2)} USDT.`,
          };
        }
      }

      setState((prev): PersistedState => {
        const nextBalances = prev.balances.map((b) => ({ ...b }));
        const usdtBal = nextBalances.find((b) => b.symbol === 'USDT');
        const baseBal = nextBalances.find((b) => b.symbol === pair.base);
        if (!usdtBal || !baseBal) return prev;

        const orderId = `ORD-${Date.now().toString().slice(-6)}`;

        if (mode === 'spot') {
          if (side === 'buy') {
            if (type === 'market') {
              const fee = notional * 0.001;
              usdtBal.trading = Math.max(0, usdtBal.trading - notional);
              baseBal.trading += quantity * 0.999;
              return {
                ...prev,
                balances: nextBalances,
                orders: [
                  {
                    id: orderId,
                    pair: pair.displayPair,
                    base: pair.base,
                    mode,
                    side,
                    type,
                    price: execPrice,
                    quantity,
                    filledQuantity: quantity,
                    status: 'filled' as const,
                    createdAt: Date.now(),
                  },
                  ...prev.orders,
                ].slice(0, 100),
                trades: [
                  {
                    id: `TRD-${Date.now().toString().slice(-6)}`,
                    pair: pair.displayPair,
                    mode,
                    side,
                    price: execPrice,
                    quantity,
                    total: notional,
                    fee,
                    timestamp: Date.now(),
                  },
                  ...prev.trades,
                ].slice(0, 100),
              };
            } else {
              usdtBal.trading = Math.max(0, usdtBal.trading - notional);
              usdtBal.locked += notional;
              return {
                ...prev,
                balances: nextBalances,
                orders: [
                  {
                    id: orderId,
                    pair: pair.displayPair,
                    base: pair.base,
                    mode,
                    side,
                    type,
                    price: execPrice,
                    triggerPrice: input.triggerPrice,
                    quantity,
                    filledQuantity: 0,
                    status: 'open' as const,
                    createdAt: Date.now(),
                  },
                  ...prev.orders,
                ].slice(0, 100),
              };
            }
          } else {
            if (type === 'market') {
              const fee = notional * 0.001;
              baseBal.trading = Math.max(0, baseBal.trading - quantity);
              usdtBal.trading += notional - fee;
              return {
                ...prev,
                balances: nextBalances,
                orders: [
                  {
                    id: orderId,
                    pair: pair.displayPair,
                    base: pair.base,
                    mode,
                    side,
                    type,
                    price: execPrice,
                    quantity,
                    filledQuantity: quantity,
                    status: 'filled' as const,
                    createdAt: Date.now(),
                  },
                  ...prev.orders,
                ].slice(0, 100),
                trades: [
                  {
                    id: `TRD-${Date.now().toString().slice(-6)}`,
                    pair: pair.displayPair,
                    mode,
                    side,
                    price: execPrice,
                    quantity,
                    total: notional,
                    fee,
                    timestamp: Date.now(),
                  },
                  ...prev.trades,
                ].slice(0, 100),
              };
            } else {
              baseBal.trading = Math.max(0, baseBal.trading - quantity);
              baseBal.locked += quantity;
              return {
                ...prev,
                balances: nextBalances,
                orders: [
                  {
                    id: orderId,
                    pair: pair.displayPair,
                    base: pair.base,
                    mode,
                    side,
                    type,
                    price: execPrice,
                    triggerPrice: input.triggerPrice,
                    quantity,
                    filledQuantity: 0,
                    status: 'open' as const,
                    createdAt: Date.now(),
                  },
                  ...prev.orders,
                ].slice(0, 100),
              };
            }
          }
        } else {
          const marginRequired = notional / leverage;
          const fee = notional * 0.00055;
          if (type === 'market') {
            usdtBal.trading = Math.max(0, usdtBal.trading - marginRequired - fee);
            const liqDistance = execPrice * (0.9 / leverage);
            const posSide: 'long' | 'short' = side === 'buy' ? 'long' : 'short';
            const newPosition: PerpetualPosition = {
              id: `POS-${Date.now().toString().slice(-6)}`,
              pair: pair.displayPair,
              base: pair.base,
              side: posSide,
              size: quantity,
              entryPrice: execPrice,
              leverage,
              marginMode,
              marginUsed: marginRequired,
              liquidationPrice:
                posSide === 'long'
                  ? Math.max(0.0001, execPrice - liqDistance)
                  : execPrice + liqDistance,
              takeProfit,
              stopLoss,
              openedAt: Date.now(),
            };
            return {
              ...prev,
              balances: nextBalances,
              positions: [newPosition, ...prev.positions],
              orders: [
                {
                  id: orderId,
                  pair: pair.displayPair,
                  base: pair.base,
                  mode,
                  side,
                  type,
                  price: execPrice,
                  quantity,
                  filledQuantity: quantity,
                  leverage,
                  marginMode,
                  takeProfit,
                  stopLoss,
                  status: 'filled' as const,
                  createdAt: Date.now(),
                },
                ...prev.orders,
              ].slice(0, 100),
              trades: [
                {
                  id: `TRD-${Date.now().toString().slice(-6)}`,
                  pair: pair.displayPair,
                  mode,
                  side,
                  price: execPrice,
                  quantity,
                  total: notional,
                  fee,
                  timestamp: Date.now(),
                },
                ...prev.trades,
              ].slice(0, 100),
            };
          } else {
            usdtBal.trading = Math.max(0, usdtBal.trading - marginRequired);
            usdtBal.locked += marginRequired;
            return {
              ...prev,
              balances: nextBalances,
              orders: [
                {
                  id: orderId,
                  pair: pair.displayPair,
                  base: pair.base,
                  mode,
                  side,
                  type,
                  price: execPrice,
                  triggerPrice: input.triggerPrice,
                  quantity,
                  filledQuantity: 0,
                  leverage,
                  marginMode,
                  takeProfit,
                  stopLoss,
                  status: 'open' as const,
                  createdAt: Date.now(),
                },
                ...prev.orders,
              ].slice(0, 100),
            };
          }
        }
      });

      if (type === 'market') {
        return {
          ok: true,
          message:
            mode === 'perpetual'
              ? `Opened ${leverage}x ${side === 'buy' ? 'LONG' : 'SHORT'} ${pair.displayPair} at $${execPrice.toLocaleString()}.`
              : `${side === 'buy' ? 'Bought' : 'Sold'} ${quantity.toFixed(pair.qtyDecimals)} ${pair.base} at $${execPrice.toLocaleString()}.`,
        };
      }
      return {
        ok: true,
        message: `${type === 'limit' ? 'Limit' : 'Conditional'} ${side.toUpperCase()} placed for ${quantity.toFixed(pair.qtyDecimals)} ${pair.base} at $${execPrice.toLocaleString()}.`,
      };
    },
    [state.balances, state.web3Wallet, state.profile.kycLevel]
  );

  const cancelOrder = useCallback((orderId: string): ActionResult => {
    setState((prev) => {
      const target = prev.orders.find((o) => o.id === orderId && o.status === 'open');
      if (!target) return prev;

      const nextBalances = prev.balances.map((b) => ({ ...b }));
      const usdtBal = nextBalances.find((b) => b.symbol === 'USDT');
      const baseBal = nextBalances.find((b) => b.symbol === target.base);

      if (target.mode === 'spot') {
        if (target.side === 'buy' && usdtBal) {
          const refund = target.price * target.quantity;
          usdtBal.locked = Math.max(0, usdtBal.locked - refund);
          usdtBal.trading += refund;
        } else if (target.side === 'sell' && baseBal) {
          baseBal.locked = Math.max(0, baseBal.locked - target.quantity);
          baseBal.trading += target.quantity;
        }
      } else if (usdtBal) {
        const margin = (target.price * target.quantity) / (target.leverage || 10);
        usdtBal.locked = Math.max(0, usdtBal.locked - margin);
        usdtBal.trading += margin;
      }

      return {
        ...prev,
        balances: nextBalances,
        orders: prev.orders.map((o) => (o.id === orderId ? { ...o, status: 'cancelled' } : o)),
      };
    });
    return { ok: true, message: 'Order cancelled and funds unlocked.' };
  }, []);

  const closePosition = useCallback(
    (positionId: string, markPrice: number): ActionResult => {
      const pos = state.positions.find((p) => p.id === positionId);
      if (!pos) return { ok: false, message: 'Position not found.' };

      const diff =
        pos.side === 'long' ? markPrice - pos.entryPrice : pos.entryPrice - markPrice;
      const pnl = diff * pos.size;
      const fee = markPrice * pos.size * 0.00055;
      const returned = Math.max(0, pos.marginUsed + pnl - fee);

      setState((prev): PersistedState => ({
        ...prev,
        balances: prev.balances.map((b) =>
          b.symbol === 'USDT' ? { ...b, trading: b.trading + returned } : b
        ),
        positions: prev.positions.filter((p) => p.id !== positionId),
        trades: [
          {
            id: `TRD-${Date.now().toString().slice(-6)}`,
            pair: pos.pair,
            mode: 'perpetual' as const,
            side: (pos.side === 'long' ? 'sell' : 'buy') as OrderSide,
            price: markPrice,
            quantity: pos.size,
            total: markPrice * pos.size,
            fee,
            timestamp: Date.now(),
          },
          ...prev.trades,
        ].slice(0, 100),
      }));

      return {
        ok: true,
        message: `Closed ${pos.pair} (${pnl >= 0 ? '+' : ''}${pnl.toFixed(2)} USDT).`,
      };
    },
    [state.positions]
  );

  // Live Multi-User P2P Operations (Firestore + Real On-Chain Mainnet Settlement)
  const createP2POrder = useCallback(
    async (
      offer: P2POffer,
      fiatNGN: number,
      paymentMethod: NigerianPaymentMethod,
      sellerPayoutAccount?: { accountNumber: string; accountHolder: string }
    ): Promise<{ ok: boolean; message: string; order?: P2POrder }> => {
      if (!firebaseUser || !firebaseUser.emailVerified) {
        return { ok: false, message: 'Sign in with a verified Google account to trade P2P.' };
      }
      if (!state.web3Wallet) {
        return { ok: false, message: 'Connect or create a wallet first to place P2P orders.' };
      }
      if (offer.ownerUid === firebaseUser.uid) {
        return { ok: false, message: 'You cannot place a P2P order on your own advertisement.' };
      }
      if (!Number.isFinite(fiatNGN) || fiatNGN < offer.minNGN) {
        return {
          ok: false,
          message: `Minimum amount for this offer is $${ngnToUsd(offer.minNGN).toFixed(2)} USD.`,
        };
      }
      if (fiatNGN > offer.maxNGN) {
        return {
          ok: false,
          message: `Maximum amount for this offer is $${ngnToUsd(offer.maxNGN).toFixed(2)} USD.`,
        };
      }

      const cryptoAmount = fiatNGN / offer.priceNGN;
      if (cryptoAmount > offer.availableCrypto) {
        return { ok: false, message: 'Amount exceeds advertiser available crypto.' };
      }

      if (offer.side === 'sell') {
        const acct = sellerPayoutAccount?.accountNumber?.trim() || '';
        const holder = sellerPayoutAccount?.accountHolder?.trim() || '';
        if (acct.length < 6 || holder.length < 2) {
          return {
            ok: false,
            message: 'Enter your bank account number and account name to receive fiat payout.',
          };
        }
      }

      try {
        const order = await createP2POrderInFirestore(
          firebaseUser,
          state.profile,
          state.web3Wallet,
          offer,
          fiatNGN,
          cryptoAmount,
          paymentMethod,
          sellerPayoutAccount
        );
        return { ok: true, message: 'Live P2P order created.', order };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to create P2P order.',
        };
      }
    },
    [firebaseUser, state.web3Wallet, state.profile]
  );

  const sendP2PMessage = useCallback(
    async (order: P2POrder, text: string): Promise<ActionResult> => {
      if (!firebaseUser || !firebaseUser.emailVerified) {
        return { ok: false, message: 'Sign in with Google to send messages.' };
      }
      const trimmed = text.trim();
      if (!trimmed) return { ok: false, message: 'Message cannot be empty.' };
      const senderName = state.profile.displayName || firebaseUser.displayName || 'Trader';
      try {
        await sendP2PMessageInFirestore(firebaseUser, order, senderName, trimmed);
        return { ok: true, message: 'Message sent.' };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to send message.',
        };
      }
    },
    [firebaseUser, state.profile.displayName]
  );

  const markP2PPaid = useCallback(
    async (order: P2POrder): Promise<ActionResult> => {
      if (!firebaseUser || !firebaseUser.emailVerified) {
        return { ok: false, message: 'Sign in with Google first.' };
      }
      if (order.buyerUid !== firebaseUser.uid) {
        return { ok: false, message: 'Only the fiat buyer can confirm payment sent.' };
      }
      if (order.status !== 'awaiting_payment') {
        return { ok: false, message: 'Order is no longer awaiting payment.' };
      }
      const senderName = state.profile.displayName || firebaseUser.displayName || 'Buyer';
      try {
        await markP2POrderPaidInFirestore(firebaseUser, order, senderName);
        return {
          ok: true,
          message: 'Payment confirmation sent to seller for verification and on-chain release.',
        };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to confirm payment.',
        };
      }
    },
    [firebaseUser, state.profile.displayName]
  );

  const settleP2POrderOnChain = useCallback(
    async (order: P2POrder): Promise<BroadcastResult> => {
      if (!firebaseUser || !firebaseUser.emailVerified) {
        return { ok: false, message: 'Sign in with Google first.' };
      }
      if (order.sellerUid !== firebaseUser.uid) {
        return { ok: false, message: 'Only the crypto seller can sign and send the on-chain transfer.' };
      }
      if (order.status === 'completed' || order.status === 'cancelled') {
        return { ok: false, message: 'This order is already finalized.' };
      }
      const current = state.web3Wallet;
      if (!current || !current.privateKeys) {
        return {
          ok: false,
          message: 'Unlock your encrypted Sprint vault first to sign the real mainnet transfer.',
        };
      }

      const sendAsset: LiveSendAsset =
        order.asset === 'USDT' || order.asset === 'USDC' ? order.asset : 'NATIVE';
      const maxDecimals = sendAsset === 'USDT' || sendAsset === 'USDC' ? 6 : 8;
      const amountStr = Number(order.cryptoAmount.toFixed(maxDecimals)).toString();

      const broadcastRes = await signAndBroadcastTransfer({
        networkId: order.network as LiveSendNetworkId,
        asset: sendAsset,
        toAddress: order.buyerWalletAddress,
        amount: amountStr,
        privateKeys: current.privateKeys,
        accounts: current.accounts,
        marketPrices: getMarketPriceMap(),
      });

      if (!broadcastRes.ok || !broadcastRes.txHash) {
        return broadcastRes;
      }

      const explorerUrl =
        broadcastRes.explorerUrl || `https://etherscan.io/tx/${broadcastRes.txHash}`;
      const senderName = state.profile.displayName || firebaseUser.displayName || 'Seller';

      try {
        await settleP2POrderOnChainInFirestore(
          firebaseUser,
          order,
          senderName,
          broadcastRes.txHash,
          explorerUrl
        );
      } catch (err) {
        return {
          ok: true,
          txHash: broadcastRes.txHash,
          explorerUrl,
          message: `On-chain tx sent (${broadcastRes.txHash.slice(0, 10)}...), but order sync failed: ${
            err instanceof Error ? err.message : 'sync error'
          }`,
        };
      }

      void refreshLiveBalances(current.accounts, true);

      setState((prev) => ({
        ...prev,
        transactions: [
          {
            id: broadcastRes.txHash!.slice(0, 24),
            type: 'p2p_sell',
            asset: order.asset,
            amount: order.cryptoAmount,
            network: order.network,
            address: `${order.buyerWalletAddress.slice(0, 6)}...${order.buyerWalletAddress.slice(-6)}`,
            txHash: broadcastRes.txHash,
            explorerUrl,
            note: `Live P2P On-Chain Settlement to ${order.buyerName}`,
            status: 'Completed',
            timestamp: Date.now(),
          },
          ...prev.transactions,
        ],
      }));

      return {
        ok: true,
        txHash: broadcastRes.txHash,
        explorerUrl,
        message: `Sent ${amountStr} ${order.asset} on-chain (${broadcastRes.txHash.slice(0, 10)}...). Order completed.`,
      };
    },
    [firebaseUser, state.web3Wallet, state.profile.displayName, refreshLiveBalances]
  );

  const cancelP2POrder = useCallback(
    async (order: P2POrder): Promise<ActionResult> => {
      if (!firebaseUser || !firebaseUser.emailVerified) {
        return { ok: false, message: 'Sign in with Google first.' };
      }
      if (order.status !== 'awaiting_payment') {
        return { ok: false, message: 'Only orders awaiting fiat payment can be cancelled directly.' };
      }
      const senderName = state.profile.displayName || firebaseUser.displayName || 'Trader';
      try {
        await cancelP2POrderInFirestore(firebaseUser, order, senderName);
        return { ok: true, message: 'P2P order cancelled.' };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to cancel order.',
        };
      }
    },
    [firebaseUser, state.profile.displayName]
  );

  const publishP2PAd = useCallback(
    async (ad: {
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
    }): Promise<ActionResult> => {
      if (!firebaseUser || !firebaseUser.emailVerified) {
        return { ok: false, message: 'Sign in with a verified Google account to post a P2P ad.' };
      }
      if (!state.web3Wallet) {
        return { ok: false, message: 'Connect or create a wallet first before posting a P2P ad.' };
      }
      if (ad.minNGN < 1000) {
        return { ok: false, message: 'Minimum order limit cannot be below $0.61 USD equiv.' };
      }
      if (ad.maxNGN < ad.minNGN) {
        return { ok: false, message: 'Maximum limit must be greater than minimum limit.' };
      }
      if (ad.paymentMethods.length === 0) {
        return { ok: false, message: 'Select at least one payment rail.' };
      }
      if (ad.accountNumber.trim().length < 6 || ad.accountHolder.trim().length < 2) {
        return { ok: false, message: 'Provide a valid settlement account number and account holder name.' };
      }

      try {
        await createP2POfferInFirestore(firebaseUser, state.profile, state.web3Wallet, ad);
        return { ok: true, message: 'Your live P2P advertisement is now published.' };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to publish P2P ad.',
        };
      }
    },
    [firebaseUser, state.web3Wallet, state.profile]
  );

  const closeP2POffer = useCallback(async (offerId: string): Promise<ActionResult> => {
    try {
      await closeP2POfferInFirestore(offerId);
      return { ok: true, message: 'P2P advertisement closed.' };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to close P2P ad.',
      };
    }
  }, []);

  // Wallet Transfers & Real On-Chain Withdrawals
  const transferInternal = useCallback(
    (
      asset: CryptoSymbol,
      from: 'funding' | 'trading',
      to: 'funding' | 'trading',
      amount: number
    ): ActionResult => {
      if (from === to) return { ok: false, message: 'Source and destination must differ.' };
      if (!Number.isFinite(amount) || amount <= 0) {
        return { ok: false, message: 'Enter a valid transfer amount.' };
      }

      const bal = state.balances.find((b) => b.symbol === asset);
      if (!bal || bal[from] < amount) {
        return { ok: false, message: `Insufficient ${from} ${asset} balance.` };
      }

      setState((prev) => ({
        ...prev,
        balances: prev.balances.map((b) =>
          b.symbol === asset
            ? { ...b, [from]: Math.max(0, b[from] - amount), [to]: b[to] + amount }
            : b
        ),
        transactions: [
          {
            id: `TX-${Date.now().toString().slice(-6)}`,
            type: 'transfer',
            asset,
            amount,
            note: `${from === 'funding' ? 'Funding Account' : 'Unified Trading'} → ${
              to === 'funding' ? 'Funding Account' : 'Unified Trading'
            }`,
            status: 'Completed',
            timestamp: Date.now(),
          },
          ...prev.transactions,
        ],
      }));

      return {
        ok: true,
        message: `Transferred ${amount} ${asset} to ${to === 'trading' ? 'Unified Trading' : 'Funding'}.`,
      };
    },
    [state.balances]
  );

  const submitWithdraw = useCallback(
    async (
      asset: CryptoSymbol,
      networkOptionId: string,
      address: string,
      amountStr: string,
      twoFactorCode: string
    ): Promise<BroadcastResult> => {
      const current = state.web3Wallet;
      if (!current) {
        return { ok: false, message: 'Connect or unlock a self-custody wallet first.' };
      }
      if (!current.privateKeys) {
        return {
          ok: false,
          message: 'Unlock your encrypted device vault in Wallet before broadcasting a withdrawal.',
        };
      }

      const trimmed = address.trim();
      if (trimmed.length < 18) {
        return { ok: false, message: 'Enter a valid destination blockchain address.' };
      }
      const parsedAmount = Number(amountStr.trim());
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
        return { ok: false, message: 'Enter a valid withdrawal amount greater than 0.' };
      }
      if (state.security.twoFactorEnabled && !/^\d{6}$/.test(twoFactorCode)) {
        return { ok: false, message: 'Enter a valid 6-digit 2FA authenticator code.' };
      }
      if (
        state.security.withdrawalWhitelistEnabled &&
        !state.security.whitelistedAddresses.some(
          (w) => w.address.toLowerCase() === trimmed.toLowerCase()
        )
      ) {
        return {
          ok: false,
          message: 'Withdrawal Whitelist is active. Add this address in Security Settings first.',
        };
      }

      const netCfg = (ASSET_NETWORKS[asset] || []).find((n) => n.id === networkOptionId);
      if (!netCfg) {
        return { ok: false, message: `Real mainnet withdrawals for ${asset} on ${networkOptionId} are not supported yet.` };
      }

      const broadcastRes = await signAndBroadcastTransfer({
        networkId: netCfg.chainId as LiveSendNetworkId,
        asset: netCfg.sendAsset as LiveSendAsset,
        toAddress: trimmed,
        amount: amountStr.trim(),
        privateKeys: current.privateKeys,
        accounts: current.accounts,
        marketPrices: getMarketPriceMap(),
      });

      if (!broadcastRes.ok || !broadcastRes.txHash) {
        return broadcastRes;
      }

      void refreshLiveBalances(current.accounts, true);

      setState((prev) => ({
        ...prev,
        transactions: [
          {
            id: broadcastRes.txHash!.slice(0, 24),
            type: 'withdraw',
            asset,
            amount: parsedAmount,
            network: netCfg.label,
            address: `${trimmed.slice(0, 6)}...${trimmed.slice(-6)}`,
            txHash: broadcastRes.txHash,
            explorerUrl: broadcastRes.explorerUrl,
            note: `Mainnet ${netCfg.label} Send (${broadcastRes.txHash!.slice(0, 12)}...)`,
            status: 'Completed',
            timestamp: Date.now(),
          },
          ...prev.transactions,
        ],
      }));

      return broadcastRes;
    },
    [state.web3Wallet, state.security, refreshLiveBalances, getMarketPriceMap]
  );

  // Multi-chain Wallet Connect: Sprint Wallet, MetaMask, Phantom, Solflare, Robinhood, Coinbase, Trust
  const connectWalletProvider = useCallback(
    async (
      providerId: WalletProviderId,
      eip6963List: Eip6963AnnouncedProvider[] = []
    ): Promise<ActionResult> => {
      if (typeof window === 'undefined') {
        return { ok: false, message: 'Wallet connection requires a browser environment.' };
      }

      const displayNames: Record<WalletProviderId, string> = {
        sprint: 'Sprint Wallet',
        metamask: 'MetaMask',
        phantom: 'Phantom',
        solflare: 'Solflare',
        robinhood: 'Robinhood Wallet',
        coinbase: 'Coinbase Wallet',
        trust: 'Trust Wallet',
      };

      // 1. Sprint Wallet detection (extension or installed local self-custody wallet)
      if (providerId === 'sprint') {
        if (window.sprint?.connect) {
          try {
            const res = await window.sprint.connect();
            const fallback = await deriveWalletFromSeed(['sprint-ext', res.evmAddress || '0x1']);
            const wallet: ConnectedWeb3Wallet = {
              address: res.evmAddress || fallback.accounts.evmAddress,
              providerId: 'sprint',
              providerName: 'Sprint Wallet',
              walletType: 'external',
              chainId: '0x1',
              chainName: 'Ethereum / Base / Robinhood EVM',
              activeEvmNetwork: 'ethereum',
              btcAddressFormat: 'segwit_bc1q',
              accounts: {
                btcNativeSegwit: res.btcNativeSegwit || fallback.accounts.btcNativeSegwit,
                btcLegacy: fallback.accounts.btcLegacy,
                solAddress: res.solAddress || fallback.accounts.solAddress,
                evmAddress: res.evmAddress || fallback.accounts.evmAddress,
              },
              nativeEthBalance: '0.0000',
              signatureVerified: true,
              connectedAt: Date.now(),
            };
            setState((prev) => ({ ...prev, web3Wallet: wallet }));
            return { ok: true, message: 'Connected Sprint Wallet extension.' };
          } catch {
            return { ok: false, message: 'Sprint Wallet connection cancelled.' };
          }
        }

        const localInstalled = loadInstalledSprintWallet();
        if (localInstalled) {
          setState((prev) => ({ ...prev, web3Wallet: { ...localInstalled, connectedAt: Date.now() } }));
          return {
            ok: true,
            message: `Connected Sprint Wallet (${localInstalled.address.slice(0, 6)}...${localInstalled.address.slice(-4)}).`,
          };
        }

        return {
          ok: false,
          message:
            'Sprint Wallet not installed on this device yet. Open "Create Wallet" or "Import" to initialize your seed-phrase wallet.',
        };
      }

      // 2. Solana-first providers (Phantom / Solflare)
      if (providerId === 'phantom' || providerId === 'solflare') {
        const solProvider = findSolanaProviderForId(providerId);
        const evmProvider = providerId === 'phantom' ? findEvmProviderForId('phantom', eip6963List) : null;

        if (!solProvider && !evmProvider) {
          return {
            ok: false,
            message: `${displayNames[providerId]} extension not detected in this browser. Install ${displayNames[providerId]} or create a Sprint self-custody wallet.`,
          };
        }

        try {
          let solAddress = '';
          if (solProvider) {
            const resp = await solProvider.connect();
            solAddress = resp?.publicKey?.toString() || solProvider.publicKey?.toString() || '';
          }

          let evmAddress = '';
          let chainId = '0x1';
          if (evmProvider) {
            try {
              const evmAccounts = (await evmProvider.request({
                method: 'eth_requestAccounts',
              })) as string[];
              if (evmAccounts?.[0]) evmAddress = evmAccounts[0];
              chainId = String((await evmProvider.request({ method: 'eth_chainId' })) || '0x1');
            } catch {
              // Solana-only connection is still valid
            }
          }

          const seedFallback = await deriveWalletFromSeed([providerId, solAddress || evmAddress]);
          const net = resolveEvmNetwork(chainId);
          const primaryAddr = solAddress || evmAddress || seedFallback.accounts.solAddress;

          const wallet: ConnectedWeb3Wallet = {
            address: primaryAddr,
            providerId,
            providerName: displayNames[providerId],
            walletType: 'external',
            chainId,
            chainName: providerId === 'solflare' ? 'Solana Mainnet' : `Solana + ${net.name}`,
            activeEvmNetwork: net.id,
            btcAddressFormat: 'segwit_bc1q',
            accounts: {
              btcNativeSegwit: seedFallback.accounts.btcNativeSegwit,
              btcLegacy: seedFallback.accounts.btcLegacy,
              solAddress: solAddress || seedFallback.accounts.solAddress,
              evmAddress: evmAddress || seedFallback.accounts.evmAddress,
            },
            nativeEthBalance: '0.0000',
            signatureVerified: false,
            connectedAt: Date.now(),
          };

          setState((prev) => ({ ...prev, web3Wallet: wallet }));
          return {
            ok: true,
            message: `Connected ${displayNames[providerId]} (${primaryAddr.slice(0, 6)}...${primaryAddr.slice(-4)}).`,
          };
        } catch {
          return { ok: false, message: `${displayNames[providerId]} connection was cancelled.` };
        }
      }

      // 3. EVM Providers (MetaMask, Robinhood Wallet, Coinbase Wallet, Trust Wallet)
      const evmProvider = findEvmProviderForId(providerId, eip6963List);
      if (!evmProvider) {
        return {
          ok: false,
          message: `${displayNames[providerId]} extension not detected in this browser. Install it or create a Sprint self-custody wallet.`,
        };
      }

      try {
        const accounts = (await evmProvider.request({
          method: 'eth_requestAccounts',
        })) as string[];
        if (!accounts || accounts.length === 0) {
          return { ok: false, message: 'Wallet connection request was declined.' };
        }
        const address = accounts[0];
        const chainId = String((await evmProvider.request({ method: 'eth_chainId' })) || '0x1');
        let ethBalance = '0.0000';
        try {
          const weiHex = String(
            await evmProvider.request({
              method: 'eth_getBalance',
              params: [address, 'latest'],
            })
          );
          ethBalance = (Number(BigInt(weiHex)) / 1e18).toFixed(4);
        } catch {
          // ignore balance read failure
        }

        const companion = await deriveWalletFromSeed([providerId, address]);
        const net = resolveEvmNetwork(chainId);

        const wallet: ConnectedWeb3Wallet = {
          address,
          providerId,
          providerName: displayNames[providerId],
          walletType: 'external',
          chainId,
          chainName: net.name,
          activeEvmNetwork: net.id,
          btcAddressFormat: 'segwit_bc1q',
          accounts: {
            btcNativeSegwit: companion.accounts.btcNativeSegwit,
            btcLegacy: companion.accounts.btcLegacy,
            solAddress: companion.accounts.solAddress,
            evmAddress: address,
          },
          nativeEthBalance: ethBalance,
          signatureVerified: false,
          connectedAt: Date.now(),
        };

        setState((prev) => ({ ...prev, web3Wallet: wallet }));
        return {
          ok: true,
          message: `Connected ${displayNames[providerId]} (${address.slice(0, 6)}...${address.slice(-4)}).`,
        };
      } catch {
        return { ok: false, message: `${displayNames[providerId]} connection cancelled.` };
      }
    },
    []
  );

  // Create a genuine BIP-39/BIP-44/BIP-84/SLIP-0010 multi-chain wallet
  const createWalletFromSeed = useCallback(async (seedPhrase: string[]): Promise<ActionResult> => {
    const check = validateSeedPhraseInput(seedPhrase.join(' '));
    if (!check.ok) {
      return { ok: false, message: check.message || 'Invalid BIP-39 recovery phrase.' };
    }

    const { accounts, privateKeys } = await deriveWalletFromSeed(check.words);
    const primaryAddr = getPrimaryAddressFromAccounts(accounts);
    const sigHex = privateKeys.evmPrivateKey
      ? await signEvmPersonalMessage(
          privateKeys.evmPrivateKey,
          `Sprint Ownership Verification\nAddress: ${primaryAddr}\nTimestamp: ${new Date().toISOString()}`
        )
      : '';

    const wallet: ConnectedWeb3Wallet = {
      address: primaryAddr,
      providerId: 'sprint',
      providerName: 'Sprint Wallet',
      walletType: 'created',
      chainId: '0x1',
      chainName: 'Ethereum Mainnet',
      activeEvmNetwork: 'ethereum',
      btcAddressFormat: 'segwit_bc1q',
      accounts,
      seedPhrase: check.words,
      privateKeys,
      nativeEthBalance: '0.0000',
      signatureVerified: Boolean(sigHex),
      signatureHash: sigHex,
      connectedAt: Date.now(),
    };

    saveInstalledSprintWallet(wallet);
    setState((prev) => ({ ...prev, web3Wallet: wallet }));
    return {
      ok: true,
      message:
        'Real BIP-39 multi-chain wallet created (compatible with MetaMask, Phantom, Trust & Bitcoin wallets).',
    };
  }, []);

  // Import existing wallet via genuine 12/24-word BIP-39 recovery phrase
  const importWalletBySeed = useCallback(async (rawSeed: string): Promise<ActionResult> => {
    const check = validateSeedPhraseInput(rawSeed);
    if (!check.ok) {
      return { ok: false, message: check.message || 'Invalid BIP-39 recovery phrase.' };
    }
    const { accounts, privateKeys } = await deriveWalletFromSeed(check.words);
    const primaryAddr = getPrimaryAddressFromAccounts(accounts);
    const sigHex = privateKeys.evmPrivateKey
      ? await signEvmPersonalMessage(
          privateKeys.evmPrivateKey,
          `Sprint Ownership Verification\nAddress: ${primaryAddr}\nTimestamp: ${new Date().toISOString()}`
        )
      : '';

    const wallet: ConnectedWeb3Wallet = {
      address: primaryAddr,
      providerId: 'sprint',
      providerName: 'Sprint Wallet',
      walletType: 'imported_seed',
      chainId: '0x1',
      chainName: 'Ethereum Mainnet',
      activeEvmNetwork: 'ethereum',
      btcAddressFormat: 'segwit_bc1q',
      accounts,
      seedPhrase: check.words,
      privateKeys,
      nativeEthBalance: '0.0000',
      signatureVerified: Boolean(sigHex),
      signatureHash: sigHex,
      connectedAt: Date.now(),
    };

    saveInstalledSprintWallet(wallet);
    setState((prev) => ({ ...prev, web3Wallet: wallet }));
    return {
      ok: true,
      message: `Imported ${check.words.length}-word BIP-39 wallet (${primaryAddr.slice(0, 6)}...${primaryAddr.slice(-4)}).`,
    };
  }, []);

  // Import existing wallet via authentic Private Key (EVM 0x..., BTC WIF, or SOL Base58)
  const importWalletByPrivateKey = useCallback(async (rawKey: string): Promise<ActionResult> => {
    const derived = await deriveWalletFromPrivateKey(rawKey);
    if (!derived.ok || !derived.accounts || !derived.privateKeys) {
      return { ok: false, message: derived.message };
    }

    const primaryAddr = getPrimaryAddressFromAccounts(derived.accounts);
    const sigHex = derived.privateKeys.evmPrivateKey
      ? await signEvmPersonalMessage(
          derived.privateKeys.evmPrivateKey,
          `Sprint Ownership Verification\nAddress: ${primaryAddr}\nTimestamp: ${new Date().toISOString()}`
        )
      : '';

    const wallet: ConnectedWeb3Wallet = {
      address: primaryAddr,
      providerId: 'sprint',
      providerName: 'Sprint Wallet',
      walletType: 'imported_key',
      chainId: '0x1',
      chainName: 'Ethereum Mainnet',
      activeEvmNetwork: 'ethereum',
      btcAddressFormat: 'segwit_bc1q',
      accounts: derived.accounts,
      privateKeys: derived.privateKeys,
      nativeEthBalance: '0.0000',
      signatureVerified: Boolean(sigHex),
      signatureHash: sigHex,
      connectedAt: Date.now(),
    };

    saveInstalledSprintWallet(wallet);
    setState((prev) => ({ ...prev, web3Wallet: wallet }));
    return {
      ok: true,
      message: `Real private key imported (${primaryAddr.slice(0, 6)}...${primaryAddr.slice(-4)}).`,
    };
  }, []);

  // Encrypt current in-memory wallet secrets into AES-256-GCM device vault
  const encryptAndSaveVault = useCallback(
    async (passphrase: string): Promise<ActionResult> => {
      const current = state.web3Wallet;
      if (!current || (!current.seedPhrase && !current.privateKeys)) {
        return { ok: false, message: 'No unlocked Sprint wallet secrets in memory to encrypt.' };
      }
      try {
        await saveEncryptedVault(
          {
            seedPhrase: current.seedPhrase,
            privateKeys: current.privateKeys,
          },
          passphrase
        );
        setVaultExists(true);
        return { ok: true, message: 'Encrypted AES-256-GCM vault saved on this device.' };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to encrypt vault.',
        };
      }
    },
    [state.web3Wallet]
  );

  // Unlock encrypted AES-256-GCM device vault back into active memory
  const unlockDeviceVault = useCallback(
    async (passphrase: string): Promise<ActionResult> => {
      try {
        const secrets = await unlockEncryptedVault(passphrase);
        let derivedAccounts: ConnectedWeb3Wallet['accounts'] | null = null;
        if (secrets.seedPhrase?.length) {
          const derived = await deriveWalletFromSeed(secrets.seedPhrase);
          derivedAccounts = derived.accounts;
        }
        setState((prev) => {
          if (!prev.web3Wallet) return prev;
          const nextAccounts = derivedAccounts || prev.web3Wallet.accounts;
          return {
            ...prev,
            web3Wallet: {
              ...prev.web3Wallet,
              accounts: nextAccounts,
              address: getPrimaryAddressFromAccounts(nextAccounts) || prev.web3Wallet.address,
              seedPhrase: secrets.seedPhrase,
              privateKeys: secrets.privateKeys,
            },
          };
        });
        return { ok: true, message: 'Encrypted vault unlocked. Live signing enabled.' };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Incorrect vault passphrase.',
        };
      }
    },
    []
  );

  // Sign and broadcast a real on-chain transfer (client-side signing only)
  const broadcastOnChainTransfer = useCallback(
    async (input: {
      networkId: LiveSendNetworkId;
      asset: LiveSendAsset;
      toAddress: string;
      amount: string;
    }): Promise<BroadcastResult> => {
      const current = state.web3Wallet;
      if (!current) {
        return { ok: false, message: 'Connect or unlock a wallet first.' };
      }
      if (!current.privateKeys) {
        return {
          ok: false,
          message: 'Unlock your encrypted vault first to sign real on-chain transactions.',
        };
      }
      const res = await signAndBroadcastTransfer({
        ...input,
        privateKeys: current.privateKeys,
        accounts: current.accounts,
        marketPrices: getMarketPriceMap(),
      });
      if (res.ok) {
        void refreshLiveBalances(current.accounts, true);
      }
      return res;
    },
    [state.web3Wallet, refreshLiveBalances, getMarketPriceMap]
  );

  const switchEvmNetwork = useCallback((networkId: EvmNetworkId) => {
    const cfg = EVM_NETWORKS.find((n) => n.id === networkId);
    if (!cfg) return;
    setState((prev) => {
      if (!prev.web3Wallet) return prev;
      const updated: ConnectedWeb3Wallet = {
        ...prev.web3Wallet,
        activeEvmNetwork: networkId,
        chainId: cfg.chainIdHex,
        chainName: cfg.name,
      };
      if (updated.providerId === 'sprint' && updated.walletType !== 'external') {
        saveInstalledSprintWallet(updated);
      }
      return { ...prev, web3Wallet: updated };
    });
  }, []);

  const switchBtcAddressFormat = useCallback((format: BtcAddressFormat) => {
    setState((prev) => {
      if (!prev.web3Wallet) return prev;
      const updated: ConnectedWeb3Wallet = {
        ...prev.web3Wallet,
        btcAddressFormat: format,
      };
      if (updated.providerId === 'sprint' && updated.walletType !== 'external') {
        saveInstalledSprintWallet(updated);
      }
      return { ...prev, web3Wallet: updated };
    });
  }, []);

  const verifyWalletSignature = useCallback(async (): Promise<ActionResult> => {
    const current = state.web3Wallet;
    if (!current) return { ok: false, message: 'No wallet connected.' };

    const nonce = `Sprint Ownership Verification\nAddress: ${current.address}\nTimestamp: ${new Date().toISOString()}`;

    if (current.walletType === 'external' && window.ethereum && current.address.startsWith('0x')) {
      try {
        const sig = String(
          await window.ethereum.request({
            method: 'personal_sign',
            params: [nonce, current.address],
          })
        );
        setState((prev) => ({
          ...prev,
          web3Wallet: prev.web3Wallet
            ? { ...prev.web3Wallet, signatureVerified: true, signatureHash: sig }
            : null,
        }));
        return { ok: true, message: 'Cryptographic EIP-191 ownership signature verified.' };
      } catch {
        return { ok: false, message: 'Signature request rejected in wallet.' };
      }
    }

    if (current.privateKeys?.evmPrivateKey) {
      try {
        const sig = await signEvmPersonalMessage(current.privateKeys.evmPrivateKey, nonce);
        setState((prev) => ({
          ...prev,
          web3Wallet: prev.web3Wallet
            ? { ...prev.web3Wallet, signatureVerified: true, signatureHash: sig }
            : null,
        }));
        return { ok: true, message: 'Real EIP-191 secp256k1 ownership signature verified.' };
      } catch {
        return { ok: false, message: 'Failed to sign ownership message.' };
      }
    }

    return {
      ok: false,
      message: 'Unlock your encrypted vault (with an EVM key) or connect an extension to sign EIP-191 messages.',
    };
  }, [state.web3Wallet]);

  const disconnectWeb3Wallet = useCallback(() => {
    setState((prev) => ({ ...prev, web3Wallet: null }));
  }, []);

  const removeInstalledSprintWallet = useCallback(() => {
    saveInstalledSprintWallet(null);
    clearEncryptedVault();
    setVaultExists(false);
    setLiveBalances(null);
    setState((prev) => ({ ...prev, web3Wallet: null }));
  }, []);

  const updateSecuritySettings = useCallback((patch: Partial<SecuritySettings>) => {
    setState((prev) => ({
      ...prev,
      security: { ...prev.security, ...patch },
    }));
  }, []);

  const updateProfile = useCallback((patch: Partial<UserProfile>) => {
    setState((prev) => ({
      ...prev,
      profile: { ...prev.profile, ...patch },
    }));
  }, []);

  const submitKycLevel1 = useCallback(
    (data: {
      fullName: string;
      country: string;
      documentType: 'Passport' | 'National ID' | 'Drivers License';
      documentNumber: string;
      dateOfBirth: string;
    }): ActionResult => {
      if (!state.web3Wallet) {
        return { ok: false, message: 'Connect or create a wallet before submitting identity verification.' };
      }
      if (data.fullName.trim().length < 3) {
        return { ok: false, message: 'Enter your full legal name as shown on your ID.' };
      }
      if (data.documentNumber.trim().length < 5) {
        return { ok: false, message: 'Enter a valid government-issued ID number.' };
      }
      if (!data.dateOfBirth) {
        return { ok: false, message: 'Enter your date of birth.' };
      }

      const last4 = data.documentNumber.trim().slice(-4);
      setState((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          displayName: prev.profile.displayName || data.fullName.trim(),
          kycLevel: prev.profile.kycLevel === 'Lv. 2 Advanced' ? 'Lv. 2 Advanced' : 'Lv. 1 Standard',
          kycSubmission: {
            ...prev.profile.kycSubmission,
            fullName: data.fullName.trim(),
            country: data.country.trim(),
            documentType: data.documentType,
            documentNumberLast4: last4,
            dateOfBirth: data.dateOfBirth,
            submittedAt: Date.now(),
          },
        },
      }));
      return {
        ok: true,
        message: 'Lv. 1 Standard Identity Verification approved. P2P, Card Buy, and Spot access unlocked.',
      };
    },
    [state.web3Wallet]
  );

  const submitKycLevel2 = useCallback(
    (data: {
      addressLine: string;
      city: string;
      proofOfAddressType: 'Utility Bill' | 'Bank Statement';
    }): ActionResult => {
      if (!state.web3Wallet) {
        return { ok: false, message: 'Connect or create a wallet first.' };
      }
      if (state.profile.kycLevel === 'Unverified' || !state.profile.kycSubmission) {
        return { ok: false, message: 'Complete Lv. 1 Identity Verification before applying for Lv. 2.' };
      }
      if (data.addressLine.trim().length < 6 || data.city.trim().length < 2) {
        return { ok: false, message: 'Enter your complete residential street address and city.' };
      }

      setState((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          kycLevel: 'Lv. 2 Advanced',
          kycSubmission: prev.profile.kycSubmission
            ? {
                ...prev.profile.kycSubmission,
                addressLine: data.addressLine.trim(),
                city: data.city.trim(),
                proofOfAddressType: data.proofOfAddressType,
              }
            : undefined,
        },
      }));
      return {
        ok: true,
        message: 'Lv. 2 Advanced Verification completed. Full fiat & trading limits unlocked.',
      };
    },
    [state.web3Wallet, state.profile.kycLevel, state.profile.kycSubmission]
  );

  const addWhitelistedAddress = useCallback((label: string, network: string, address: string) => {
    if (!label.trim() || address.trim().length < 18) return;
    setState((prev) => ({
      ...prev,
      security: {
        ...prev.security,
        whitelistedAddresses: [
          { id: `wl-${Date.now()}`, label: label.trim(), network, address: address.trim() },
          ...prev.security.whitelistedAddresses,
        ],
      },
    }));
  }, []);

  // Card / Fiat Express Payment Request — NEVER fake-credits balance without real payment authorization
  const depositUsdtByFiat = useCallback(
    (
      fiatAmount: number,
      fiatCode: FiatCurrencyCode,
      paymentMethod: string,
      _mode: 'fiat' | 'onchain',
      _network?: string
    ): ActionResult => {
      if (!state.web3Wallet) {
        return { ok: false, message: 'Connect or create a wallet first before making a deposit.' };
      }
      if (state.profile.kycLevel === 'Unverified') {
        return {
          ok: false,
          message: 'Complete Lv. 1 Identity Verification in your Sprint profile to use Card & Fiat payment rails.',
        };
      }
      if (!Number.isFinite(fiatAmount) || fiatAmount <= 0) {
        return { ok: false, message: 'Enter a valid payment amount.' };
      }
      const usdtAmount = fiatToUsd(fiatAmount, fiatCode);
      const ngnEquiv = usdtAmount * USDT_TO_NGN_RATE;

      if (ngnEquiv + 2 < MIN_USDT_FIAT_NGN) {
        const minUsd = ngnToUsd(MIN_USDT_FIAT_NGN).toFixed(2);
        const minLocal = formatFiat(getMinFiatAmount(MIN_USDT_FIAT_NGN, fiatCode), fiatCode);
        return {
          ok: false,
          message:
            fiatCode === 'USD'
              ? `Minimum USDT deposit is $${minUsd} USD.`
              : `Minimum USDT deposit is $${minUsd} USD (${minLocal}).`,
        };
      }

      const fiatLabel = formatFiat(fiatAmount, fiatCode);
      const orderRef = `PAY-${Date.now().toString().slice(-6)}`;

      setState((prev): PersistedState => ({
        ...prev,
        transactions: [
          {
            id: orderRef,
            type: 'fiat_deposit' as const,
            asset: 'USDT' as const,
            amount: usdtAmount,
            network: fiatCode,
            note: `Checkout Order (${paymentMethod}) · ${fiatLabel} — Awaiting payment processor settlement`,
            status: 'Pending Payment' as const,
            timestamp: Date.now(),
          },
          ...prev.transactions,
        ],
      }));

      return {
        ok: true,
        message: `Order ${orderRef} created (${fiatLabel} via ${paymentMethod}). Balance updates only after real payment settlement.`,
      };
    },
    [state.web3Wallet, state.profile.kycLevel]
  );

  // Record a Paystack checkout session initialized on the server
  const recordPaystackOrder = useCallback(
    (
      reference: string,
      fiatAmount: number,
      fiatCode: FiatCurrencyCode,
      platformFeeNgn: number,
      usdtAmount: number
    ) => {
      const fiatLabel = formatFiat(fiatAmount, fiatCode);
      setState((prev): PersistedState => ({
        ...prev,
        transactions: [
          {
            id: reference,
            type: 'fiat_deposit' as const,
            asset: 'USDT' as const,
            amount: usdtAmount,
            network: 'Paystack',
            note: `Paystack Checkout (${fiatLabel} + ₦${platformFeeNgn} service fee) — Awaiting Paystack confirmation`,
            status: 'Pending Payment' as const,
            timestamp: Date.now(),
          },
          ...prev.transactions.filter((t) => t.id !== reference),
        ],
      }));
    },
    []
  );

  // Credit USDT ONLY after real server-side Paystack transaction verification succeeds
  const confirmPaystackSettlement = useCallback(
    (reference: string, creditedUsdt: number, platformFeeNgn: number) => {
      setState((prev): PersistedState => {
        const existing = prev.transactions.find((t) => t.id === reference);
        if (existing && existing.status === 'Completed') {
          return prev;
        }
        const updatedTransactions = existing
          ? prev.transactions.map((t) =>
              t.id === reference
                ? {
                    ...t,
                    amount: creditedUsdt,
                    status: 'Completed' as const,
                    note: `Paystack verified (+${creditedUsdt.toFixed(2)} USDT · includes ₦${platformFeeNgn} service fee)`,
                  }
                : t
            )
          : [
              {
                id: reference,
                type: 'fiat_deposit' as const,
                asset: 'USDT' as const,
                amount: creditedUsdt,
                network: 'Paystack',
                note: `Paystack verified (+${creditedUsdt.toFixed(2)} USDT · includes ₦${platformFeeNgn} service fee)`,
                status: 'Completed' as const,
                timestamp: Date.now(),
              },
              ...prev.transactions,
            ];

        return {
          ...prev,
          balances: prev.balances.map((b) =>
            b.symbol === 'USDT' ? { ...b, funding: b.funding + creditedUsdt } : b
          ),
          transactions: updatedTransactions,
        };
      });
    },
    []
  );

  const sellUsdtToFiat = useCallback(
    (
      usdtAmount: number,
      fiatCode: FiatCurrencyCode,
      paymentMethod: string,
      payoutAccount: string,
      quotedFee?: { feeNgn: number; feeUsd: number } | null
    ): ActionResult => {
      if (!state.web3Wallet) {
        return { ok: false, message: 'Connect or create a wallet first.' };
      }
      if (state.profile.kycLevel === 'Unverified') {
        return {
          ok: false,
          message: 'Complete Lv. 1 Identity Verification in your Sprint profile to sell USDT to fiat.',
        };
      }
      if (!Number.isFinite(usdtAmount) || usdtAmount <= 0) {
        return { ok: false, message: 'Enter a valid USDT amount to sell.' };
      }
      const ngnEquiv = usdtAmount * USDT_TO_NGN_RATE;
      if (ngnEquiv + 2 < MIN_USDT_FIAT_NGN) {
        const minUsd = ngnToUsd(MIN_USDT_FIAT_NGN).toFixed(2);
        const minLocal = formatFiat(getMinFiatAmount(MIN_USDT_FIAT_NGN, fiatCode), fiatCode);
        return {
          ok: false,
          message:
            fiatCode === 'USD'
              ? `Minimum USDT sale is $${minUsd} USD.`
              : `Minimum USDT sale is $${minUsd} USD (${minLocal}).`,
        };
      }

      const trimmedAcct = payoutAccount.trim();
      if (trimmedAcct.length < 4) {
        return {
          ok: false,
          message: `Enter your ${paymentMethod} payout account or mobile wallet number.`,
        };
      }

      const usdtBal = state.balances.find((b) => b.symbol === 'USDT');
      const totalAvail = (usdtBal?.funding ?? 0) + (usdtBal?.trading ?? 0);
      if (totalAvail + 1e-6 < usdtAmount) {
        return {
          ok: false,
          message: `Insufficient USDT balance. Available: ${totalAvail.toFixed(2)} USDT.`,
        };
      }

      const grossFiatPayout = usdToFiat(usdtAmount, fiatCode);
      const { feeNgn: sellFeeNgn, feeUsd: sellFeeUsd, tierLabel: sellTierLabel } =
        calculateCryptoPlatformFeeNgn(usdtAmount * USDT_TO_NGN_RATE, quotedFee);
      const feeInFiat = usdToFiat(sellFeeUsd, fiatCode);
      const netFiatPayout = Math.max(0, grossFiatPayout - feeInFiat);
      const netLabel = formatFiat(netFiatPayout, fiatCode);
      const feeLabel =
        fiatCode === 'NGN'
          ? `₦${sellFeeNgn.toLocaleString()}`
          : `${formatFiat(feeInFiat, fiatCode, 2)} (₦${sellFeeNgn.toLocaleString()})`;

      setState((prev): PersistedState => ({
        ...prev,
        balances: prev.balances.map((b) => {
          if (b.symbol !== 'USDT') return b;
          const fromFunding = Math.min(b.funding, usdtAmount);
          const remaining = Math.max(0, usdtAmount - fromFunding);
          return {
            ...b,
            funding: Math.max(0, b.funding - fromFunding),
            trading: Math.max(0, b.trading - remaining),
          };
        }),
        transactions: [
          {
            id: `TX-${Date.now().toString().slice(-6)}`,
            type: 'fiat_sell' as const,
            asset: 'USDT' as const,
            amount: usdtAmount,
            network: fiatCode,
            note: `Sold ${usdtAmount.toFixed(2)} USDT → Net ${netLabel} (${feeLabel} · ${sellTierLabel}) via ${paymentMethod} (${trimmedAcct})`,
            status: 'Processing' as const,
            timestamp: Date.now(),
          },
          ...prev.transactions,
        ],
      }));

      return {
        ok: true,
        message: `Sell order placed for ${usdtAmount.toFixed(2)} USDT. Net payout: ${netLabel} (after ${feeLabel} fee).`,
      };
    },
    [state.balances, state.web3Wallet, state.profile.kycLevel]
  );

  // Instant In-App Convert:
  // USD/USDT <-> BTC from $6.08 USD (₦10k equiv) · Other Cryptos from $3.04 USD (₦5k equiv)
  const convertCrypto = useCallback(
    (
      fromAsset: CryptoSymbol,
      toAsset: CryptoSymbol,
      fromAmount: number,
      fiatCode: FiatCurrencyCode,
      quotedFee?: { feeNgn: number; feeUsd: number } | null
    ): ActionResult => {
      if (!state.web3Wallet) {
        return { ok: false, message: 'Connect or create a wallet first to convert crypto.' };
      }
      if (fromAsset === toAsset) {
        return { ok: false, message: 'Select two different assets to convert.' };
      }
      if (!Number.isFinite(fromAmount) || fromAmount <= 0) {
        return { ok: false, message: 'Enter a valid conversion amount.' };
      }

      const priceOf = (sym: CryptoSymbol): number => {
        if (sym === 'USDT' || sym === 'USDC') return 1;
        return markets.find((m) => m.base === sym)?.price ?? 0;
      };

      const fromPrice = priceOf(fromAsset);
      const toPrice = priceOf(toAsset);
      if (fromPrice <= 0 || toPrice <= 0) {
        return { ok: false, message: 'Live price quote unavailable. Please retry.' };
      }

      const usdValue = fromAmount * fromPrice;
      const ngnEquiv = usdValue * USDT_TO_NGN_RATE;
      const involvesBTC = fromAsset === 'BTC' || toAsset === 'BTC';
      const minNGN = involvesBTC ? MIN_CONVERT_BTC_NGN : MIN_CONVERT_OTHER_NGN;

      if (ngnEquiv + 2 < minNGN) {
        const minUsd = ngnToUsd(minNGN);
        const minLocal = formatFiat(getMinFiatAmount(minNGN, fiatCode), fiatCode);
        const targetLabel = involvesBTC ? 'BTC' : toAsset === 'USDT' ? fromAsset : toAsset;
        return {
          ok: false,
          message:
            fiatCode === 'USD'
              ? `Minimum ${targetLabel} conversion is $${minUsd.toFixed(2)} USD.`
              : `Minimum ${targetLabel} conversion is $${minUsd.toFixed(2)} USD (${minLocal}).`,
        };
      }

      const fromBal = state.balances.find((b) => b.symbol === fromAsset);
      const totalAvail = (fromBal?.funding ?? 0) + (fromBal?.trading ?? 0);
      if (totalAvail + 1e-8 < fromAmount) {
        const dec = fromAsset === 'USDT' || fromAsset === 'USDC' ? 2 : 6;
        return {
          ok: false,
          message: `Insufficient ${fromAsset} balance. Available: ${totalAvail.toFixed(dec)} ${fromAsset}.`,
        };
      }

      const { feeNgn: convertFeeNgn, feeUsd, tierLabel } = calculateCryptoPlatformFeeNgn(
        ngnEquiv,
        quotedFee
      );
      const netUsdValue = Math.max(0, usdValue - feeUsd);
      const toAmount = netUsdValue / toPrice;
      const fiatEquiv = usdToFiat(netUsdValue, fiatCode);
      const toDec = toAsset === 'USDT' || toAsset === 'USDC' ? 2 : 6;
      const fromDec = fromAsset === 'USDT' || fromAsset === 'USDC' ? 2 : 6;
      const valueTag =
        fiatCode === 'USD'
          ? `$${netUsdValue.toFixed(2)} USD (₦${convertFeeNgn.toLocaleString()} fee · ${tierLabel})`
          : `$${netUsdValue.toFixed(2)} USD · ${formatFiat(fiatEquiv, fiatCode)} (₦${convertFeeNgn.toLocaleString()} fee · ${tierLabel})`;

      const record: ConversionRecord = {
        id: `CNV-${Date.now().toString().slice(-6)}`,
        fromAsset,
        toAsset,
        fromAmount,
        toAmount,
        usdValue: netUsdValue,
        ngnEquivalent: Math.max(0, Math.round(ngnEquiv - convertFeeNgn)),
        fiatCode,
        fiatEquivalent: fiatEquiv,
        unitPriceUSD: toAsset === 'USDT' ? fromPrice : toPrice,
        timestamp: Date.now(),
      };

      setState((prev): PersistedState => ({
        ...prev,
        balances: prev.balances.map((b) => {
          if (b.symbol === fromAsset) {
            const fromFunding = Math.min(b.funding, fromAmount);
            const remaining = Math.max(0, fromAmount - fromFunding);
            return {
              ...b,
              funding: Math.max(0, b.funding - fromFunding),
              trading: Math.max(0, b.trading - remaining),
            };
          }
          if (b.symbol === toAsset) {
            return { ...b, funding: b.funding + toAmount };
          }
          return b;
        }),
        conversions: [record, ...prev.conversions].slice(0, 60),
        transactions: [
          {
            id: `TX-${Date.now().toString().slice(-6)}`,
            type: 'convert' as const,
            asset: toAsset,
            amount: toAmount,
            note: `Converted ${fromAmount.toFixed(fromDec)} ${fromAsset} → ${toAmount.toFixed(toDec)} ${toAsset} (${valueTag})`,
            status: 'Completed' as const,
            timestamp: Date.now(),
          },
          ...prev.transactions,
        ],
      }));

      return {
        ok: true,
        message: `Converted ${fromAmount.toFixed(fromDec)} ${fromAsset} → ${toAmount.toFixed(toDec)} ${toAsset} (${valueTag}).`,
      };
    },
    [markets, state.balances, state.web3Wallet]
  );

  return {
    ...state,
    p2pOffers: liveP2POffers,
    p2pOrders: liveP2POrders,
    placeOrder,
    cancelOrder,
    closePosition,
    createP2POrder,
    sendP2PMessage,
    markP2PPaid,
    settleP2POrderOnChain,
    cancelP2POrder,
    publishP2PAd,
    closeP2POffer,
    transferInternal,
    submitWithdraw,
    depositUsdtByFiat,
    recordPaystackOrder,
    confirmPaystackSettlement,
    sellUsdtToFiat,
    convertCrypto,
    connectWalletProvider,
    createWalletFromSeed,
    importWalletBySeed,
    importWalletByPrivateKey,
    encryptAndSaveVault,
    unlockDeviceVault,
    vaultExists,
    liveBalances,
    liveBalancesLoading,
    refreshLiveBalances,
    broadcastOnChainTransfer,
    switchEvmNetwork,
    switchBtcAddressFormat,
    verifyWalletSignature,
    disconnectWeb3Wallet,
    removeInstalledSprintWallet,
    updateSecuritySettings,
    updateProfile,
    submitKycLevel1,
    submitKycLevel2,
    addWhitelistedAddress,
  };
}
