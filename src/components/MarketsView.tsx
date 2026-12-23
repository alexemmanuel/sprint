import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Search } from 'lucide-react';
import { FiatCurrencyCode, MarketPair } from '../types/exchange';
import { formatCompactVolume, formatFiat, formatUSD, usdToFiat } from '../data/markets';
import { CoinIcon } from './CoinIcon';

interface MarketsViewProps {
  selectedFiat: FiatCurrencyCode;
  markets: MarketPair[];
  onTradePair: (symbol: string) => void;
  onGoToP2P: () => void;
}

type SortKey = 'price' | 'change24h' | 'volume24h';

const Sparkline: React.FC<{ data: number[]; positive: boolean }> = ({ data, positive }) => {
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const w = 96;
  const h = 28;
  const points = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * w;
      const y = h - ((v - min) / range) * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="inline-block">
      <polyline
        fill="none"
        stroke={positive ? 'var(--accent)' : 'var(--sell)'}
        strokeWidth="1.75"
        points={points}
      />
    </svg>
  );
};

export const MarketsView: React.FC<MarketsViewProps> = ({
  selectedFiat,
  markets,
  onTradePair,
  onGoToP2P,
}) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'All' | 'Layer 1' | 'Ecosystem' | 'Payments'>('All');
  const [sortBy, setSortBy] = useState<SortKey>('volume24h');
  const [sortDesc, setSortDesc] = useState(true);

  const handleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortDesc((v) => !v);
    } else {
      setSortBy(key);
      setSortDesc(true);
    }
  };

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return markets
      .filter((m) => (category === 'All' ? true : m.category === category))
      .filter((m) =>
        !q ? true : m.displayPair.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)
      )
      .sort((a, b) => (sortDesc ? b[sortBy] - a[sortBy] : a[sortBy] - b[sortBy]));
  }, [markets, search, category, sortBy, sortDesc]);

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-8 py-6 flex flex-col gap-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[var(--border-subtle)]">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-[var(--text-primary)] tracking-tight">
            Cryptocurrency Markets
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            {selectedFiat === 'USD'
              ? 'Live USD/USDT spot & perpetual market quotes across major digital assets.'
              : `Live USD/USDT spot & perpetual quotes with real-time ${selectedFiat} conversions.`}
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToP2P}
          className="self-start md:self-auto px-4 py-2 text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md transition-colors whitespace-nowrap cursor-pointer"
        >
          Open P2P Marketplace
        </button>
      </div>

      {/* Category & Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 bg-[var(--bg-surface)] p-1 rounded-md border border-[var(--border-subtle)]">
          {(['All', 'Layer 1', 'Ecosystem', 'Payments'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
                category === cat
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 bg-[var(--bg-surface)] border border-[var(--border-strong)] focus-within:border-[var(--accent)] rounded px-3 h-10 w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search BTC, ETH, SOL..."
            className="w-full bg-transparent text-xs text-[var(--text-primary)] focus:outline-none"
          />
        </div>
      </div>

      {/* Market Table */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
            <tr>
              <th className="py-3 px-4 font-medium">Trading Pair</th>
              <th className="py-3 px-4 font-medium text-right">
                <button
                  type="button"
                  onClick={() => handleSort('price')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <span>Last Price (USD)</span>
                  <ArrowUpDown className="w-3 h-3" />
                </button>
              </th>
              {selectedFiat !== 'USD' && (
                <th className="py-3 px-4 font-medium text-right">{selectedFiat} Price</th>
              )}
              <th className="py-3 px-4 font-medium text-right">
                <button
                  type="button"
                  onClick={() => handleSort('change24h')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <span>24h Change</span>
                  <ArrowUpDown className="w-3 h-3" />
                </button>
              </th>
              <th className="py-3 px-4 font-medium text-right">24h High / Low</th>
              <th className="py-3 px-4 font-medium text-right">
                <button
                  type="button"
                  onClick={() => handleSort('volume24h')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <span>24h Volume</span>
                  <ArrowUpDown className="w-3 h-3" />
                </button>
              </th>
              <th className="py-3 px-4 font-medium text-right">Trend</th>
              <th className="py-3 px-4 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
            {rows.map((m) => (
              <tr key={m.symbol} className="hover:bg-[var(--bg-hover)] transition-colors">
                <td className="py-4 px-4 font-sans">
                  <div className="flex items-center gap-2.5">
                    <CoinIcon symbol={m.base} size={26} />
                    <div>
                      <div className="font-semibold text-[var(--text-primary)] text-sm">{m.displayPair}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {m.name} · {m.category}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="py-4 px-4 text-right font-semibold text-[var(--text-primary)] text-sm">
                  ${formatUSD(m.price, m.priceDecimals)}
                </td>
                {selectedFiat !== 'USD' && (
                  <td className="py-4 px-4 text-right text-[var(--text-secondary)]">
                    {formatFiat(usdToFiat(m.price, selectedFiat), selectedFiat, selectedFiat === 'NGN' ? 0 : 2)}
                  </td>
                )}
                <td
                  className={`py-4 px-4 text-right font-semibold ${
                    m.change24h >= 0 ? 'text-[var(--accent)]' : 'text-[var(--sell)]'
                  }`}
                >
                  {m.change24h >= 0 ? '+' : ''}
                  {m.change24h.toFixed(2)}%
                </td>
                <td className="py-4 px-4 text-right text-[var(--text-secondary)]">
                  {formatUSD(m.high24h, m.priceDecimals)} / {formatUSD(m.low24h, m.priceDecimals)}
                </td>
                <td className="py-4 px-4 text-right text-[var(--text-primary)]">
                  ${formatCompactVolume(m.volume24h)}
                </td>
                <td className="py-4 px-4 text-right">
                  <Sparkline data={m.sparkline} positive={m.change24h >= 0} />
                </td>
                <td className="py-4 px-4 text-right font-sans">
                  <button
                    type="button"
                    onClick={() => onTradePair(m.symbol)}
                    className="px-3.5 py-1.5 text-xs font-semibold bg-[var(--bg-elevated)] hover:bg-[var(--accent)] text-[var(--text-primary)] hover:text-[var(--accent-fg)] border border-[var(--border-strong)] hover:border-[var(--accent)] rounded transition-colors cursor-pointer"
                  >
                    Trade
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
