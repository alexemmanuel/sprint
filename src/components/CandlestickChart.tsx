import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  IChartApi,
  ISeriesApi,
  LineSeries,
  UTCTimestamp,
  createChart,
} from 'lightweight-charts';
import { CandlePoint, MarketPair, Timeframe } from '../types/exchange';
import { formatUSD } from '../data/markets';

interface CandlestickChartProps {
  theme: 'light' | 'dark';
  pair: MarketPair;
  candles: CandlePoint[];
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  isLoading: boolean;
}

const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

function computeEMA(candles: CandlePoint[], period: number): Array<{ time: UTCTimestamp; value: number }> {
  if (candles.length === 0) return [];
  const k = 2 / (period + 1);
  let ema = candles[0].close;
  return candles.map((c, idx) => {
    ema = idx === 0 ? c.close : c.close * k + ema * (1 - k);
    return { time: c.time as UTCTimestamp, value: ema };
  });
}

function getChartThemeOptions(theme: 'light' | 'dark') {
  if (theme === 'dark') {
    return {
      layout: {
        background: { type: ColorType.Solid, color: '#0F1814' },
        textColor: '#92AEA1',
      },
      grid: {
        vertLines: { color: '#1A2A23' },
        horzLines: { color: '#1A2A23' },
      },
      crosshair: {
        vertLine: { color: '#627D71', labelBackgroundColor: '#1E3028' },
        horzLine: { color: '#627D71', labelBackgroundColor: '#1E3028' },
      },
      rightPriceScale: { borderColor: '#1E3028' },
      timeScale: { borderColor: '#1E3028' },
    };
  }
  return {
    layout: {
      background: { type: ColorType.Solid, color: '#FFFFFF' },
      textColor: '#416052',
    },
    grid: {
      vertLines: { color: '#EDF5F0' },
      horzLines: { color: '#EDF5F0' },
    },
    crosshair: {
      vertLine: { color: '#668275', labelBackgroundColor: '#008A4A' },
      horzLine: { color: '#668275', labelBackgroundColor: '#008A4A' },
    },
    rightPriceScale: { borderColor: '#D8E6DE' },
    timeScale: { borderColor: '#D8E6DE' },
  };
}

