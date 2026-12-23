import { useEffect, useMemo, useRef, useState } from 'react';
import {
  INITIAL_MARKETS,
  TIMEFRAME_SECONDS,
  generateOrderBook,
  generateSyntheticCandles,
} from '../data/markets';
import {
  CandlePoint,
  MarketPair,
  MarketTrade,
  OrderBookLevel,
  Timeframe,
} from '../types/exchange';

interface MarketEngineState {
  markets: MarketPair[];
  activePair: MarketPair;
  candles: CandlePoint[];
  asks: OrderBookLevel[];
  bids: OrderBookLevel[];
  recentTrades: MarketTrade[];
  isLoadingCandles: boolean;
}

export function useMarketEngine(
  selectedSymbol: string,
  timeframe: Timeframe
): MarketEngineState {
  const [markets, setMarkets] = useState<MarketPair[]>(INITIAL_MARKETS);
  const [candles, setCandles] = useState<CandlePoint[]>(() => {
    const pair = INITIAL_MARKETS.find((m) => m.symbol === selectedSymbol) || INITIAL_MARKETS[0];
    return generateSyntheticCandles(pair.price, timeframe);
  });
  const [isLoadingCandles, setIsLoadingCandles] = useState(false);

  const initialPair = useMemo(
    () => INITIAL_MARKETS.find((m) => m.symbol === selectedSymbol) || INITIAL_MARKETS[0],
    [selectedSymbol]
  );

  const [{ asks, bids }, setBook] = useState(() =>
    generateOrderBook(initialPair.price, initialPair.priceDecimals, initialPair.qtyDecimals)
  );

  const [recentTrades, setRecentTrades] = useState<MarketTrade[]>(() => {
    const now = Date.now();
    return Array.from({ length: 18 }, (_, i) => {
      const jitter = (Math.random() - 0.5) * initialPair.price * 0.0005;
      const baseQty =
        initialPair.price > 10000
          ? 0.08
          : initialPair.price > 500
          ? 1.2
          : initialPair.price > 10
          ? 12
          : 1200;
      return {
        id: `init-${i}`,
        price: Number((initialPair.price + jitter).toFixed(initialPair.priceDecimals)),
        quantity: Number((baseQty * (0.2 + Math.random() * 1.8)).toFixed(initialPair.qtyDecimals)),
        time: now - i * 3200,
        isBuyerMaker: Math.random() > 0.5,
      };
    });
  });

  const liveFeedActiveRef = useRef(false);
  const activePriceRef = useRef(initialPair.price);

  const activePair = useMemo(
    () => markets.find((m) => m.symbol === selectedSymbol) || markets[0],
    [markets, selectedSymbol]
  );

  useEffect(() => {
    activePriceRef.current = activePair.price;
  }, [activePair.price]);

  // 1. Fetch real historical klines from Binance public API (with instant synthetic fallback)
  useEffect(() => {
    let cancelled = false;
    const pair = markets.find((m) => m.symbol === selectedSymbol) || INITIAL_MARKETS[0];

    setCandles(generateSyntheticCandles(pair.price, timeframe));
    setBook(generateOrderBook(pair.price, pair.priceDecimals, pair.qtyDecimals));
    setIsLoadingCandles(true);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 3500);

    fetch(
      `https://api.binance.com/api/v3/klines?symbol=${selectedSymbol}&interval=${timeframe}&limit=160`,
      { signal: controller.signal }
    )
      .then((res) => {
        if (!res.ok) throw new Error('Klines request failed');
        return res.json();
      })
      .then((rows: Array<Array<string | number>>) => {
        if (cancelled || !Array.isArray(rows) || rows.length === 0) return;
        const parsed: CandlePoint[] = rows.map((r) => ({
          time: Math.floor(Number(r[0]) / 1000),
          open: parseFloat(String(r[1])),
          high: parseFloat(String(r[2])),
          low: parseFloat(String(r[3])),
          close: parseFloat(String(r[4])),
          volume: parseFloat(String(r[5])),
        }));
        const latestClose = parsed[parsed.length - 1].close;
        activePriceRef.current = latestClose;
        setCandles(parsed);
        setMarkets((prev) =>
          prev.map((m) =>
            m.symbol === selectedSymbol
              ? { ...m, prevPrice: m.price, price: latestClose }
              : m
          )
        );
        setBook(generateOrderBook(latestClose, pair.priceDecimals, pair.qtyDecimals));
      })
      .catch(() => {
        // Silently keep synthetic candles if external Binance REST is unavailable
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
        if (!cancelled) setIsLoadingCandles(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timeoutId);
    };
  }, [selectedSymbol, timeframe]);

  // 2. Real-time WebSocket connection to Binance streams
  useEffect(() => {
    let ws: WebSocket | null = null;
    let closed = false;
    liveFeedActiveRef.current = false;

    const lowerSymbol = selectedSymbol.toLowerCase();
    const tickerStreams = INITIAL_MARKETS.map((m) => `${m.symbol.toLowerCase()}@ticker`);
    const streams = [
      ...tickerStreams,
      `${lowerSymbol}@kline_${timeframe}`,
      `${lowerSymbol}@depth10@1000ms`,
      `${lowerSymbol}@trade`,
    ].join('/');

    try {
      ws = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streams}`);

      ws.onopen = () => {
        if (!closed) {
          liveFeedActiveRef.current = true;
        }
      };

      ws.onmessage = (event) => {
        if (closed) return;
        try {
          const payload = JSON.parse(event.data);
          const streamName: string = payload.stream || '';
          const data = payload.data;
          if (!data) return;

          if (streamName.endsWith('@ticker')) {
            const sym = String(data.s);
            const lastPrice = parseFloat(data.c);
            const changePct = parseFloat(data.P);
            const high = parseFloat(data.h);
            const low = parseFloat(data.l);
            const quoteVol = parseFloat(data.q);

            if (!Number.isFinite(lastPrice)) return;
            setMarkets((prev) =>
              prev.map((m) =>
                m.symbol === sym
                  ? {
                      ...m,
                      prevPrice: m.price,
                      price: lastPrice,
                      change24h: changePct,
                      high24h: high,
                      low24h: low,
                      volume24h: quoteVol,
                      sparkline:
                        m.sparkline[m.sparkline.length - 1] !== lastPrice
                          ? [...m.sparkline.slice(1), lastPrice]
                          : m.sparkline,
                    }
                  : m
              )
            );
          } else if (streamName.includes('@kline_')) {
            const k = data.k;
            if (!k) return;
            const point: CandlePoint = {
              time: Math.floor(Number(k.t) / 1000),
              open: parseFloat(k.o),
              high: parseFloat(k.h),
              low: parseFloat(k.l),
              close: parseFloat(k.c),
              volume: parseFloat(k.v),
            };
            setCandles((prev) => {
              if (prev.length === 0) return [point];
              const last = prev[prev.length - 1];
              if (last.time === point.time) {
                const updated = prev.slice(0, -1);
                updated.push(point);
                return updated;
              }
              if (point.time > last.time) {
                return [...prev.slice(-159), point];
              }
              return prev;
            });
          } else if (streamName.includes('@depth10')) {
            const rawAsks: [string, string][] = data.asks || [];
            const rawBids: [string, string][] = data.bids || [];
            let askCum = 0;
            const parsedAsks: OrderBookLevel[] = rawAsks.slice(0, 10).map(([p, q]) => {
              const price = parseFloat(p);
              const quantity = parseFloat(q);
              askCum += quantity;
              return { price, quantity, total: askCum };
            });
            parsedAsks.reverse();

            let bidCum = 0;
            const parsedBids: OrderBookLevel[] = rawBids.slice(0, 10).map(([p, q]) => {
              const price = parseFloat(p);
              const quantity = parseFloat(q);
              bidCum += quantity;
              return { price, quantity, total: bidCum };
            });

            if (parsedAsks.length > 0 && parsedBids.length > 0) {
              setBook({ asks: parsedAsks, bids: parsedBids });
            }
          } else if (streamName.endsWith('@trade')) {
            const trade: MarketTrade = {
              id: String(data.t),
              price: parseFloat(data.p),
              quantity: parseFloat(data.q),
              time: Number(data.T),
              isBuyerMaker: Boolean(data.m),
            };
            setRecentTrades((prev) => [trade, ...prev.slice(0, 29)]);
          }
        } catch {
          // ignore malformed WS frames
        }
      };

      ws.onerror = () => {
        liveFeedActiveRef.current = false;
      };
      ws.onclose = () => {
        liveFeedActiveRef.current = false;
      };
    } catch {
      liveFeedActiveRef.current = false;
    }

    return () => {
      closed = true;
      liveFeedActiveRef.current = false;
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    };
  }, [selectedSymbol, timeframe]);

  // 3. Resilient real-time ticker & candle simulator (runs when external WebSocket is unavailable)
  useEffect(() => {
    const stepSec = TIMEFRAME_SECONDS[timeframe];

    const interval = window.setInterval(() => {
      if (liveFeedActiveRef.current) return;

      setMarkets((prev) =>
        prev.map((m) => {
          const drift = (Math.random() - 0.497) * m.price * 0.00085;
          const nextPrice = Number(Math.max(0.0001, m.price + drift).toFixed(m.priceDecimals));
          const deltaPct = ((nextPrice - m.price) / m.price) * 100;
          const nextChange = Number((m.change24h + deltaPct).toFixed(2));
          return {
            ...m,
            prevPrice: m.price,
            price: nextPrice,
            change24h: nextChange,
            high24h: Math.max(m.high24h, nextPrice),
            low24h: Math.min(m.low24h, nextPrice),
            volume24h: m.volume24h + Math.random() * 65000,
            sparkline: [...m.sparkline.slice(1), nextPrice],
          };
        })
      );

      setCandles((prev) => {
        if (prev.length === 0) return prev;
        const last = prev[prev.length - 1];
        const currentBucket = Math.floor(Math.floor(Date.now() / 1000) / stepSec) * stepSec;
        const tickPrice = activePriceRef.current;

        if (currentBucket > last.time) {
          const nextCandle: CandlePoint = {
            time: currentBucket,
            open: last.close,
            high: Math.max(last.close, tickPrice),
            low: Math.min(last.close, tickPrice),
            close: tickPrice,
            volume: Math.random() * 14 + 2,
          };
          return [...prev.slice(-159), nextCandle];
        }

        const updated: CandlePoint = {
          ...last,
          close: tickPrice,
          high: Math.max(last.high, tickPrice),
          low: Math.min(last.low, tickPrice),
          volume: last.volume + Math.random() * 4.5,
        };
        return [...prev.slice(0, -1), updated];
      });

      const currentPair = INITIAL_MARKETS.find((m) => m.symbol === selectedSymbol) || INITIAL_MARKETS[0];
      const p = activePriceRef.current;
      setBook(generateOrderBook(p, currentPair.priceDecimals, currentPair.qtyDecimals, 10));

      const baseQty = p > 10000 ? 0.06 : p > 500 ? 1.1 : p > 10 ? 14 : 950;
      const newTrade: MarketTrade = {
        id: `sim-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        price: Number(p.toFixed(currentPair.priceDecimals)),
        quantity: Number((baseQty * (0.15 + Math.random() * 2.1)).toFixed(currentPair.qtyDecimals)),
        time: Date.now(),
        isBuyerMaker: Math.random() > 0.5,
      };
      setRecentTrades((prev) => [newTrade, ...prev.slice(0, 29)]);
    }, 1200);

    return () => window.clearInterval(interval);
  }, [selectedSymbol, timeframe]);

  return {
    markets,
    activePair,
    candles,
    asks,
    bids,
    recentTrades,
    isLoadingCandles,
  };
}
