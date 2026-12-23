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