export const CandlestickChart: React.FC<CandlestickChartProps> = ({
  theme,
  pair,
  candles,
  timeframe,
  onTimeframeChange,
  isLoading,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const ema7SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema25SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);

  const [showEma7, setShowEma7] = useState(true);
  const [showEma25, setShowEma25] = useState(true);
  const [showVolume, setShowVolume] = useState(true);
  const [hoveredCandle, setHoveredCandle] = useState<CandlePoint | null>(null);

  const latestCandle = candles.length > 0 ? candles[candles.length - 1] : null;
  const displayCandle = hoveredCandle || latestCandle;

  const candleMap = useMemo(() => {
    const map = new Map<number, CandlePoint>();
    for (const c of candles) map.set(c.time, c);
    return map;
  }, [candles]);

  const candleMapRef = useRef(candleMap);
  useEffect(() => {
    candleMapRef.current = candleMap;
  }, [candleMap]);

  // Initialize TradingView lightweight-charts v5 instance
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const palette = getChartThemeOptions(theme);

    const chart = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight || 420,
      layout: {
        ...palette.layout,
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 11,
      },
      grid: palette.grid,
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          ...palette.crosshair.vertLine,
          width: 1,
          style: 2,
        },
        horzLine: {
          ...palette.crosshair.horzLine,
          width: 1,
          style: 2,
        },
      },
      rightPriceScale: {
        ...palette.rightPriceScale,
        scaleMargins: {
          top: 0.1,
          bottom: 0.24,
        },
      },
      timeScale: {
        ...palette.timeScale,
        timeVisible: true,
        secondsVisible: false,
      },
      handleScale: {
        axisPressedMouseMove: true,
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#009951',
      downColor: '#DC2626',
      borderVisible: false,
      wickUpColor: '#009951',
      wickDownColor: '#DC2626',
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'volume',
    });

    chart.priceScale('volume').applyOptions({
      scaleMargins: {
        top: 0.8,
        bottom: 0,
      },
    });

    const ema7Series = chart.addSeries(LineSeries, {
      color: '#009951',
      lineWidth: 1,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
    });

    const ema25Series = chart.addSeries(LineSeries, {
      color: '#2563EB',
      lineWidth: 1,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
    });

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHoveredCandle(null);
        return;
      }
      const match = candleMapRef.current.get(Number(param.time));
      setHoveredCandle(match || null);
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;
    ema7SeriesRef.current = ema7Series;
    ema25SeriesRef.current = ema25Series;

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          chart.applyOptions({ width, height });
        }
      }
    });
    resizeObserver.observe(el);

    return () => {
      resizeObserver.disconnect();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      ema7SeriesRef.current = null;
      ema25SeriesRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dynamically update chart canvas colors when Light / Dark theme toggles
  useEffect(() => {
    if (!chartRef.current) return;
    const palette = getChartThemeOptions(theme);
    chartRef.current.applyOptions({
      layout: {
        ...palette.layout,
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 11,
      },
      grid: palette.grid,
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { ...palette.crosshair.vertLine, width: 1, style: 2 },
        horzLine: { ...palette.crosshair.horzLine, width: 1, style: 2 },
      },
      rightPriceScale: palette.rightPriceScale,
      timeScale: palette.timeScale,
    });
    candleSeriesRef.current?.applyOptions({
      upColor: theme === 'dark' ? '#0ECB81' : '#009951',
      downColor: theme === 'dark' ? '#F6465D' : '#DC2626',
      wickUpColor: theme === 'dark' ? '#0ECB81' : '#009951',
      wickDownColor: theme === 'dark' ? '#F6465D' : '#DC2626',
    });
  }, [theme]);

  // Update price precision whenever pair changes
  useEffect(() => {
    if (!candleSeriesRef.current) return;
    candleSeriesRef.current.applyOptions({
      priceFormat: {
        type: 'price',
        precision: pair.priceDecimals,
        minMove: Number(Math.pow(10, -pair.priceDecimals).toFixed(pair.priceDecimals)),
      },
    });
  }, [pair.symbol, pair.priceDecimals]);

  // Push candle, volume, and EMA data into chart
  useEffect(() => {
    if (!candleSeriesRef.current || !volumeSeriesRef.current || candles.length === 0) return;

    const sorted = [...candles].sort((a, b) => a.time - b.time);
    const deduped: CandlePoint[] = [];
    for (const c of sorted) {
      if (deduped.length === 0 || deduped[deduped.length - 1].time !== c.time) {
        deduped.push(c);
      } else {
        deduped[deduped.length - 1] = c;
      }
    }

    candleSeriesRef.current.setData(
      deduped.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    if (showVolume) {
      volumeSeriesRef.current.setData(
        deduped.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color: c.close >= c.open ? 'rgba(0, 153, 81, 0.25)' : 'rgba(220, 38, 38, 0.25)',
        }))
      );
    } else {
      volumeSeriesRef.current.setData([]);
    }

    if (ema7SeriesRef.current) {
      ema7SeriesRef.current.setData(showEma7 ? computeEMA(deduped, 7) : []);
    }
    if (ema25SeriesRef.current) {
      ema25SeriesRef.current.setData(showEma25 ? computeEMA(deduped, 25) : []);
    }
  }, [candles, showEma7, showEma25, showVolume]);

  // Fit content cleanly when switching pair or timeframe
  useEffect(() => {
    if (chartRef.current) {
      chartRef.current.timeScale().fitContent();
    }
  }, [pair.symbol, timeframe]);

  const candleChange = displayCandle
    ? ((displayCandle.close - displayCandle.open) / displayCandle.open) * 100
    : 0;

  return (
    <div className="flex flex-col bg-[var(--bg-surface)] h-full min-h-[430px]">
      {/* Chart Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-1" role="group" aria-label="Chart timeframe">
          {TIMEFRAMES.map((tf) => {
            const active = timeframe === tf;
            return (
              <button
                key={tf}
                type="button"
                onClick={() => onTimeframeChange(tf)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-bold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                {tf.toUpperCase()}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 text-xs">
          <button
            type="button"
            onClick={() => setShowEma7((v) => !v)}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showEma7 ? 'text-[var(--accent)] font-medium' : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
            }`}
          >
            EMA 7
          </button>
          <button
            type="button"
            onClick={() => setShowEma25((v) => !v)}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showEma25 ? 'text-blue-600 dark:text-blue-400 font-medium' : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
            }`}
          >
            EMA 25
          </button>
          <button
            type="button"
            onClick={() => setShowVolume((v) => !v)}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showVolume ? 'text-[var(--text-primary)] font-medium' : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
            }`}
          >
            Volume
          </button>
        </div>
      </div>

      {/* OHLCV Readout Line */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1.5 text-[11px] font-mono tabular-nums border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
        <span className="text-[var(--text-primary)] font-semibold">{pair.displayPair}</span>
        {displayCandle ? (
          <>
            <span>
              O <span className="text-[var(--text-primary)]">{formatUSD(displayCandle.open, pair.priceDecimals)}</span>
            </span>
            <span>
              H <span className="text-[var(--accent)]">{formatUSD(displayCandle.high, pair.priceDecimals)}</span>
            </span>
            <span>
              L <span className="text-[var(--sell)]">{formatUSD(displayCandle.low, pair.priceDecimals)}</span>
            </span>
            <span>
              C{' '}
              <span className={candleChange >= 0 ? 'text-[var(--accent)]' : 'text-[var(--sell)]'}>
                {formatUSD(displayCandle.close, pair.priceDecimals)} ({candleChange >= 0 ? '+' : ''}
                {candleChange.toFixed(2)}%)
              </span>
            </span>
            <span>
              Vol <span className="text-[var(--text-primary)]">{displayCandle.volume.toFixed(2)}</span>
            </span>
          </>
        ) : (
          <span>Loading market candles...</span>
        )}
        {isLoading && <span className="text-[var(--text-muted)] ml-auto">Syncing history...</span>}
      </div>

      {/* TradingView Lightweight Charts Canvas */}
      <div ref={containerRef} className="relative flex-1 w-full min-h-[360px]" />
    </div>
  );
};
