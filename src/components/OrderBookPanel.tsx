import React, { useMemo, useState } from 'react';
import { FiatCurrencyCode, MarketPair, MarketTrade, OrderBookLevel } from '../types/exchange';
import { formatFiat, formatUSD, usdToFiat } from '../data/markets';

interface OrderBookPanelProps {
  selectedFiat: FiatCurrencyCode;
  pair: MarketPair;
  asks: OrderBookLevel[];
  bids: OrderBookLevel[];
  recentTrades: MarketTrade[];
  onSelectPrice: (price: number) => void;
}

export const OrderBookPanel: React.FC<OrderBookPanelProps> = ({
  selectedFiat,
  pair,
  asks,
  bids,
  recentTrades,
  onSelectPrice,
}) => {
  const [tab, setTab] = useState<'book' | 'trades'>('book');

  const maxAskTotal = useMemo(
    () => Math.max(...asks.map((a) => a.total), 0.0001),
    [asks]
  );
  const maxBidTotal = useMemo(
    () => Math.max(...bids.map((b) => b.total), 0.0001),
    [bids]
  );

  const isPriceUp = pair.price >= pair.prevPrice;

  const spread = useMemo(() => {
    if (asks.length === 0 || bids.length === 0) return null;
    const lowestAsk = asks[asks.length - 1].price;
    const highestBid = bids[0].price;
    const diff = Math.max(0, lowestAsk - highestBid);
    const pct = highestBid > 0 ? (diff / highestBid) * 100 : 0;
    return { diff, pct };
  }, [asks, bids]);

  return (
    <div className="flex flex-col bg-[var(--bg-surface)] h-full min-h-[430px] border-t lg:border-t-0 lg:border-l border-[var(--border-subtle)]">
      {/* Tab Header */}
      <div className="flex items-center gap-4 px-3 h-10 border-b border-[var(--border-subtle)]">
        <button
          type="button"
          onClick={() => setTab('book')}
          className={`text-xs font-semibold h-full relative transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            tab === 'book'
              ? 'text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          Order Book
          {tab === 'book' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--accent)]" />}
        </button>
        <button
          type="button"
          onClick={() => setTab('trades')}
          className={`text-xs font-semibold h-full relative transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            tab === 'trades'
              ? 'text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          Recent Trades
          {tab === 'trades' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--accent)]" />}
        </button>
      </div>

      {tab === 'book' ? (
        <div className="flex flex-col flex-1 text-[11px] font-mono tabular-nums">
          {/* Column headers */}
          <div className="grid grid-cols-3 px-3 py-1.5 text-[var(--text-muted)] font-sans text-[11px]">
            <span>Price (USDT)</span>
            <span className="text-right">Qty ({pair.base})</span>
            <span className="text-right">Total</span>
          </div>

          {/* Asks (Sell orders) */}
          <div className="flex flex-col justify-end flex-1 overflow-hidden">
            {asks.slice(-9).map((level, idx) => {
              const depthPct = Math.min(100, (level.total / maxAskTotal) * 100);
              return (
                <button
                  key={`ask-${idx}-${level.price}`}
                  type="button"
                  onClick={() => onSelectPrice(level.price)}
                  className="relative grid grid-cols-3 px-3 py-[3px] hover:bg-[var(--bg-hover)] transition-colors text-left cursor-pointer"
                >
                  <span
                    aria-hidden="true"
                    style={{ width: `${depthPct}%` }}
                    className="absolute right-0 top-0 bottom-0 bg-[var(--sell)]/12 pointer-events-none"
                  />
                  <span className="relative z-10 text-[var(--sell)]">
                    {formatUSD(level.price, pair.priceDecimals)}
                  </span>
                  <span className="relative z-10 text-right text-[var(--text-primary)]">
                    {level.quantity.toFixed(pair.qtyDecimals)}
                  </span>
                  <span className="relative z-10 text-right text-[var(--text-secondary)]">
                    {level.total.toFixed(pair.qtyDecimals)}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Mid Price & Spread */}
          <div className="flex items-center justify-between px-3 py-2 my-0.5 bg-[var(--bg-elevated)] border-y border-[var(--border-subtle)]">
            <div className="flex items-baseline gap-2">
              <span
                className={`text-sm font-bold ${isPriceUp ? 'text-[var(--accent)]' : 'text-[var(--sell)]'}`}
              >
                ${formatUSD(pair.price, pair.priceDecimals)}
              </span>
              {selectedFiat !== 'USD' && (
                <span className="text-[10px] text-[var(--text-secondary)]">
                  ≈ {formatFiat(usdToFiat(pair.price, selectedFiat), selectedFiat, selectedFiat === 'NGN' ? 0 : 2)}
                </span>
              )}
            </div>
            {spread && (
              <span className="text-[10px] text-[var(--text-muted)]">
                Spread {spread.pct.toFixed(3)}%
              </span>
            )}
          </div>

          {/* Bids (Buy orders) */}
          <div className="flex flex-col flex-1 overflow-hidden">
            {bids.slice(0, 9).map((level, idx) => {
              const depthPct = Math.min(100, (level.total / maxBidTotal) * 100);
              return (
                <button
                  key={`bid-${idx}-${level.price}`}
                  type="button"
                  onClick={() => onSelectPrice(level.price)}
                  className="relative grid grid-cols-3 px-3 py-[3px] hover:bg-[var(--bg-hover)] transition-colors text-left cursor-pointer"
                >
                  <span
                    aria-hidden="true"
                    style={{ width: `${depthPct}%` }}
                    className="absolute right-0 top-0 bottom-0 bg-[var(--accent)]/12 pointer-events-none"
                  />
                  <span className="relative z-10 text-[var(--accent)]">
                    {formatUSD(level.price, pair.priceDecimals)}
                  </span>
                  <span className="relative z-10 text-right text-[var(--text-primary)]">
                    {level.quantity.toFixed(pair.qtyDecimals)}
                  </span>
                  <span className="relative z-10 text-right text-[var(--text-secondary)]">
                    {level.total.toFixed(pair.qtyDecimals)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex flex-col flex-1 text-[11px] font-mono tabular-nums overflow-y-auto max-h-[420px]">
          <div className="grid grid-cols-3 px-3 py-1.5 text-[var(--text-muted)] font-sans text-[11px] sticky top-0 bg-[var(--bg-surface)]">
            <span>Price (USDT)</span>
            <span className="text-right">Qty ({pair.base})</span>
            <span className="text-right">Time</span>
          </div>
          {recentTrades.map((trade) => {
            const d = new Date(trade.time);
            const timeStr = d.toTimeString().slice(0, 8);
            return (
              <button
                key={trade.id}
                type="button"
                onClick={() => onSelectPrice(trade.price)}
                className="grid grid-cols-3 px-3 py-1 hover:bg-[var(--bg-hover)] transition-colors text-left cursor-pointer"
              >
                <span className={trade.isBuyerMaker ? 'text-[var(--sell)]' : 'text-[var(--accent)]'}>
                  {formatUSD(trade.price, pair.priceDecimals)}
                </span>
                <span className="text-right text-[var(--text-primary)]">
                  {trade.quantity.toFixed(pair.qtyDecimals)}
                </span>
                <span className="text-right text-[var(--text-secondary)]">{timeStr}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
