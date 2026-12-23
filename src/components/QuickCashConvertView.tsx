import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowDownUp,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import {
  ASSET_NETWORKS,
  FIAT_CURRENCIES,
  MIN_CONVERT_BTC_NGN,
  MIN_CONVERT_OTHER_NGN,
  MIN_USDT_FIAT_NGN,
  PLATFORM_FEE_NGN,
  USDT_TO_NGN_RATE,
  calculateCryptoPlatformFeeNgn,
  calculatePaystackPassThrough,
  fiatToUsd,
  formatFiat,
  formatUSD,
  getMinFiatAmount,
  ngnToUsd,
  usdToFiat,
} from '../data/markets';
import {
  ConnectedWeb3Wallet,
  ConversionRecord,
  CryptoSymbol,
  FiatCurrencyCode,
  MarketPair,
  UserProfile,
  WalletBalance,
  WalletTransaction,
} from '../types/exchange';
import { fetchCommissionQuote } from '../utils/onChain';
import { ActionResult } from '../hooks/useExchangeState';
import { auth } from '../firebase';
import { CoinIcon } from './CoinIcon';
import { MemeTokenSwapModal } from './MemeTokenSwapModal';

function isSafePaystackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'checkout.paystack.com' || host.endsWith('.paystack.com') || host.endsWith('.paystack.co');
  } catch {
    return false;
  }
}

interface QuickCashConvertViewProps {
  selectedFiat: FiatCurrencyCode;
  balances: WalletBalance[];
  markets: MarketPair[];
  conversions: ConversionRecord[];
  transactions: WalletTransaction[];
  web3Wallet: ConnectedWeb3Wallet | null;
  profile: UserProfile;
  onDepositUsdt: (
    fiatAmount: number,
    fiatCode: FiatCurrencyCode,
    paymentMethod: string,
    mode: 'fiat' | 'onchain',
    network?: string
  ) => ActionResult;
  onRecordPaystackOrder: (
    reference: string,
    fiatAmount: number,
    fiatCode: FiatCurrencyCode,
    platformFeeNgn: number,
    usdtAmount: number
  ) => void;
  onConfirmPaystackSettlement: (
    reference: string,
    creditedUsdt: number,
    platformFeeNgn: number
  ) => void;
  onSellUsdt: (
    usdtAmount: number,
    fiatCode: FiatCurrencyCode,
    paymentMethod: string,
    payoutAccount: string,
    quotedFee?: { feeNgn: number; feeUsd: number } | null
  ) => ActionResult;
  onConvertCrypto: (
    fromAsset: CryptoSymbol,
    toAsset: CryptoSymbol,
    fromAmount: number,
    fiatCode: FiatCurrencyCode,
    quotedFee?: { feeNgn: number; feeUsd: number } | null
  ) => ActionResult;
  onNotify: (msg: string, tone: 'success' | 'error') => void;
  onOpenTradeChart: (symbol: string) => void;
  onOpenWalletModal: () => void;
  onGoToP2P: () => void;
  onGoToVerify: () => void;
}

const CONVERTIBLE_CRYPTOS: CryptoSymbol[] = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'USDC', 'TRX'];
const DEPOSIT_COINS: CryptoSymbol[] = ['USDT', 'BTC', 'ETH', 'SOL', 'USDC', 'BNB'];

/** Deterministic SVG QR matrix generated from an address string */
const DepositQR: React.FC<{ value: string }> = ({ value }) => {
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
      className="w-32 h-32 bg-white p-2 rounded-md border border-[var(--border-subtle)] shrink-0"
      role="img"
      aria-label="Receiving wallet QR code"
    >
      {cells.map((row, r) =>
        row.map((on, c) =>
          on ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0A2016" /> : null
        )
      )}
    </svg>
  );
};

