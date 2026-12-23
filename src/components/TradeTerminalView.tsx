import React, { useMemo, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import {
  CandlePoint,
  ExchangeOrder,
  ExecutedTrade,
  FiatCurrencyCode,
  MarketMode,
  MarketPair,
  MarketTrade,
  OrderBookLevel,
  PerpetualPosition,
  Timeframe,
  WalletBalance,
} from '../types/exchange';
import { formatCompactVolume, formatFiat, formatUSD, usdToFiat } from '../data/markets';
import { CoinIcon } from './CoinIcon';
import { CandlestickChart } from './CandlestickChart';
import { OrderBookPanel } from './OrderBookPanel';
import { OrderEntryPanel } from './OrderEntryPanel';
import { ActionResult, PlaceOrderInput } from '../hooks/useExchangeState';

interface TradeTerminalViewProps {
  theme: 'light' | 'dark';
  selectedFiat: FiatCurrencyCode;
  markets: MarketPair[];
  activePair: MarketPair;
  onSelectSymbol: (symbol: string) => void;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  candles: CandlePoint[];
  isLoadingCandles: boolean;
  asks: OrderBookLevel[];
  bids: OrderBookLevel[];
  recentTrades: MarketTrade[];
  balances: WalletBalance[];
  orders: ExchangeOrder[];
  positions: PerpetualPosition[];
  trades: ExecutedTrade[];
  onPlaceOrder: (input: PlaceOrderInput) => ActionResult;
  onCancelOrder: (orderId: string) => ActionResult;
  onClosePosition: (positionId: string, markPrice: number) => ActionResult;
  onNotify: (msg: string, tone: 'success' | 'error') => void;
  onGoToP2P: () => void;
}

export const TradeTerminalView: React.FC<TradeTerminalViewProps> = ({
  theme,
  selectedFiat,
  markets,
  activePair,
  onSelectSymbol,
  timeframe,
  onTimeframeChange,
  candles,
  isLoadingCandles,
  asks,
  bids,
  recentTrades,
  balances,
  orders,
  positions,
  trades,
  onPlaceOrder,
  onCancelOrder,
  onClosePosition,
  onNotify,
  onGoToP2P,
}) => {
  const [mode, setMode] = useState<MarketMode>('spot');
  const [pairMenuOpen, setPairMenuOpen] = useState(false);
  const [pairSearch, setPairSearch] = useState('');
  const [selectedBookPrice, setSelectedBookPrice] = useState<number | null>(null);
  const [ledgerTab, setLedgerTab] = useState<'positions' | 'open_orders' | 'order_history' | 'trades'>(
    'open_orders'
  );

  const openOrders = useMemo(() => orders.filter((o) => o.status === 'open'), [orders]);
  const marketPriceMap = useMemo(
    () => new Map(markets.map((m) => [m.displayPair, m.price])),
    [markets]
  );

  const filteredPairs = useMemo(() => {
    const q = pairSearch.trim().toLowerCase();
    if (!q) return markets;
    return markets.filter(
      (m) =>
        m.displayPair.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q)
    );
  }, [markets, pairSearch]);

  const isUp = activePair.price >= activePair.prevPrice;

  return (
    <div className="flex flex-col min-h-[calc(100vh-5.75rem)] bg-[var(--bg-canvas)]">
      {/* Pair Ticker Bar */}
      <div className="relative flex flex-wrap items-center justify-between gap-4 px-4 lg:px-6 py-2.5 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)]">
        <div className="flex flex-wrap items-center gap-6">
          {/* Pair Selector Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setPairMenuOpen((v) => !v)}
              className="flex items-center gap-2.5 py-1 pr-2 rounded hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
            >
              <CoinIcon symbol={activePair.base} size={26} />
              <div className="text-left">
                <div className="flex items-center gap-1.5">
                  <span className="text-base font-bold text-[var(--text-primary)] whitespace-nowrap">
                    {activePair.displayPair}
                  </span>
                  <ChevronDown className="w-4 h-4 text-[var(--text-secondary)]" />
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {activePair.name} · {mode === 'perpetual' ? 'USDT Perpetual' : 'Spot'}
                </div>
              </div>
            </button>

            {pairMenuOpen && (
              <div className="absolute left-0 top-full mt-2 w-80 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg shadow-xl z-50 overflow-hidden">
                <div className="p-2.5 border-b border-[var(--border-subtle)]">
                  <div className="flex items-center gap-2 bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded px-2.5 h-9">
                    <Search className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    <input
                      type="text"
                      value={pairSearch}
                      onChange={(e) => setPairSearch(e.target.value)}
                      placeholder="Search pair..."
                      className="w-full bg-transparent text-xs text-[var(--text-primary)] focus:outline-none"
                    />
                  </div>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-subtle)]">
                  {filteredPairs.map((m) => (
                    <button
                      key={m.symbol}
                      type="button"
                      onClick={() => {
                        onSelectSymbol(m.symbol);
                        setPairMenuOpen(false);
                        setPairSearch('');
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2.5 text-xs hover:bg-[var(--bg-hover)] transition-colors cursor-pointer ${
                        m.symbol === activePair.symbol ? 'bg-[var(--bg-elevated)]' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <CoinIcon symbol={m.base} size={20} />
                        <span className="font-semibold text-[var(--text-primary)]">{m.displayPair}</span>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-[var(--text-primary)]">{formatUSD(m.price, m.priceDecimals)}</div>
                        <div className={m.change24h >= 0 ? 'text-[var(--accent)]' : 'text-[var(--sell)]'}>
                          {m.change24h >= 0 ? '+' : ''}
                          {m.change24h.toFixed(2)}%
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Last Price (USD + optional local currency when chosen) */}
          <div className="font-mono tabular-nums">
            <div className={`text-lg font-bold leading-tight ${isUp ? 'text-[var(--accent)]' : 'text-[var(--sell)]'}`}>
              ${formatUSD(activePair.price, activePair.priceDecimals)}
            </div>
            {selectedFiat !== 'USD' && (
              <div className="text-[11px] text-[var(--text-secondary)]">
                ≈ {formatFiat(usdToFiat(activePair.price, selectedFiat), selectedFiat, selectedFiat === 'NGN' ? 0 : 2)}
              </div>
            )}
          </div>

          {/* 24h Market Stats */}
          <div className="hidden md:flex items-center gap-6 text-xs">
            <div>
              <div className="text-[var(--text-muted)] text-[11px]">24h Change</div>
              <div
                className={`font-mono tabular-nums font-medium ${
                  activePair.change24h >= 0 ? 'text-[var(--accent)]' : 'text-[var(--sell)]'
                }`}
              >
                {activePair.change24h >= 0 ? '+' : ''}
                {activePair.change24h.toFixed(2)}%
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)] text-[11px]">24h High</div>
              <div className="font-mono tabular-nums text-[var(--text-primary)]">
                {formatUSD(activePair.high24h, activePair.priceDecimals)}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)] text-[11px]">24h Low</div>
              <div className="font-mono tabular-nums text-[var(--text-primary)]">
                {formatUSD(activePair.low24h, activePair.priceDecimals)}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)] text-[11px]">24h Volume (USDT)</div>
              <div className="font-mono tabular-nums text-[var(--text-primary)]">
                ${formatCompactVolume(activePair.volume24h)}
              </div>
            </div>
            {mode === 'perpetual' && (
              <div>
                <div className="text-[var(--text-muted)] text-[11px]">Funding (8h)</div>
                <div className="font-mono tabular-nums text-[var(--accent)] font-semibold">
                  +{activePair.fundingRate.toFixed(4)}%
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Workspace Mode Switch: Spot vs Perpetual */}
        <div className="flex items-center bg-[var(--bg-elevated)] p-1 rounded-md border border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => {
              setMode('spot');
              if (ledgerTab === 'positions') setLedgerTab('open_orders');
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'spot'
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Spot
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('perpetual');
              setLedgerTab('positions');
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'perpetual'
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Perpetual 50x
          </button>
        </div>
      </div>

      {/* Main 3-Column Trading Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 border-b border-[var(--border-subtle)]">
        {/* Chart Stage (7 cols on 12-col desktop) */}
        <div className="lg:col-span-7 min-h-[450px]">
          <CandlestickChart
            theme={theme}
            pair={activePair}
            candles={candles}
            timeframe={timeframe}
            onTimeframeChange={onTimeframeChange}
            isLoading={isLoadingCandles}
          />
        </div>

        {/* Order Book & Recent Trades (2 cols) */}
        <div className="lg:col-span-2 min-h-[450px]">
          <OrderBookPanel
            selectedFiat={selectedFiat}
            pair={activePair}
            asks={asks}
            bids={bids}
            recentTrades={recentTrades}
            onSelectPrice={(p) => setSelectedBookPrice(p)}
          />
        </div>

        {/* Order Entry Ticket (3 cols) */}
        <div className="lg:col-span-3">
          <OrderEntryPanel
            selectedFiat={selectedFiat}
            pair={activePair}
            mode={mode}
            balances={balances}
            externalPrice={selectedBookPrice}
            onPlaceOrder={onPlaceOrder}
            onNotify={onNotify}
            onGoToP2P={onGoToP2P}
          />
        </div>
      </div>

      {/* Bottom Orders & Positions Ledger */}
      <div className="flex-1 bg-[var(--bg-surface)] flex flex-col">
        <div className="flex items-center gap-6 px-4 lg:px-6 h-11 border-b border-[var(--border-subtle)] overflow-x-auto">
          {[
            { id: 'positions' as const, label: `Positions (${positions.length})` },
            { id: 'open_orders' as const, label: `Open Orders (${openOrders.length})` },
            { id: 'order_history' as const, label: `Order History (${orders.length})` },
            { id: 'trades' as const, label: `Trade History (${trades.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setLedgerTab(t.id)}
              className={`relative h-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                ledgerTab === t.id
                  ? 'text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
              {ledgerTab === t.id && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--accent)]" />
              )}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto flex-1">
          {ledgerTab === 'positions' &&
            (positions.length === 0 ? (
              <div className="py-12 px-6 text-center text-xs text-[var(--text-secondary)]">
                No active Perpetual positions. Switch to{' '}
                <span className="text-[var(--text-primary)] font-semibold">Perpetual 50x</span> and place a Long or Short order to open a position.
              </div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Contract</th>
                    <th className="py-2.5 px-4 font-medium">Side / Lev</th>
                    <th className="py-2.5 px-4 font-medium text-right">Size</th>
                    <th className="py-2.5 px-4 font-medium text-right">Entry Price</th>
                    <th className="py-2.5 px-4 font-medium text-right">Mark Price</th>
                    <th className="py-2.5 px-4 font-medium text-right">Liq. Price</th>
                    <th className="py-2.5 px-4 font-medium text-right">Margin</th>
                    <th className="py-2.5 px-4 font-medium text-right">Unrealized PnL (ROE)</th>
                    <th className="py-2.5 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
                  {positions.map((pos) => {
                    const mark = marketPriceMap.get(pos.pair) ?? pos.entryPrice;
                    const pnl =
                      (pos.side === 'long' ? mark - pos.entryPrice : pos.entryPrice - mark) *
                      pos.size;
                    const roe = pos.marginUsed > 0 ? (pnl / pos.marginUsed) * 100 : 0;
                    return (
                      <tr key={pos.id} className="hover:bg-[var(--bg-hover)]">
                        <td className="py-3 px-4 font-sans font-semibold text-[var(--text-primary)]">
                          {pos.pair} · {pos.marginMode}
                        </td>
                        <td className="py-3 px-4 font-sans">
                          <span
                            className={
                              pos.side === 'long'
                                ? 'text-[var(--accent)] font-semibold'
                                : 'text-[var(--sell)] font-semibold'
                            }
                          >
                            {pos.side === 'long' ? 'Long' : 'Short'} {pos.leverage}x
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right text-[var(--text-primary)]">
                          {pos.size.toFixed(4)} {pos.base}
                        </td>
                        <td className="py-3 px-4 text-right text-[var(--text-primary)]">
                          {formatUSD(pos.entryPrice, 2)}
                        </td>
                        <td className="py-3 px-4 text-right text-[var(--text-primary)]">
                          {formatUSD(mark, 2)}
                        </td>
                        <td className="py-3 px-4 text-right text-[var(--warning)]">
                          {formatUSD(pos.liquidationPrice, 2)}
                        </td>
                        <td className="py-3 px-4 text-right text-[var(--text-secondary)]">
                          {formatUSD(pos.marginUsed, 2)} USDT
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-semibold ${
                            pnl >= 0 ? 'text-[var(--accent)]' : 'text-[var(--sell)]'
                          }`}
                        >
                          {pnl >= 0 ? '+' : ''}
                          {formatUSD(pnl, 2)} ({roe >= 0 ? '+' : ''}
                          {roe.toFixed(1)}%)
                        </td>
                        <td className="py-3 px-4 text-right font-sans">
                          <button
                            type="button"
                            onClick={() => {
                              const res = onClosePosition(pos.id, mark);
                              onNotify(res.message, res.ok ? 'success' : 'error');
                            }}
                            className="px-3 py-1.5 text-xs font-medium bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded transition-colors cursor-pointer"
                          >
                            Close Market
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ))}

          {ledgerTab === 'open_orders' &&
            (openOrders.length === 0 ? (
              <div className="py-12 px-6 text-center text-xs text-[var(--text-secondary)]">
                No open limit or conditional orders. Limit orders placed away from market price rest here and auto-fill when touched.
              </div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Time</th>
                    <th className="py-2.5 px-4 font-medium">Pair</th>
                    <th className="py-2.5 px-4 font-medium">Type / Side</th>
                    <th className="py-2.5 px-4 font-medium text-right">Order Price</th>
                    <th className="py-2.5 px-4 font-medium text-right">Quantity</th>
                    <th className="py-2.5 px-4 font-medium text-right">Value (USDT)</th>
                    <th className="py-2.5 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
                  {openOrders.map((o) => (
                    <tr key={o.id} className="hover:bg-[var(--bg-hover)]">
                      <td className="py-3 px-4 text-[var(--text-secondary)]">
                        {new Date(o.createdAt).toLocaleTimeString()}
                      </td>
                      <td className="py-3 px-4 font-sans font-semibold text-[var(--text-primary)]">
                        {o.pair} · {o.mode === 'perpetual' ? `Perp ${o.leverage}x` : 'Spot'}
                      </td>
                      <td className="py-3 px-4 font-sans">
                        <span className={o.side === 'buy' ? 'text-[var(--accent)]' : 'text-[var(--sell)]'}>
                          {o.type.toUpperCase()} {o.side.toUpperCase()}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right text-[var(--text-primary)]">{formatUSD(o.price, 2)}</td>
                      <td className="py-3 px-4 text-right text-[var(--text-primary)]">
                        {o.quantity.toFixed(4)} {o.base}
                      </td>
                      <td className="py-3 px-4 text-right text-[var(--text-secondary)]">
                        {formatUSD(o.price * o.quantity, 2)}
                      </td>
                      <td className="py-3 px-4 text-right font-sans">
                        <button
                          type="button"
                          onClick={() => {
                            const res = onCancelOrder(o.id);
                            onNotify(res.message, 'success');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-[var(--sell)] hover:bg-[var(--sell)]/10 rounded transition-colors cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Cancel</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}

          {ledgerTab === 'order_history' &&
            (orders.length === 0 ? (
              <div className="py-12 px-6 text-center text-xs text-[var(--text-secondary)]">
                No orders recorded yet. Execute a Spot or Perpetual order from the order ticket.
              </div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Time</th>
                    <th className="py-2.5 px-4 font-medium">Pair</th>
                    <th className="py-2.5 px-4 font-medium">Type / Side</th>
                    <th className="py-2.5 px-4 font-medium text-right">Price</th>
                    <th className="py-2.5 px-4 font-medium text-right">Quantity</th>
                    <th className="py-2.5 px-4 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
                  {orders.slice(0, 25).map((o) => (
                    <tr key={o.id} className="hover:bg-[var(--bg-hover)]">
                      <td className="py-2.5 px-4 text-[var(--text-secondary)]">
                        {new Date(o.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 font-sans font-medium text-[var(--text-primary)]">{o.pair}</td>
                      <td className="py-2.5 px-4 font-sans">
                        <span className={o.side === 'buy' ? 'text-[var(--accent)]' : 'text-[var(--sell)]'}>
                          {o.type.toUpperCase()} {o.side.toUpperCase()}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right text-[var(--text-primary)]">{formatUSD(o.price, 2)}</td>
                      <td className="py-2.5 px-4 text-right text-[var(--text-primary)]">
                        {o.quantity.toFixed(4)} {o.base}
                      </td>
                      <td className="py-2.5 px-4 text-right font-sans capitalize text-[var(--text-secondary)]">
                        {o.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}

          {ledgerTab === 'trades' &&
            (trades.length === 0 ? (
              <div className="py-12 px-6 text-center text-xs text-[var(--text-secondary)]">
                No filled trades yet.
              </div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Time</th>
                    <th className="py-2.5 px-4 font-medium">Pair</th>
                    <th className="py-2.5 px-4 font-medium">Side</th>
                    <th className="py-2.5 px-4 font-medium text-right">Fill Price</th>
                    <th className="py-2.5 px-4 font-medium text-right">Quantity</th>
                    <th className="py-2.5 px-4 font-medium text-right">Total (USDT)</th>
                    <th className="py-2.5 px-4 font-medium text-right">Fee</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
                  {trades.slice(0, 25).map((t) => (
                    <tr key={t.id} className="hover:bg-[var(--bg-hover)]">
                      <td className="py-2.5 px-4 text-[var(--text-secondary)]">
                        {new Date(t.timestamp).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 font-sans font-medium text-[var(--text-primary)]">{t.pair}</td>
                      <td className="py-2.5 px-4 font-sans">
                        <span className={t.side === 'buy' ? 'text-[var(--accent)]' : 'text-[var(--sell)]'}>
                          {t.side.toUpperCase()}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right text-[var(--text-primary)]">{formatUSD(t.price, 2)}</td>
                      <td className="py-2.5 px-4 text-right text-[var(--text-primary)]">{t.quantity.toFixed(4)}</td>
                      <td className="py-2.5 px-4 text-right text-[var(--text-primary)]">{formatUSD(t.total, 2)}</td>
                      <td className="py-2.5 px-4 text-right text-[var(--text-secondary)]">{t.fee.toFixed(4)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
        </div>
      </div>
    </div>
  );
};
