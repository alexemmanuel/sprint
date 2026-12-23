import React, { useEffect, useState } from 'react';
import {
  FiatCurrencyCode,
  MarketMode,
  MarketPair,
  OrderSide,
  OrderType,
  WalletBalance,
} from '../types/exchange';
import { MIN_USDT_FIAT_NGN, formatFiat, formatUSD, getMinFiatAmount, usdToFiat } from '../data/markets';
import { ActionResult, PlaceOrderInput } from '../hooks/useExchangeState';

interface OrderEntryPanelProps {
  selectedFiat: FiatCurrencyCode;
  pair: MarketPair;
  mode: MarketMode;
  balances: WalletBalance[];
  externalPrice: number | null;
  onPlaceOrder: (input: PlaceOrderInput) => ActionResult;
  onNotify: (msg: string, tone: 'success' | 'error') => void;
  onGoToP2P: () => void;
}

const LEVERAGE_PRESETS = [1, 5, 10, 20, 50];
const PERCENT_PRESETS = [25, 50, 75, 100];

export const OrderEntryPanel: React.FC<OrderEntryPanelProps> = ({
  selectedFiat,
  pair,
  mode,
  balances,
  externalPrice,
  onPlaceOrder,
  onNotify,
  onGoToP2P,
}) => {
  const [side, setSide] = useState<OrderSide>('buy');
  const [orderType, setOrderType] = useState<OrderType>('limit');
  const [marginMode, setMarginMode] = useState<'Cross' | 'Isolated'>('Cross');
  const [leverage, setLeverage] = useState<number>(10);
  const [priceInput, setPriceInput] = useState<string>(pair.price.toFixed(pair.priceDecimals));
  const [triggerInput, setTriggerInput] = useState<string>('');
  const [qtyInput, setQtyInput] = useState<string>('');
  const [useTpSl, setUseTpSl] = useState<boolean>(false);
  const [tpInput, setTpInput] = useState<string>('');
  const [slInput, setSlInput] = useState<string>('');

  // Sync default limit price when pair switches
  useEffect(() => {
    setPriceInput(pair.price.toFixed(pair.priceDecimals));
    setQtyInput('');
  }, [pair.symbol, pair.priceDecimals]);

  // Apply price clicked from Order Book
  useEffect(() => {
    if (externalPrice !== null) {
      setPriceInput(externalPrice.toFixed(pair.priceDecimals));
      if (orderType === 'market') setOrderType('limit');
    }
  }, [externalPrice, pair.priceDecimals]);

  const usdtBalance = balances.find((b) => b.symbol === 'USDT')?.trading ?? 0;
  const baseBalance = balances.find((b) => b.symbol === pair.base)?.trading ?? 0;

  const effectivePrice =
    orderType === 'market' ? pair.price : Math.max(0, parseFloat(priceInput) || 0);
  const qtyNum = Math.max(0, parseFloat(qtyInput) || 0);
  const orderValueUSDT = effectivePrice * qtyNum;
  const requiredMargin = mode === 'perpetual' ? orderValueUSDT / leverage : orderValueUSDT;
  const estimatedFee = orderValueUSDT * (mode === 'perpetual' ? 0.00055 : 0.001);

  const handlePercentClick = (pct: number) => {
    const ratio = pct / 100;
    if (effectivePrice <= 0) return;

    if (mode === 'perpetual') {
      const usableMargin = usdtBalance * 0.98 * ratio;
      const qty = (usableMargin * leverage) / effectivePrice;
      setQtyInput(qty.toFixed(pair.qtyDecimals));
    } else if (side === 'buy') {
      const usableUsdt = usdtBalance * 0.995 * ratio;
      const qty = usableUsdt / effectivePrice;
      setQtyInput(qty.toFixed(pair.qtyDecimals));
    } else {
      const qty = baseBalance * ratio;
      setQtyInput(qty.toFixed(pair.qtyDecimals));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onPlaceOrder({
      pair,
      mode,
      side,
      type: orderType,
      price: effectivePrice,
      triggerPrice: orderType === 'conditional' ? parseFloat(triggerInput) || undefined : undefined,
      quantity: qtyNum,
      leverage,
      marginMode,
      takeProfit: useTpSl && tpInput ? parseFloat(tpInput) : undefined,
      stopLoss: useTpSl && slInput ? parseFloat(slInput) : undefined,
    });
    onNotify(res.message, res.ok ? 'success' : 'error');
    if (res.ok) {
      setQtyInput('');
    }
  };

  const primaryActionLabel =
    mode === 'perpetual'
      ? side === 'buy'
        ? `Open Long ${pair.base}`
        : `Open Short ${pair.base}`
      : side === 'buy'
      ? `Buy ${pair.base}`
      : `Sell ${pair.base}`;

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col bg-[var(--bg-surface)] border-t lg:border-t-0 lg:border-l border-[var(--border-subtle)] p-4 gap-3.5"
    >
      {/* Perpetual Margin & Leverage Bar */}
      {mode === 'perpetual' && (
        <div className="flex items-center justify-between gap-2 pb-1">
          <div className="flex items-center bg-[var(--bg-elevated)] p-0.5 rounded border border-[var(--border-subtle)]">
            {(['Cross', 'Isolated'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMarginMode(m)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                  marginMode === m
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            {LEVERAGE_PRESETS.map((lev) => (
              <button
                key={lev}
                type="button"
                onClick={() => setLeverage(lev)}
                className={`px-1.5 py-1 text-[11px] font-mono rounded transition-colors cursor-pointer ${
                  leverage === lev
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-bold'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {lev}x
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Buy / Sell Segmented Switch */}
      <div className="grid grid-cols-2 gap-1.5 bg-[var(--bg-elevated)] p-1 rounded-md border border-[var(--border-subtle)]">
        <button
          type="button"
          onClick={() => setSide('buy')}
          className={`py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
            side === 'buy'
              ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          {mode === 'perpetual' ? 'Long' : 'Buy'}
        </button>
        <button
          type="button"
          onClick={() => setSide('sell')}
          className={`py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
            side === 'sell'
              ? 'bg-[var(--sell)] text-white'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          {mode === 'perpetual' ? 'Short' : 'Sell'}
        </button>
      </div>

      {/* Order Type Selector */}
      <div className="flex items-center gap-4 border-b border-[var(--border-subtle)] pb-2">
        {(['limit', 'market', 'conditional'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setOrderType(t)}
            className={`text-xs font-semibold capitalize transition-colors cursor-pointer ${
              orderType === t
                ? 'text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Available Balance */}
      <div className="flex items-center justify-between text-xs">
        <span className="text-[var(--text-secondary)]">Available</span>
        <span className="font-mono tabular-nums text-[var(--text-primary)]">
          {mode === 'spot' && side === 'sell'
            ? `${baseBalance.toFixed(pair.qtyDecimals)} ${pair.base}`
            : `${formatUSD(usdtBalance, 2)} USDT`}
        </span>
      </div>

      {/* Conditional Trigger Price */}
      {orderType === 'conditional' && (
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-[var(--text-secondary)]">Trigger Price (USDT)</span>
          <div className="flex items-center bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus-within:border-[var(--accent)] rounded px-3 h-10">
            <input
              type="number"
              step="any"
              value={triggerInput}
              onChange={(e) => setTriggerInput(e.target.value)}
              placeholder={pair.price.toFixed(pair.priceDecimals)}
              className="w-full bg-transparent text-xs font-mono tabular-nums text-[var(--text-primary)] focus:outline-none"
            />
            <span className="text-[11px] text-[var(--text-muted)] ml-2">USDT</span>
          </div>
        </label>
      )}

      {/* Order Price */}
      <label className="flex flex-col gap-1">
        <span className="text-[11px] text-[var(--text-secondary)]">Order Price</span>
        <div className="flex items-center bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus-within:border-[var(--accent)] rounded px-3 h-10">
          {orderType === 'market' ? (
            <span className="w-full text-xs text-[var(--text-secondary)]">Market Price (Best Ask/Bid)</span>
          ) : (
            <input
              type="number"
              step="any"
              value={priceInput}
              onChange={(e) => setPriceInput(e.target.value)}
              className="w-full bg-transparent text-xs font-mono tabular-nums text-[var(--text-primary)] focus:outline-none"
            />
          )}
          <span className="text-[11px] text-[var(--text-muted)] ml-2">USDT</span>
        </div>
      </label>

      {/* Quantity */}
      <label className="flex flex-col gap-1">
        <span className="text-[11px] text-[var(--text-secondary)]">Quantity</span>
        <div className="flex items-center bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus-within:border-[var(--accent)] rounded px-3 h-10">
          <input
            type="number"
            step="any"
            value={qtyInput}
            onChange={(e) => setQtyInput(e.target.value)}
            placeholder="0.00"
            className="w-full bg-transparent text-xs font-mono tabular-nums text-[var(--text-primary)] focus:outline-none"
          />
          <span className="text-[11px] text-[var(--text-muted)] ml-2">{pair.base}</span>
        </div>
      </label>

      {/* Quick Allocation Buttons */}
      <div className="grid grid-cols-4 gap-1.5">
        {PERCENT_PRESETS.map((pct) => (
          <button
            key={pct}
            type="button"
            onClick={() => handlePercentClick(pct)}
            className="py-1.5 text-[11px] font-mono text-[var(--text-secondary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] rounded transition-colors cursor-pointer"
          >
            {pct}%
          </button>
        ))}
      </div>

      {/* TP/SL Option for Perpetual */}
      {mode === 'perpetual' && (
        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={useTpSl}
              onChange={(e) => setUseTpSl(e.target.checked)}
              className="accent-[var(--accent)] rounded"
            />
            <span>Take Profit / Stop Loss</span>
          </label>
          {useTpSl && (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step="any"
                value={tpInput}
                onChange={(e) => setTpInput(e.target.value)}
                placeholder="TP Price"
                className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded px-2.5 h-9 text-xs font-mono tabular-nums text-[var(--text-primary)] focus:outline-none"
              />
              <input
                type="number"
                step="any"
                value={slInput}
                onChange={(e) => setSlInput(e.target.value)}
                placeholder="SL Price"
                className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--sell)] rounded px-2.5 h-9 text-xs font-mono tabular-nums text-[var(--text-primary)] focus:outline-none"
              />
            </div>
          )}
        </div>
      )}

      {/* Order Value & Cost Summary */}
      <div className="flex flex-col gap-1.5 pt-2 border-t border-[var(--border-subtle)] text-xs">
        <div className="flex items-center justify-between">
          <span className="text-[var(--text-secondary)]">Order Value</span>
          <span className="font-mono tabular-nums text-[var(--text-primary)]">
            {formatUSD(orderValueUSDT, 2)} USDT
          </span>
        </div>
        {selectedFiat !== 'USD' && (
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-secondary)]">{selectedFiat} Equivalent</span>
            <span className="font-mono tabular-nums text-[var(--text-secondary)]">
              ≈ {formatFiat(usdToFiat(orderValueUSDT, selectedFiat), selectedFiat, selectedFiat === 'NGN' ? 0 : 2)}
            </span>
          </div>
        )}
        {mode === 'perpetual' && (
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-secondary)]">Initial Margin ({leverage}x)</span>
            <span className="font-mono tabular-nums text-[var(--text-primary)]">
              {formatUSD(requiredMargin, 2)} USDT
            </span>
          </div>
        )}
        <div className="flex items-center justify-between">
          <span className="text-[var(--text-secondary)]">Est. Fee</span>
          <span className="font-mono tabular-nums text-[var(--text-secondary)]">
            {estimatedFee.toFixed(4)} USDT
          </span>
        </div>
      </div>

      {/* Primary Submit CTA */}
      <button
        type="submit"
        className={`w-full py-2.5 text-sm font-semibold rounded-md transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
          side === 'buy'
            ? 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)]'
            : 'bg-[var(--sell)] hover:bg-[var(--sell-hover)] text-white'
        }`}
      >
        {primaryActionLabel}
      </button>

      {/* Direct USDT Funding Link */}
      <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs">
        <span className="text-[var(--text-secondary)]">Need more USDT?</span>
        <button
          type="button"
          onClick={onGoToP2P}
          className="text-[var(--accent)] hover:text-[var(--accent-hover)] font-semibold cursor-pointer whitespace-nowrap"
        >
          Deposit from {formatFiat(getMinFiatAmount(MIN_USDT_FIAT_NGN, selectedFiat), selectedFiat)} →
        </button>
      </div>
    </form>
  );
};