export const QuickCashConvertView: React.FC<QuickCashConvertViewProps> = ({
  selectedFiat,
  balances,
  markets,
  conversions,
  transactions,
  web3Wallet,
  profile,
  onDepositUsdt: _onDepositUsdt,
  onRecordPaystackOrder,
  onConfirmPaystackSettlement,
  onSellUsdt,
  onConvertCrypto,
  onNotify,
  onOpenTradeChart,
  onOpenWalletModal,
  onGoToP2P,
  onGoToVerify,
}) => {
  const fiatCfg = FIAT_CURRENCIES[selectedFiat];
  const isLocalCurrency = selectedFiat !== 'USD';
  const isKycVerified = profile.kycLevel !== 'Unverified';

  const minUsdtUsd = ngnToUsd(MIN_USDT_FIAT_NGN);
  const minUsdtLocal = getMinFiatAmount(MIN_USDT_FIAT_NGN, selectedFiat);
  const minBtcUsd = ngnToUsd(MIN_CONVERT_BTC_NGN);
  const minBtcLocal = getMinFiatAmount(MIN_CONVERT_BTC_NGN, selectedFiat);
  const minAltUsd = ngnToUsd(MIN_CONVERT_OTHER_NGN);
  const minAltLocal = getMinFiatAmount(MIN_CONVERT_OTHER_NGN, selectedFiat);

  // Server-provided Paystack configuration status (no secrets in client)
  const [paystackConfig, setPaystackConfig] = useState<{
    configured: boolean;
    platformFeeNgn: number;
  }>({ configured: false, platformFeeNgn: PLATFORM_FEE_NGN });
  const [paystackEmail, setPaystackEmail] = useState<string>(profile.email || '');
  const [paystackBusy, setPaystackBusy] = useState<boolean>(false);
  const [verifyingRef, setVerifyingRef] = useState<boolean>(false);
  const [activePaystackCheckout, setActivePaystackCheckout] = useState<{
    reference: string;
    authorizationUrl: string;
    subtotalNgn: number;
    platformFeeNgn: number;
    paystackFeeNgn: number;
    totalNgn: number;
    creditUsdt: number;
  } | null>(null);

  useEffect(() => {
    if (profile.email && !paystackEmail) {
      setPaystackEmail(profile.email);
    }
  }, [profile.email, paystackEmail]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/payments/paystack/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data && typeof data.configured === 'boolean') {
          setPaystackConfig({
            configured: data.configured,
            platformFeeNgn:
              typeof data.platformFeeNgn === 'number' ? data.platformFeeNgn : PLATFORM_FEE_NGN,
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const serviceFeeNgn = paystackConfig.platformFeeNgn;
  const serviceFeeUsd = ngnToUsd(serviceFeeNgn);
  const serviceFeeFiat = usdToFiat(serviceFeeUsd, selectedFiat);

  // Left card: Deposit / Sell USDT state
  const [usdtMode, setUsdtMode] = useState<'deposit' | 'sell'>('deposit');
  const [depositOption, setDepositOption] = useState<'wallet' | 'p2p' | 'card'>('wallet');
  const [depositCoin, setDepositCoin] = useState<CryptoSymbol>('USDT');
  const [selectedNetwork, setSelectedNetwork] = useState<string>('ARBITRUM');
  const [copiedDepositAddr, setCopiedDepositAddr] = useState<boolean>(false);

  // Card / Paystack & Sell fields
  const [usdtInputUnit, setUsdtInputUnit] = useState<'fiat' | 'usdt'>('fiat');
  const [usdtAmountInput, setUsdtAmountInput] = useState<string>(
    String(getMinFiatAmount(MIN_USDT_FIAT_NGN, selectedFiat))
  );
  const [selectedSellRail, setSelectedSellRail] = useState<string>(fiatCfg.paymentRails[0]);
  const [payoutAccount, setPayoutAccount] = useState<string>('');

  // Right card: Instant Convert state (default USD/USDT -> BTC)
  const [fromAsset, setFromAsset] = useState<CryptoSymbol>('USDT');
  const [toAsset, setToAsset] = useState<CryptoSymbol>('BTC');
  const [convertInputUnit, setConvertInputUnit] = useState<'fiat' | 'asset'>('fiat');
  const [convertAmountInput, setConvertAmountInput] = useState<string>(
    String(getMinFiatAmount(MIN_CONVERT_BTC_NGN, selectedFiat))
  );
  const convertInputRef = useRef<HTMLInputElement | null>(null);

  // Bottom activity tab
  const [activityTab, setActivityTab] = useState<'conversions' | 'usdt'>('conversions');

  // Sync payment rail & preset input when currency changes
  useEffect(() => {
    const nextCfg = FIAT_CURRENCIES[selectedFiat];
    setSelectedSellRail(nextCfg.paymentRails[0]);
    if (usdtInputUnit === 'fiat') {
      setUsdtAmountInput(String(getMinFiatAmount(MIN_USDT_FIAT_NGN, selectedFiat)));
    }
    if (convertInputUnit === 'fiat') {
      const minConvertNGN =
        fromAsset === 'BTC' || toAsset === 'BTC' ? MIN_CONVERT_BTC_NGN : MIN_CONVERT_OTHER_NGN;
      setConvertAmountInput(String(getMinFiatAmount(minConvertNGN, selectedFiat)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFiat]);

  const priceMap = useMemo(() => {
    const map: Record<CryptoSymbol, number> = {
      USDT: 1,
      USDC: 1,
      BTC: 96420.5,
      ETH: 3418.75,
      SOL: 238.64,
      BNB: 654.3,
      XRP: 1.4285,
      TRX: 0.2054,
    };
    for (const m of markets) {
      map[m.base] = m.price;
    }
    return map;
  }, [markets]);

  const totalBalanceOf = (sym: CryptoSymbol): number => {
    const row = balances.find((b) => b.symbol === sym);
    return row ? row.funding + row.trading : 0;
  };

  const totalPortfolioUSD = useMemo(() => {
    return balances.reduce(
      (sum, b) => sum + (b.funding + b.trading + b.locked) * (priceMap[b.symbol] ?? 0),
      0
    );
  }, [balances, priceMap]);

  const availableUSDT = totalBalanceOf('USDT');

  // Receiving Wallet Network & Real Connected Address Resolution
  const networksForDepositCoin = ASSET_NETWORKS[depositCoin] || ASSET_NETWORKS.USDT;
  const activeDepositNetwork =
    networksForDepositCoin.find((n) => n.id === selectedNetwork) || networksForDepositCoin[0];

  const resolvedReceivingAddress = useMemo(() => {
    if (!web3Wallet?.accounts || !activeDepositNetwork) return '';
    if (activeDepositNetwork.id === 'BTC_SEGWIT') return web3Wallet.accounts.btcNativeSegwit;
    if (activeDepositNetwork.id === 'BTC_LEGACY') return web3Wallet.accounts.btcLegacy;
    if (activeDepositNetwork.id === 'SOL') return web3Wallet.accounts.solAddress;
    if (activeDepositNetwork.id === 'TRC20' || activeDepositNetwork.id === 'TRON') {
      return web3Wallet.accounts.trxAddress || '';
    }
    if (activeDepositNetwork.id === 'SUI') return web3Wallet.accounts.suiAddress || '';
    if (activeDepositNetwork.id === 'XRP') return web3Wallet.accounts.xrpAddress || '';
    if (
      ['ERC20', 'BASE', 'ROBINHOOD', 'AVAX', 'BEP20', 'ARBITRUM', 'POLYGON', 'OPTIMISM'].includes(
        activeDepositNetwork.id
      )
    ) {
      return web3Wallet.accounts.evmAddress;
    }
    return '';
  }, [web3Wallet, activeDepositNetwork]);

  // Left card calculations (Card Buy / Sell USDT)
  const parsedUsdtInput = parseFloat(usdtAmountInput);
  const safeUsdtInput = Number.isFinite(parsedUsdtInput) && parsedUsdtInput > 0 ? parsedUsdtInput : 0;
  const computedUsdtQty =
    usdtInputUnit === 'fiat' ? fiatToUsd(safeUsdtInput, selectedFiat) : safeUsdtInput;
  const computedUsdtFiat =
    usdtInputUnit === 'fiat' ? safeUsdtInput : usdToFiat(safeUsdtInput, selectedFiat);
  const computedUsdtNgn = computedUsdtQty * USDT_TO_NGN_RATE;
  const subtotalPaystackNgn = Math.round(computedUsdtNgn);
  const paystackPassThrough = calculatePaystackPassThrough(subtotalPaystackNgn + serviceFeeNgn);
  const paystackGatewayFeeNgn = paystackPassThrough.paystackFeeNgn;
  const paystackTotalNgn = paystackPassThrough.totalNgn;
  const paystackGatewayFeeFiat = usdToFiat(ngnToUsd(paystackGatewayFeeNgn), selectedFiat);
  const isUsdtBelowMin = safeUsdtInput > 0 && computedUsdtNgn + 2 < MIN_USDT_FIAT_NGN;

  const usdtPresetsNGN = [1000, 2500, 5000, 10000, 50000];

  // Right card calculations (Convert USD/USDT <-> BTC / Other Cryptos)
  const involvesBTC = fromAsset === 'BTC' || toAsset === 'BTC';
  const minConvertNGN = involvesBTC ? MIN_CONVERT_BTC_NGN : MIN_CONVERT_OTHER_NGN;
  const minConvertUsd = ngnToUsd(minConvertNGN);
  const minConvertLocal = getMinFiatAmount(minConvertNGN, selectedFiat);

  const fromPriceUSD = priceMap[fromAsset] || 1;
  const toPriceUSD = priceMap[toAsset] || 1;
  const parsedConvertInput = parseFloat(convertAmountInput);
  const safeConvertInput =
    Number.isFinite(parsedConvertInput) && parsedConvertInput > 0 ? parsedConvertInput : 0;

  const convertUsdValue =
    convertInputUnit === 'fiat'
      ? fiatToUsd(safeConvertInput, selectedFiat)
      : safeConvertInput * fromPriceUSD;
  const convertFromAmount = convertUsdValue / fromPriceUSD;
  const convertNgnEquiv = convertUsdValue * USDT_TO_NGN_RATE;
  const [convertFeeQuote, setConvertFeeQuote] = useState<{ feeNgn: number; feeUsd: number } | null>(
    null
  );
  const [sellFeeQuote, setSellFeeQuote] = useState<{ feeNgn: number; feeUsd: number } | null>(null);

  useEffect(() => {
    if (!Number.isFinite(convertNgnEquiv) || convertNgnEquiv <= 0) {
      setConvertFeeQuote(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetchCommissionQuote(convertNgnEquiv).then((q) => {
        if (!cancelled) {
          setConvertFeeQuote(q.active && q.feeNgn > 0 ? { feeNgn: q.feeNgn, feeUsd: q.feeUsd } : null);
        }
      });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [convertNgnEquiv]);

  useEffect(() => {
    if (!Number.isFinite(computedUsdtNgn) || computedUsdtNgn <= 0) {
      setSellFeeQuote(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetchCommissionQuote(computedUsdtNgn).then((q) => {
        if (!cancelled) {
          setSellFeeQuote(q.active && q.feeNgn > 0 ? { feeNgn: q.feeNgn, feeUsd: q.feeUsd } : null);
        }
      });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [computedUsdtNgn]);

  const convertFee = calculateCryptoPlatformFeeNgn(convertNgnEquiv, convertFeeQuote);
  const convertNetUsdValue = Math.max(0, convertUsdValue - convertFee.feeUsd);
  const convertToAmount = convertNetUsdValue / toPriceUSD;
  const convertFeeFiat = usdToFiat(convertFee.feeUsd, selectedFiat);
  const convertFiatEquiv = usdToFiat(convertUsdValue, selectedFiat);
  const sellCryptoFee = calculateCryptoPlatformFeeNgn(computedUsdtNgn, sellFeeQuote);
  const sellCryptoFeeFiat = usdToFiat(sellCryptoFee.feeUsd, selectedFiat);
  const isConvertBelowMin = safeConvertInput > 0 && convertNgnEquiv + 2 < minConvertNGN;

  const fromAvailable = totalBalanceOf(fromAsset);
  const convertPresetsNGN = involvesBTC
    ? [10000, 25000, 50000, 100000]
    : [5000, 10000, 25000, 50000];

  const handleSelectConvertTarget = (target: CryptoSymbol) => {
    setFromAsset('USDT');
    setToAsset(target);
    const nextMinNgn = target === 'BTC' ? MIN_CONVERT_BTC_NGN : MIN_CONVERT_OTHER_NGN;
    if (convertInputUnit === 'fiat') {
      setConvertAmountInput(String(getMinFiatAmount(nextMinNgn, selectedFiat)));
    } else {
      setConvertAmountInput(ngnToUsd(nextMinNgn).toFixed(2));
    }
    convertInputRef.current?.focus();
  };

  const handleSwapConvertDirection = () => {
    const nextFrom = toAsset;
    const nextTo = fromAsset;
    setFromAsset(nextFrom);
    setToAsset(nextTo);
    if (convertInputUnit === 'asset') {
      const nextFromPrice = priceMap[nextFrom] || 1;
      const nextMinNgn =
        nextFrom === 'BTC' || nextTo === 'BTC' ? MIN_CONVERT_BTC_NGN : MIN_CONVERT_OTHER_NGN;
      const qty = ngnToUsd(nextMinNgn) / nextFromPrice;
      setConvertAmountInput(
        nextFrom === 'USDT' || nextFrom === 'USDC' ? qty.toFixed(2) : qty.toFixed(6)
      );
    }
  };

  const handleCardCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!web3Wallet) {
      onNotify('Connect or create a wallet first.', 'error');
      onOpenWalletModal();
      return;
    }
    if (!isKycVerified) {
      onNotify('Complete Lv. 1 Identity Verification in your Sprint profile first.', 'error');
      onGoToVerify();
      return;
    }
    const cleanEmail = paystackEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      onNotify('Enter a valid email address for your Paystack payment receipt.', 'error');
      return;
    }
    if (isUsdtBelowMin || computedUsdtFiat <= 0) {
      onNotify(
        `Minimum deposit is $${minUsdtUsd.toFixed(2)} USD${isLocalCurrency ? ` (${formatFiat(minUsdtLocal, selectedFiat)})` : ''}.`,
        'error'
      );
      return;
    }

    setPaystackBusy(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        onNotify('Sign in with Google to initiate Paystack checkout.', 'error');
        return;
      }
      const response = await fetch('/api/payments/paystack/initialize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          email: cleanEmail,
          amountFiat: computedUsdtFiat,
          currency: selectedFiat,
          walletAddress: web3Wallet.address,
        }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        message?: string;
        reference?: string;
        authorizationUrl?: string;
        subtotalNgn?: number;
        platformFeeNgn?: number;
        paystackFeeNgn?: number;
        totalNgn?: number;
        creditUsdt?: number;
      };

      if (
        !response.ok ||
        !data.ok ||
        !data.authorizationUrl ||
        !data.reference ||
        !isSafePaystackUrl(data.authorizationUrl)
      ) {
        onNotify(data.message || 'Unable to start Paystack checkout.', 'error');
        return;
      }

      const feeNgn = data.platformFeeNgn ?? serviceFeeNgn;
      const gatewayFeeNgn = data.paystackFeeNgn ?? paystackGatewayFeeNgn;
      const creditUsdt = data.creditUsdt ?? computedUsdtQty;
      setActivePaystackCheckout({
        reference: data.reference,
        authorizationUrl: data.authorizationUrl,
        subtotalNgn: data.subtotalNgn ?? subtotalPaystackNgn,
        platformFeeNgn: feeNgn,
        paystackFeeNgn: gatewayFeeNgn,
        totalNgn: data.totalNgn ?? paystackTotalNgn,
        creditUsdt,
      });
      onRecordPaystackOrder(data.reference, computedUsdtFiat, selectedFiat, feeNgn, creditUsdt);
      onNotify('Paystack checkout session ready. Open Paystack to complete payment.', 'success');
    } catch {
      onNotify('Could not reach the payment server. Please try again.', 'error');
    } finally {
      setPaystackBusy(false);
    }
  };

  const handleVerifyPaystackPayment = async () => {
    if (!activePaystackCheckout) return;
    setVerifyingRef(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        onNotify('Sign in with Google to verify your Paystack payment.', 'error');
        return;
      }
      const response = await fetch(
        `/api/payments/paystack/verify/${encodeURIComponent(activePaystackCheckout.reference)}`,
        {
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
        }
      );
      const data = (await response.json()) as {
        ok?: boolean;
        message?: string;
        reference?: string;
        creditedUsdt?: number;
        platformFeeNgn?: number;
      };

      if (!response.ok || !data.ok) {
        onNotify(data.message || 'Payment not confirmed yet on Paystack.', 'error');
        return;
      }

      onConfirmPaystackSettlement(
        data.reference || activePaystackCheckout.reference,
        data.creditedUsdt ?? activePaystackCheckout.creditUsdt,
        data.platformFeeNgn ?? activePaystackCheckout.platformFeeNgn
      );
      setActivePaystackCheckout(null);
      onNotify(data.message || 'Paystack payment verified and USDT credited.', 'success');
    } catch {
      onNotify('Could not verify Paystack payment right now. Please retry.', 'error');
    } finally {
      setVerifyingRef(false);
    }
  };

  const handleSellSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onSellUsdt(
      computedUsdtQty,
      selectedFiat,
      selectedSellRail,
      payoutAccount,
      sellFeeQuote
    );
    onNotify(res.message, res.ok ? 'success' : 'error');
    if (res.ok) {
      setPayoutAccount('');
    }
  };

  const handleConvertSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onConvertCrypto(
      fromAsset,
      toAsset,
      convertFromAmount,
      selectedFiat,
      convertFeeQuote
    );
    onNotify(res.message, res.ok ? 'success' : 'error');
  };

  const usdtCashTransactions = useMemo(
    () =>
      transactions.filter(
        (t) => t.type === 'fiat_deposit' || t.type === 'fiat_sell' || t.type === 'deposit'
      ),
    [transactions]
  );

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-8 py-6 flex flex-col gap-6">
      {/* Top Banner — USD-first equivalents, local currency only shown when user selects one */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex flex-col gap-1">
          <h1
            className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Instant USDT &amp; Crypto Convert
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Deposit or sell USDT from{' '}
            <span className="text-[var(--text-primary)] font-mono font-semibold tabular-nums">
              ${minUsdtUsd.toFixed(2)} USD
              {isLocalCurrency ? ` (${formatFiat(minUsdtLocal, selectedFiat)})` : ''}
            </span>
            . Convert USD/USDT to BTC from{' '}
            <span className="text-[var(--text-primary)] font-mono font-semibold tabular-nums">
              ${minBtcUsd.toFixed(2)} USD
              {isLocalCurrency ? ` (${formatFiat(minBtcLocal, selectedFiat)})` : ''}
            </span>{' '}
            and altcoins from{' '}
            <span className="text-[var(--text-primary)] font-mono font-semibold tabular-nums">
              ${minAltUsd.toFixed(2)} USD
              {isLocalCurrency ? ` (${formatFiat(minAltLocal, selectedFiat)})` : ''}
            </span>
            .
          </p>
        </div>

        {/* Live Real Balances (starts at $0.00) */}
        <div className="flex items-center gap-6 font-mono tabular-nums shrink-0">
          <div>
            <div className="text-[11px] font-sans text-[var(--text-muted)]">Available USDT</div>
            <div className="text-base font-bold text-[var(--text-primary)]">
              {formatUSD(availableUSDT, 2)} USDT
            </div>
            {isLocalCurrency && (
              <div className="text-[11px] text-[var(--text-secondary)]">
                ≈ {formatFiat(usdToFiat(availableUSDT, selectedFiat), selectedFiat)}
              </div>
            )}
          </div>
          <div className="h-8 w-px bg-[var(--border-subtle)]" />
          <div>
            <div className="text-[11px] font-sans text-[var(--text-muted)]">Total Balance</div>
            <div className="text-base font-bold text-[var(--accent)]">
              ${formatUSD(totalPortfolioUSD, 2)}
            </div>
            {isLocalCurrency && (
              <div className="text-[11px] text-[var(--text-secondary)]">
                ≈ {formatFiat(usdToFiat(totalPortfolioUSD, selectedFiat), selectedFiat)}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Deposit (Bybit-Style: Wallet First -> Receiving Wallet / P2P / Card) & Sell USDT */}
        <section className="lg:col-span-6 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg overflow-hidden flex flex-col">
          {/* Segmented Header */}
          <div className="grid grid-cols-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
            <button
              type="button"
              onClick={() => setUsdtMode('deposit')}
              className={`relative py-3.5 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                usdtMode === 'deposit'
                  ? 'text-[var(--accent)] bg-[var(--bg-surface)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <ArrowDownLeft className="w-4 h-4" />
              <span>Deposit Crypto / Buy</span>
              {usdtMode === 'deposit' && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--accent)]" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setUsdtMode('sell')}
              className={`relative py-3.5 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                usdtMode === 'sell'
                  ? 'text-[var(--sell)] bg-[var(--bg-surface)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>Sell USDT</span>
              {usdtMode === 'sell' && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--sell)]" />
              )}
            </button>
          </div>

          {usdtMode === 'deposit' ? (
            <div className="p-5 flex flex-col gap-4">
              {!web3Wallet ? (
                /* GATE 1: Must Connect or Create Wallet First */
                <div className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded-lg p-6 flex flex-col items-center text-center gap-4">
                  <div className="w-12 h-12 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent)]/40 flex items-center justify-center">
                    <Wallet className="w-6 h-6 text-[var(--accent)]" />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <h2 className="text-base font-bold text-[var(--text-primary)]">
                      Connect or Create a Wallet First
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] max-w-md leading-relaxed">
                      Connect your existing wallet or create a Sprint self-custody wallet to access your real deposit options: On-Chain Receiving Wallet, P2P Smart Vault Trading, and Card / One-Click Buy.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenWalletModal}
                    className="px-5 py-2.5 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md cursor-pointer"
                  >
                    Connect / Create Wallet
                  </button>
                </div>
              ) : (
                /* GATE 2: Wallet Connected -> Bybit-Style 3 Payment Options */
                <>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'wallet' as const, label: 'Receiving Wallet', icon: QrCode },
                      { id: 'p2p' as const, label: 'P2P Trading', icon: ArrowLeftRight },
                      { id: 'card' as const, label: 'Paystack / Card', icon: CreditCard },
                    ].map((opt) => {
                      const Icon = opt.icon;
                      const active = depositOption === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setDepositOption(opt.id)}
                          className={`flex flex-col sm:flex-row items-center justify-center gap-1.5 py-2.5 px-2 rounded-md border text-xs font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text-primary)]'
                              : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <Icon className={`w-3.5 h-3.5 ${active ? 'text-[var(--accent)]' : ''}`} />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* OPTION 1: On-Chain Receiving Wallet (Real Address + QR, NO Fake Instant Credit) */}
                  {depositOption === 'wallet' && (
                    <div className="flex flex-col gap-4">
                      <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="text-[var(--text-secondary)]">Select Coin</span>
                          <select
                            value={depositCoin}
                            onChange={(e) => {
                              const sym = e.target.value as CryptoSymbol;
                              setDepositCoin(sym);
                              setSelectedNetwork((ASSET_NETWORKS[sym] || ASSET_NETWORKS.USDT)[0].id);
                            }}
                            className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 text-[var(--text-primary)]"
                          >
                            {DEPOSIT_COINS.map((sym) => (
                              <option key={sym} value={sym} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                                {sym}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="text-[var(--text-secondary)]">Select Network</span>
                          <select
                            value={activeDepositNetwork.id}
                            onChange={(e) => setSelectedNetwork(e.target.value)}
                            className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-3 h-10 text-[var(--text-primary)]"
                          >
                            {networksForDepositCoin.map((n) => (
                              <option key={n.id} value={n.id} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                                {n.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-4 flex flex-col sm:flex-row items-center gap-4">
                        <DepositQR value={resolvedReceivingAddress} />
                        <div className="flex-1 min-w-0 flex flex-col gap-2 w-full">
                          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                            <span>{activeDepositNetwork.label} Receiving Address</span>
                            <span className="font-mono text-[var(--accent)] font-semibold">{web3Wallet.providerName}</span>
                          </div>
                          <div className="text-xs font-mono break-all text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded p-2.5">
                            {resolvedReceivingAddress}
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(resolvedReceivingAddress).catch(() => {});
                                setCopiedDepositAddr(true);
                                window.setTimeout(() => setCopiedDepositAddr(false), 1500);
                              }}
                              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
                            >
                              {copiedDepositAddr ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{copiedDepositAddr ? 'Address Copied' : 'Copy Address'}</span>
                            </button>
                            <span className="text-[11px] text-[var(--text-muted)]">
                              Est. {activeDepositNetwork.mins}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-3 flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
                        <Clock className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
                        <div className="leading-relaxed">
                          <strong className="text-[var(--text-primary)]">Awaiting on-chain transfer (0 confirmations).</strong>{' '}
                          Send only <span className="text-[var(--text-primary)] font-semibold">{depositCoin}</span> over{' '}
                          <span className="text-[var(--text-primary)] font-semibold">{activeDepositNetwork.label}</span>.
                          {depositCoin === 'BTC'
                            ? ' Payment-only BTC address (bc1q / 1... — no Taproot NFT bc1p).'
                            : ''}{' '}
                          Balance credits only after real blockchain confirmation.
                        </div>
                      </div>
                    </div>
                  )}

                  {/* OPTION 2: P2P Trading (Smart Vault — Bybit P2P Flow) */}
                  {depositOption === 'p2p' && (
                    <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-5 flex flex-col gap-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-bold text-[var(--text-primary)]">
                            P2P Trading (0% Fee · Smart Vault)
                          </div>
                          <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                            Buy USDT, BTC, ETH, or USDC directly from verified merchants via bank transfer or mobile fintech rails starting from{' '}
                            <span className="text-[var(--text-primary)] font-mono font-semibold">
                              ${minUsdtUsd.toFixed(2)} USD
                              {isLocalCurrency ? ` (${formatFiat(minUsdtLocal, selectedFiat)})` : ''}
                            </span>
                            .
                          </p>
                        </div>
                      </div>

                      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded p-3 text-xs flex flex-col gap-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[var(--text-secondary)]">Reference Rate</span>
                          <span className="font-mono text-[var(--text-primary)]">
                            1 USDT ≈ {formatFiat(fiatCfg.ratePerUSD, selectedFiat)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[var(--text-secondary)]">Protection</span>
                          <span className="text-[var(--accent)] font-semibold">Sprint Smart Vault Lock</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[var(--text-secondary)]">Settlement</span>
                          <span className="text-[var(--accent)] font-semibold">Live Multi-User On-Chain</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[var(--text-secondary)]">Wallet Ready</span>
                          <span className="text-[var(--accent)] font-semibold">
                            {web3Wallet ? web3Wallet.providerName : 'Connect Wallet'}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={onGoToP2P}
                        className="w-full py-2.5 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md cursor-pointer"
                      >
                        Open P2P Marketplace →
                      </button>
                    </div>
                  )}

                  {/* OPTION 3: Card / One-Click Buy (Bybit Express Payment Options) */}
                  {depositOption === 'card' && (
                    <form onSubmit={handleCardCheckoutSubmit} className="flex flex-col gap-4">
                      {!isKycVerified ? (
                        <div className="bg-[var(--bg-elevated)] border border-[var(--warning)]/40 rounded-md p-5 flex flex-col gap-3">
                          <div className="flex items-start gap-2.5">
                            <ShieldAlert className="w-5 h-5 text-[var(--warning)] shrink-0 mt-0.5" />
                            <div>
                              <div className="text-sm font-bold text-[var(--text-primary)]">
                                Identity Verification Required for Card &amp; Fiat Buy
                              </div>
                              <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                                Just like Bybit One-Click Buy, Visa/Mastercard, Apple Pay, Google Pay, and Bank Transfers require Lv. 1 Identity Verification before creating a payment order.
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={onGoToVerify}
                            className="self-start px-4 py-2 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md cursor-pointer"
                          >
                            Complete Lv. 1 Verification
                          </button>
                        </div>
                      ) : (
                        <>
                          {/* Amount Input */}
                          <div className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus-within:border-[var(--accent)] rounded-md p-3.5 transition-colors">
                            <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] mb-2">
                              <span>
                                You Pay ({usdtInputUnit === 'fiat' ? `${fiatCfg.code} ${fiatCfg.symbol}` : 'USDT'})
                              </span>
                              {isLocalCurrency && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (usdtInputUnit === 'fiat') {
                                      setUsdtInputUnit('usdt');
                                      setUsdtAmountInput(
                                        computedUsdtQty > 0
                                          ? computedUsdtQty.toFixed(2)
                                          : minUsdtUsd.toFixed(2)
                                      );
                                    } else {
                                      setUsdtInputUnit('fiat');
                                      setUsdtAmountInput(
                                        computedUsdtFiat > 0
                                          ? computedUsdtFiat.toFixed(fiatCfg.decimals)
                                          : String(minUsdtLocal)
                                      );
                                    }
                                  }}
                                  className="text-[var(--text-primary)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] px-2 py-0.5 rounded font-mono cursor-pointer"
                                >
                                  Switch to {usdtInputUnit === 'fiat' ? 'USDT' : selectedFiat}
                                </button>
                              )}
                            </div>

                            <div className="flex items-center justify-between gap-3">
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={usdtAmountInput}
                                onChange={(e) => setUsdtAmountInput(e.target.value)}
                                placeholder={String(minUsdtLocal)}
                                className="w-full bg-transparent text-2xl font-mono font-bold text-[var(--text-primary)] tabular-nums focus:outline-none"
                              />
                              <span className="shrink-0 text-sm font-mono font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-strong)] px-3 py-1.5 rounded">
                                {usdtInputUnit === 'fiat' ? selectedFiat : 'USDT'}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 pt-2.5 border-t border-[var(--border-subtle)] text-[11px] font-mono tabular-nums">
                              <span className={isUsdtBelowMin ? 'text-[var(--sell)]' : 'text-[var(--text-secondary)]'}>
                                Min: ${minUsdtUsd.toFixed(2)} USD
                                {isLocalCurrency ? ` (${formatFiat(minUsdtLocal, selectedFiat)})` : ''}
                              </span>
                              <span className="text-[var(--text-primary)]">
                                Est. Receive:{' '}
                                <strong className="text-[var(--accent)]">
                                  {computedUsdtQty.toFixed(2)} USDT
                                </strong>
                              </span>
                            </div>
                          </div>

                          {/* Quick Presets */}
                          <div className="grid grid-cols-5 gap-1.5">
                            {usdtPresetsNGN.map((ngnVal) => {
                              const localVal = getMinFiatAmount(ngnVal, selectedFiat);
                              const usdVal = ngnToUsd(ngnVal);
                              return (
                                <button
                                  key={ngnVal}
                                  type="button"
                                  onClick={() => {
                                    if (usdtInputUnit === 'fiat') {
                                      setUsdtAmountInput(String(localVal));
                                    } else {
                                      setUsdtAmountInput(usdVal.toFixed(2));
                                    }
                                  }}
                                  className="py-1.5 px-1 text-[11px] font-mono tabular-nums bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-primary)] rounded transition-colors cursor-pointer truncate"
                                >
                                  {usdtInputUnit === 'fiat'
                                    ? formatFiat(localVal, selectedFiat)
                                    : `$${usdVal.toFixed(2)}`}
                                </button>
                              );
                            })}
                          </div>

                          {/* Email for Paystack Checkout Receipt */}
                          <label className="flex flex-col gap-1.5 text-xs">
                            <span className="text-[var(--text-secondary)]">
                              Email Address (Paystack Receipt)
                            </span>
                            <input
                              type="email"
                              value={paystackEmail}
                              onChange={(e) => setPaystackEmail(e.target.value)}
                              placeholder="you@example.com"
                              className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded-md px-3 h-10 text-xs text-[var(--text-primary)]"
                            />
                          </label>

                          {/* Transparent Fee & Total Breakdown */}
                          <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-3.5 flex flex-col gap-1.5 text-xs font-mono tabular-nums">
                            <div className="flex items-center justify-between">
                              <span className="font-sans text-[var(--text-secondary)]">
                                Deposit Subtotal
                              </span>
                              <span className="text-[var(--text-primary)]">
                                {formatFiat(computedUsdtFiat, selectedFiat)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="font-sans text-[var(--text-secondary)]">
                                Sprint Service Fee
                              </span>
                              <span className="text-[var(--text-primary)]">
                                ₦{serviceFeeNgn}
                                {selectedFiat !== 'NGN'
                                  ? ` (${formatFiat(serviceFeeFiat, selectedFiat, 2)})`
                                  : ''}
                              </span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="font-sans text-[var(--text-secondary)]">
                                Paystack Processing Fee
                              </span>
                              <span className="text-[var(--text-primary)]">
                                ₦{paystackGatewayFeeNgn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                {selectedFiat !== 'NGN'
                                  ? ` (${formatFiat(paystackGatewayFeeFiat, selectedFiat, 2)})`
                                  : ''}
                              </span>
                            </div>
                            <div className="flex items-center justify-between pt-1.5 border-t border-[var(--border-subtle)] font-bold">
                              <span className="font-sans text-[var(--text-primary)]">
                                Total Payable via Paystack
                              </span>
                              <span className="text-[var(--accent)]">
                                ₦{paystackTotalNgn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                {selectedFiat !== 'NGN'
                                  ? ` (≈ ${formatFiat(computedUsdtFiat + serviceFeeFiat + paystackGatewayFeeFiat, selectedFiat)})`
                                  : ''}
                              </span>
                            </div>
                          </div>

                          {activePaystackCheckout ? (
                            <div className="bg-[var(--accent-soft)] border border-[var(--accent)]/40 rounded-md p-4 flex flex-col gap-3">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                                  <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
                                  <span>Paystack Checkout Ready</span>
                                </span>
                                <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                                  {activePaystackCheckout.reference}
                                </span>
                              </div>
                              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                                Complete your ₦{activePaystackCheckout.totalNgn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} payment (includes ₦{activePaystackCheckout.platformFeeNgn} Sprint fee + ₦{activePaystackCheckout.paystackFeeNgn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Paystack fee) on Paystack, then click Verify below to credit{' '}
                                <strong className="text-[var(--text-primary)]">
                                  {activePaystackCheckout.creditUsdt.toFixed(2)} USDT
                                </strong>
                                .
                              </p>
                              <div className="flex flex-wrap items-center gap-2">
                                <a
                                  href={
                                    isSafePaystackUrl(activePaystackCheckout.authorizationUrl)
                                      ? activePaystackCheckout.authorizationUrl
                                      : '#'
                                  }
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md transition-colors"
                                >
                                  <span>Open Paystack Checkout</span>
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                                <button
                                  type="button"
                                  disabled={verifyingRef}
                                  onClick={handleVerifyPaystackPayment}
                                  className="flex-1 py-2.5 px-4 text-xs font-bold bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  {verifyingRef ? 'Verifying...' : 'Verify Payment & Credit USDT'}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="submit"
                              disabled={paystackBusy}
                              className="w-full py-3 rounded-md text-sm font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {paystackBusy
                                ? 'Initializing Paystack...'
                                : `Pay via Paystack (₦${paystackTotalNgn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`}
                            </button>
                          )}
                        </>
                      )}
                    </form>
                  )}
                </>
              )}
            </div>
          ) : (
            /* SELL USDT FORM */
            <form onSubmit={handleSellSubmit} className="p-5 flex flex-col gap-4">
              {!web3Wallet ? (
                <div className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded-lg p-6 flex flex-col items-center text-center gap-3">
                  <Wallet className="w-6 h-6 text-[var(--accent)]" />
                  <div className="text-sm font-bold text-[var(--text-primary)]">Connect or Create a Wallet First</div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Connect your wallet and hold funded USDT to sell directly to your bank or fiat payout rail.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenWalletModal}
                    className="px-4 py-2 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md cursor-pointer"
                  >
                    Connect / Create Wallet
                  </button>
                </div>
              ) : (
                <>
                  <div className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus-within:border-[var(--accent)] rounded-md p-3.5 transition-colors">
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] mb-2">
                      <span>
                        You Sell ({usdtInputUnit === 'fiat' ? `${fiatCfg.code} ${fiatCfg.symbol}` : 'USDT'})
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (usdtInputUnit === 'usdt') {
                              setUsdtAmountInput(availableUSDT.toFixed(2));
                            } else {
                              setUsdtAmountInput(
                                usdToFiat(availableUSDT, selectedFiat).toFixed(fiatCfg.decimals)
                              );
                            }
                          }}
                          className="text-[var(--accent)] hover:underline font-mono cursor-pointer"
                        >
                          Max: {formatUSD(availableUSDT, 2)} USDT
                        </button>
                        {isLocalCurrency && (
                          <button
                            type="button"
                            onClick={() => {
                              if (usdtInputUnit === 'fiat') {
                                setUsdtInputUnit('usdt');
                                setUsdtAmountInput(
                                  computedUsdtQty > 0
                                    ? computedUsdtQty.toFixed(2)
                                    : minUsdtUsd.toFixed(2)
                                );
                              } else {
                                setUsdtInputUnit('fiat');
                                setUsdtAmountInput(
                                  computedUsdtFiat > 0
                                    ? computedUsdtFiat.toFixed(fiatCfg.decimals)
                                    : String(minUsdtLocal)
                                );
                              }
                            }}
                            className="text-[var(--text-primary)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] px-2 py-0.5 rounded font-mono cursor-pointer"
                          >
                            Switch to {usdtInputUnit === 'fiat' ? 'USDT' : selectedFiat}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={usdtAmountInput}
                        onChange={(e) => setUsdtAmountInput(e.target.value)}
                        placeholder={String(minUsdtLocal)}
                        className="w-full bg-transparent text-2xl font-mono font-bold text-[var(--text-primary)] tabular-nums focus:outline-none"
                      />
                      <span className="shrink-0 text-sm font-mono font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-strong)] px-3 py-1.5 rounded">
                        {usdtInputUnit === 'fiat' ? selectedFiat : 'USDT'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 pt-2.5 border-t border-[var(--border-subtle)] text-[11px] font-mono tabular-nums">
                      <span className={isUsdtBelowMin ? 'text-[var(--sell)]' : 'text-[var(--text-secondary)]'}>
                        Min: ${minUsdtUsd.toFixed(2)} USD
                        {isLocalCurrency ? ` (${formatFiat(minUsdtLocal, selectedFiat)})` : ''}
                      </span>
                      <span className="text-[var(--text-primary)]">
                        Payout:{' '}
                        <strong className="text-[var(--accent)]">
                          {formatFiat(computedUsdtFiat, selectedFiat)}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <label className="flex flex-col gap-1.5 text-xs">
                    <span className="text-[var(--text-secondary)]">Receive {fiatCfg.code} Payout Via</span>
                    <select
                      value={selectedSellRail}
                      onChange={(e) => setSelectedSellRail(e.target.value)}
                      className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded-md px-3 h-10 text-xs text-[var(--text-primary)]"
                    >
                      {fiatCfg.paymentRails.map((rail) => (
                        <option key={rail} value={rail} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                          {rail}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1.5 text-xs">
                    <span className="text-[var(--text-secondary)]">
                      Destination {selectedSellRail} Account / Wallet Number
                    </span>
                    <input
                      type="text"
                      value={payoutAccount}
                      onChange={(e) => setPayoutAccount(e.target.value)}
                      placeholder={fiatCfg.accountPlaceholder}
                      className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded-md px-3 h-10 text-xs font-mono text-[var(--text-primary)]"
                    />
                  </label>

                  <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-3 flex flex-col gap-1 text-xs font-mono tabular-nums">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-sans text-[var(--text-secondary)]">
                        Service Fee
                      </span>
                      <span className="text-[var(--text-primary)]">
                        ₦{sellCryptoFee.feeNgn.toLocaleString()}
                        {selectedFiat !== 'NGN'
                          ? ` (${formatFiat(sellCryptoFeeFiat, selectedFiat, 2)})`
                          : ''}
                      </span>
                    </div>
                    <div className="flex items-center justify-between font-bold">
                      <span className="font-sans text-[var(--text-primary)]">Net Payout</span>
                      <span className="text-[var(--accent)]">
                        {formatFiat(Math.max(0, computedUsdtFiat - sellCryptoFeeFiat), selectedFiat)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full py-3 rounded-md text-sm font-bold bg-[var(--sell)] hover:bg-[var(--sell-hover)] text-white transition-colors cursor-pointer"
                  >
                    Sell {computedUsdtQty > 0 ? computedUsdtQty.toFixed(2) : '0.00'} USDT for{' '}
                    {formatFiat(Math.max(0, computedUsdtFiat - sellCryptoFeeFiat), selectedFiat)}
                  </button>
                </>
              )}
            </form>
          )}
        </section>

        {/* RIGHT COLUMN: Instant In-App Convert (USD/USDT <-> BTC from $6.08 USD · Other Crypto from $3.04 USD) */}
        <section className="lg:col-span-6 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-[var(--accent)]" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Instant Convert (USD / USDT ↔ Crypto)
              </h2>
            </div>
            <span className="text-[11px] font-mono text-[var(--accent)] font-semibold tabular-nums">
              {involvesBTC
                ? `BTC Min: $${minBtcUsd.toFixed(2)} USD${isLocalCurrency ? ` (${formatFiat(minBtcLocal, selectedFiat)})` : ''}`
                : `Altcoin Min: $${minAltUsd.toFixed(2)} USD${isLocalCurrency ? ` (${formatFiat(minAltLocal, selectedFiat)})` : ''}`}
            </span>
          </div>

          <form onSubmit={handleConvertSubmit} className="p-5 flex flex-col gap-4">
            {/* FROM Box */}
            <div className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus-within:border-[var(--accent)] rounded-md p-3.5 transition-colors">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)] mb-2">
                <span>
                  From ({fromAsset === 'USDT' ? 'USD / USDT' : fromAsset}) · Avail:{' '}
                  <span className="font-mono text-[var(--text-primary)] tabular-nums">
                    {fromAvailable.toFixed(fromAsset === 'USDT' || fromAsset === 'USDC' ? 2 : 6)}{' '}
                    {fromAsset}
                  </span>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (convertInputUnit === 'fiat') {
                        setConvertAmountInput(
                          usdToFiat(fromAvailable * fromPriceUSD, selectedFiat).toFixed(
                            fiatCfg.decimals
                          )
                        );
                      } else {
                        setConvertAmountInput(
                          fromAvailable.toFixed(fromAsset === 'USDT' || fromAsset === 'USDC' ? 2 : 6)
                        );
                      }
                    }}
                    className="text-[var(--accent)] hover:underline font-mono cursor-pointer"
                  >
                    Max
                  </button>
                  {(isLocalCurrency || fromAsset !== 'USDT') && (
                    <button
                      type="button"
                      onClick={() => {
                        if (convertInputUnit === 'fiat') {
                          setConvertInputUnit('asset');
                          setConvertAmountInput(
                            convertFromAmount > 0
                              ? convertFromAmount.toFixed(
                                  fromAsset === 'USDT' || fromAsset === 'USDC' ? 2 : 6
                                )
                              : (minConvertUsd / fromPriceUSD).toFixed(
                                  fromAsset === 'USDT' || fromAsset === 'USDC' ? 2 : 6
                                )
                          );
                        } else {
                          setConvertInputUnit('fiat');
                          setConvertAmountInput(
                            convertFiatEquiv > 0
                              ? convertFiatEquiv.toFixed(fiatCfg.decimals)
                              : String(minConvertLocal)
                          );
                        }
                      }}
                      className="text-[var(--text-primary)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] px-2 py-0.5 rounded font-mono cursor-pointer"
                    >
                      Enter in{' '}
                      {convertInputUnit === 'fiat'
                        ? fromAsset === 'USDT'
                          ? 'USD'
                          : fromAsset
                        : selectedFiat}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <input
                    ref={convertInputRef}
                    type="number"
                    step="any"
                    min="0"
                    value={convertAmountInput}
                    onChange={(e) => setConvertAmountInput(e.target.value)}
                    placeholder={
                      convertInputUnit === 'fiat'
                        ? String(minConvertLocal)
                        : minConvertUsd.toFixed(2)
                    }
                    className="w-full bg-transparent text-2xl font-mono font-bold text-[var(--text-primary)] tabular-nums focus:outline-none"
                  />
                  <div className="text-[11px] font-mono text-[var(--text-secondary)] tabular-nums mt-0.5">
                    ≈ <span className="text-[var(--text-primary)]">${convertUsdValue.toFixed(2)} USD</span>
                    {fromAsset !== 'USDT' && (
                      <span>
                        {' '}
                        ({convertFromAmount.toFixed(6)} {fromAsset})
                      </span>
                    )}
                    {isLocalCurrency && (
                      <span className="text-[var(--text-muted)]">
                        {' '}
                        · {formatFiat(convertFiatEquiv, selectedFiat)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-md px-2.5 py-1.5">
                  <CoinIcon symbol={fromAsset} size={20} />
                  <select
                    aria-label="From asset"
                    value={fromAsset}
                    onChange={(e) => {
                      const next = e.target.value as CryptoSymbol;
                      setFromAsset(next);
                      if (next === toAsset) {
                        setToAsset(next === 'USDT' ? 'BTC' : 'USDT');
                      }
                    }}
                    className="bg-transparent text-xs font-mono font-bold text-[var(--text-primary)] focus:outline-none cursor-pointer"
                  >
                    <option value="USDT" className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                      USD / USDT
                    </option>
                    {CONVERTIBLE_CRYPTOS.map((sym) => (
                      <option key={sym} value={sym} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                        {sym}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Quick Presets */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                <span className={isConvertBelowMin ? 'text-[var(--sell)]' : 'text-[var(--text-secondary)]'}>
                  {involvesBTC
                    ? `Min for BTC: $${minBtcUsd.toFixed(2)} USD${isLocalCurrency ? ` (${formatFiat(minBtcLocal, selectedFiat)})` : ''}`
                    : `Min for ${toAsset === 'USDT' ? fromAsset : toAsset}: $${minAltUsd.toFixed(2)} USD${isLocalCurrency ? ` (${formatFiat(minAltLocal, selectedFiat)})` : ''}`}
                </span>
                <span className="text-[var(--text-muted)]">
                  {convertInputUnit === 'fiat' ? `${selectedFiat} input` : `${fromAsset} input`}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {convertPresetsNGN.map((ngnVal) => {
                  const localVal = getMinFiatAmount(ngnVal, selectedFiat);
                  const usdVal = ngnToUsd(ngnVal);
                  const assetVal = usdVal / fromPriceUSD;
                  return (
                    <button
                      key={ngnVal}
                      type="button"
                      onClick={() => {
                        if (convertInputUnit === 'fiat') {
                          setConvertAmountInput(String(localVal));
                        } else {
                          setConvertAmountInput(
                            fromAsset === 'USDT' || fromAsset === 'USDC'
                              ? assetVal.toFixed(2)
                              : assetVal.toFixed(6)
                          );
                        }
                      }}
                      className="py-1.5 px-2 text-[11px] font-mono tabular-nums bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-primary)] rounded transition-colors cursor-pointer"
                    >
                      {formatFiat(localVal, selectedFiat)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Swap Direction Divider */}
            <div className="flex items-center gap-3 -my-1">
              <div className="h-px flex-1 bg-[var(--border-subtle)]" />
              <button
                type="button"
                onClick={handleSwapConvertDirection}
                aria-label="Swap convert direction"
                className="w-8 h-8 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--accent)] flex items-center justify-center transition-colors cursor-pointer"
              >
                <ArrowDownUp className="w-4 h-4" />
              </button>
              <div className="h-px flex-1 bg-[var(--border-subtle)]" />
            </div>

            {/* TO Box */}
            <div className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded-md p-3.5">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] mb-2">
                <span>You Receive (Estimated · Zero Slippage)</span>
                <span className="font-mono tabular-nums">
                  Current:{' '}
                  {totalBalanceOf(toAsset).toFixed(toAsset === 'USDT' || toAsset === 'USDC' ? 2 : 6)}{' '}
                  {toAsset}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-2xl font-mono font-bold text-[var(--accent)] tabular-nums truncate">
                    {convertToAmount > 0
                      ? convertToAmount.toFixed(toAsset === 'USDT' || toAsset === 'USDC' ? 2 : 6)
                      : '0.000000'}
                  </div>
                  <div className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums mt-0.5">
                    1 {toAsset === 'USDT' ? fromAsset : toAsset} = $
                    {formatUSD(
                      toAsset === 'USDT' ? fromPriceUSD : toPriceUSD,
                      (toAsset === 'USDT' ? fromPriceUSD : toPriceUSD) < 5 ? 4 : 2
                    )}
                    {isLocalCurrency && (
                      <span>
                        {' '}
                        (
                        {formatFiat(
                          usdToFiat(toAsset === 'USDT' ? fromPriceUSD : toPriceUSD, selectedFiat),
                          selectedFiat
                        )}
                        )
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-md px-2.5 py-1.5">
                  <CoinIcon symbol={toAsset} size={20} />
                  <select
                    aria-label="To asset"
                    value={toAsset}
                    onChange={(e) => {
                      const next = e.target.value as CryptoSymbol;
                      setToAsset(next);
                      if (next === fromAsset) {
                        setFromAsset(next === 'USDT' ? 'BTC' : 'USDT');
                      }
                      const nextMin =
                        next === 'BTC' || fromAsset === 'BTC'
                          ? MIN_CONVERT_BTC_NGN
                          : MIN_CONVERT_OTHER_NGN;
                      if (convertInputUnit === 'fiat') {
                        setConvertAmountInput(String(getMinFiatAmount(nextMin, selectedFiat)));
                      }
                    }}
                    className="bg-transparent text-xs font-mono font-bold text-[var(--text-primary)] focus:outline-none cursor-pointer"
                  >
                    {CONVERTIBLE_CRYPTOS.map((sym) => (
                      <option key={sym} value={sym} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                        {sym}
                      </option>
                    ))}
                    <option value="USDT" className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                      USD / USDT
                    </option>
                  </select>
                </div>
              </div>
            </div>

            {/* Conversion Summary */}
            <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-3 flex flex-col gap-1.5 text-xs font-mono tabular-nums">
              <div className="flex items-center justify-between">
                <span className="font-sans text-[var(--text-secondary)]">Conversion Value</span>
                <span className="text-[var(--text-primary)]">
                  ${convertUsdValue.toFixed(2)} USD
                  {isLocalCurrency ? ` · ${formatFiat(convertFiatEquiv, selectedFiat)}` : ''}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-sans text-[var(--text-secondary)]">Minimum Threshold</span>
                <span className="text-[var(--accent)] font-semibold">
                  ${minConvertUsd.toFixed(2)} USD
                  {isLocalCurrency ? ` (${formatFiat(minConvertLocal, selectedFiat)})` : ''}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-sans text-[var(--text-secondary)]">
                  Swap Fee
                </span>
                <span className="text-[var(--text-primary)] font-semibold">
                  ₦{convertFee.feeNgn.toLocaleString()}
                  {selectedFiat !== 'NGN'
                    ? ` (${formatFiat(convertFeeFiat, selectedFiat, 2)})`
                    : ''}
                </span>
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-3 rounded-md text-sm font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] transition-colors cursor-pointer"
            >
              Convert {fromAsset === 'USDT' ? 'USD/USDT' : fromAsset} to{' '}
              {toAsset === 'USDT' ? 'USD/USDT' : toAsset}
            </button>
          </form>
        </section>
      </div>

      {/* Meme Token & Custom Contract Swap Hub */}
      <MemeTokenSwapModal
        web3Wallet={web3Wallet}
        onOpenWalletModal={onOpenWalletModal}
        onNotify={onNotify}
        onSelectTokenForConvert={(sym) => {
          setToAsset(sym);
        }}
      />

      {/* Live Quick-Convert Market Strip */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Live Rates
          </h2>
          <span className="text-xs text-[var(--text-secondary)]">
            Click any asset to pre-fill instant conversion from your USD / USDT balance
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[var(--text-muted)] border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
              <tr>
                <th className="py-2.5 px-4 font-medium">Asset</th>
                <th className="py-2.5 px-4 font-medium text-right">Live Price (USD)</th>
                {isLocalCurrency && (
                  <th className="py-2.5 px-4 font-medium text-right">
                    Live Price ({selectedFiat})
                  </th>
                )}
                <th className="py-2.5 px-4 font-medium text-right">24h</th>
                <th className="py-2.5 px-4 font-medium text-right">Min Convert</th>
                <th className="py-2.5 px-4 font-medium text-right">Your Balance</th>
                <th className="py-2.5 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
              {markets.map((m) => {
                const isBtc = m.base === 'BTC';
                const minNgn = isBtc ? MIN_CONVERT_BTC_NGN : MIN_CONVERT_OTHER_NGN;
                const minUsd = ngnToUsd(minNgn);
                const minLoc = getMinFiatAmount(minNgn, selectedFiat);
                const holding = totalBalanceOf(m.base);
                const up = m.change24h >= 0;
                return (
                  <tr key={m.symbol} className="hover:bg-[var(--bg-hover)] transition-colors">
                    <td className="py-3 px-4 font-sans">
                      <div className="flex items-center gap-2.5">
                        <CoinIcon symbol={m.base} size={22} />
                        <div>
                          <div className="font-semibold text-[var(--text-primary)]">{m.base}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">{m.name}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right text-[var(--text-primary)] font-semibold">
                      ${formatUSD(m.price, m.priceDecimals)}
                    </td>
                    {isLocalCurrency && (
                      <td className="py-3 px-4 text-right text-[var(--text-secondary)]">
                        {formatFiat(usdToFiat(m.price, selectedFiat), selectedFiat)}
                      </td>
                    )}
                    <td
                      className={`py-3 px-4 text-right font-semibold ${
                        up ? 'text-[var(--accent)]' : 'text-[var(--sell)]'
                      }`}
                    >
                      {up ? '+' : ''}
                      {m.change24h.toFixed(2)}%
                    </td>
                    <td className="py-3 px-4 text-right text-[var(--accent)] font-medium">
                      ${minUsd.toFixed(2)} USD
                      {isLocalCurrency ? ` (${formatFiat(minLoc, selectedFiat)})` : ''}
                    </td>
                    <td className="py-3 px-4 text-right text-[var(--text-primary)]">
                      {holding.toFixed(m.qtyDecimals > 4 ? 5 : 4)} {m.base}
                    </td>
                    <td className="py-3 px-4 text-right font-sans">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleSelectConvertTarget(m.base)}
                          className="inline-flex items-center gap-1 text-[var(--accent)] hover:text-[var(--accent-hover)] font-semibold cursor-pointer"
                        >
                          <span>Convert</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenTradeChart(m.symbol)}
                          className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          Chart
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bottom Activity Ledger: Conversions & USDT Payment Orders (only shown when user is active) */}
      {web3Wallet && (
        <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg overflow-hidden">
        <div className="px-5 pt-3 border-b border-[var(--border-subtle)] flex items-center gap-6">
          <button
            type="button"
            onClick={() => setActivityTab('conversions')}
            className={`relative pb-3 text-xs font-semibold cursor-pointer ${
              activityTab === 'conversions'
                ? 'text-[var(--text-primary)] font-bold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Recent Conversions ({conversions.length})
            {activityTab === 'conversions' && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--accent)]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setActivityTab('usdt')}
            className={`relative pb-3 text-xs font-semibold cursor-pointer ${
              activityTab === 'usdt'
                ? 'text-[var(--text-primary)] font-bold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Payment Orders &amp; Sales ({usdtCashTransactions.length})
            {activityTab === 'usdt' && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--accent)]" />
            )}
          </button>
        </div>

        {activityTab === 'conversions' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Reference / Time</th>
                  <th className="py-2.5 px-4 font-medium">Pair</th>
                  <th className="py-2.5 px-4 font-medium text-right">Spent</th>
                  <th className="py-2.5 px-4 font-medium text-right">Received</th>
                  <th className="py-2.5 px-4 font-medium text-right">
                    {isLocalCurrency ? `Value (USD / ${selectedFiat})` : 'Value (USD)'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
                {conversions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center font-sans text-[var(--text-muted)]">
                      No conversions yet. Deposit funds first, then convert USD/USDT to BTC (from ${minBtcUsd.toFixed(2)}) or altcoins (from ${minAltUsd.toFixed(2)}).
                    </td>
                  </tr>
                ) : (
                  conversions.slice(0, 12).map((c) => (
                    <tr key={c.id} className="hover:bg-[var(--bg-hover)]">
                      <td className="py-3 px-4">
                        <div className="text-[var(--text-primary)]">{c.id}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {new Date(c.timestamp).toLocaleString()}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[var(--text-primary)] font-semibold">
                        {c.fromAsset} → {c.toAsset}
                      </td>
                      <td className="py-3 px-4 text-right text-[var(--text-secondary)]">
                        {c.fromAmount.toFixed(c.fromAsset === 'USDT' || c.fromAsset === 'USDC' ? 2 : 6)}{' '}
                        {c.fromAsset}
                      </td>
                      <td className="py-3 px-4 text-right text-[var(--accent)] font-semibold">
                        +{c.toAmount.toFixed(c.toAsset === 'USDT' || c.toAsset === 'USDC' ? 2 : 6)}{' '}
                        {c.toAsset}
                      </td>
                      <td className="py-3 px-4 text-right text-[var(--text-primary)]">
                        ${c.usdValue.toFixed(2)} USD
                        {isLocalCurrency && (
                          <span className="text-[var(--text-secondary)]">
                            {' '}
                            · {formatFiat(usdToFiat(c.usdValue, selectedFiat), selectedFiat)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Reference / Time</th>
                  <th className="py-2.5 px-4 font-medium">Type</th>
                  <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-4 font-medium">Details</th>
                  <th className="py-2.5 px-4 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
                {usdtCashTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center font-sans text-[var(--text-muted)]">
                      No deposit or sell orders yet.
                    </td>
                  </tr>
                ) : (
                  usdtCashTransactions.slice(0, 12).map((tx) => (
                    <tr key={tx.id} className="hover:bg-[var(--bg-hover)]">
                      <td className="py-3 px-4">
                        <div className="text-[var(--text-primary)]">{tx.id}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {new Date(tx.timestamp).toLocaleString()}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-sans text-[var(--text-primary)]">
                        {tx.type === 'fiat_sell' ? 'Sell USDT' : 'Card / Fiat Order'}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-semibold ${
                          tx.status === 'Pending Payment'
                            ? 'text-[var(--warning)]'
                            : tx.type === 'fiat_sell'
                            ? 'text-[var(--sell)]'
                            : 'text-[var(--accent)]'
                        }`}
                      >
                        {tx.type === 'fiat_sell' ? '-' : '+'}
                        {tx.amount.toFixed(2)} {tx.asset}
                      </td>
                      <td className="py-3 px-4 font-sans text-[var(--text-secondary)]">{tx.note}</td>
                      <td
                        className={`py-3 px-4 text-right font-sans font-medium ${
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
        )}
        </section>
      )}
    </div>
  );
};
