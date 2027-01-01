"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  type CandlestickData,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp
} from "lightweight-charts";

type Exchange = "binance" | "bitget";
type Interval = "1m" | "5m" | "15m" | "30m" | "1h" | "4h" | "6h" | "12h" | "1d";

type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  base_volume: number;
  quote_volume: number | null;
  closed: boolean;
};

type Ticker = {
  symbol: string;
  last_price: number;
  change_24h_percent: number;
  high_24h: number;
  low_24h: number;
  base_volume_24h: number;
  quote_volume_24h: number | null;
};

type TickersResponse = {
  tickers: Ticker[];
  retrieved_at: number;
  source: string;
};

type SharedFeedStatus = "checking" | "unavailable" | "connecting" | "live" | "reconnecting";

type SharedMarketEvent = {
  exchange: Exchange;
  symbol: string;
  event_type: "market_snapshot";
  exchange_time_ms: number;
  received_at_ms: number;
  data: {
    ticker: {
      last_price: number;
      change_24h_percent: number;
      high_24h: number;
      low_24h: number;
      base_volume_24h: number;
      quote_volume_24h: number;
      best_bid?: number;
      best_ask?: number;
    };
    candle_1m: {
      start_time_ms: number;
      open: number;
      high: number;
      low: number;
      close: number;
      base_volume: number;
      quote_volume: number;
      closed: boolean;
    };
  };
};

const WATCHLIST = [
  { symbol: "BTCUSDT", base: "BTC", name: "Bitcoin" },
  { symbol: "ETHUSDT", base: "ETH", name: "Ethereum" },
  { symbol: "BNBUSDT", base: "BNB", name: "BNB" },
  { symbol: "SOLUSDT", base: "SOL", name: "Solana" },
  { symbol: "XRPUSDT", base: "XRP", name: "XRP" },
  { symbol: "ADAUSDT", base: "ADA", name: "Cardano" },
  { symbol: "DOGEUSDT", base: "DOGE", name: "Dogecoin" }
] as const;

const INTERVALS: Interval[] = ["1m", "5m", "15m", "30m", "1h", "4h", "6h", "12h", "1d"];

function formatPrice(value: number): string {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: value >= 100 ? 2 : value >= 1 ? 3 : 5,
    maximumFractionDigits: value >= 100 ? 2 : value >= 1 ? 4 : 7
  }).format(value);
}

function formatCompact(value: number): string {
  return new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 2
  }).format(value);
}

function formatPercent(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function bitgetChannel(interval: Interval): string {
  const channels: Record<Interval, string> = {
    "1m": "candle1m",
    "5m": "candle5m",
    "15m": "candle15",
    "30m": "candle30m",
    "1h": "candle1H",
    "4h": "candle4H",
    "6h": "candle6H",
    "12h": "candle12H",
    "1d": "candle1D"
  };
  return channels[interval];
}

function mapCandle(row: string[]): CandlestickData<UTCTimestamp> {
  const time = Math.floor(Number(row[0]) / 1000) as UTCTimestamp;
  return {
    time,
    open: Number(row[1]),
    high: Number(row[2]),
    low: Number(row[3]),
    close: Number(row[4])
  };
}

type DirectTickerStatus = "idle" | "connecting" | "live" | "reconnecting";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function numericValue(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function buildTicker(
  symbolValue: unknown,
  values: {
    last: unknown;
    change: unknown;
    high: unknown;
    low: unknown;
    baseVolume: unknown;
    quoteVolume: unknown;
  }
): Ticker | null {
  if (typeof symbolValue !== "string") return null;
  const symbol = symbolValue.trim().toUpperCase();
  if (!WATCHLIST.some((asset) => asset.symbol === symbol)) return null;

  const last = numericValue(values.last);
  const change = numericValue(values.change);
  const high = numericValue(values.high);
  const low = numericValue(values.low);
  const baseVolume = numericValue(values.baseVolume);
  const quoteVolume = numericValue(values.quoteVolume);
  if (
    last === null || last <= 0 ||
    change === null ||
    high === null || high <= 0 ||
    low === null || low <= 0 ||
    baseVolume === null || baseVolume < 0 ||
    quoteVolume === null || quoteVolume < 0
  ) {
    return null;
  }

  return {
    symbol,
    last_price: last,
    change_24h_percent: change,
    high_24h: high,
    low_24h: low,
    base_volume_24h: baseVolume,
    quote_volume_24h: quoteVolume
  };
}

function mapBinanceTicker(message: unknown): Ticker | null {
  const envelope = asRecord(message);
  const payload = asRecord(envelope?.data) ?? envelope;
  if (!payload || payload.e !== "24hrTicker") return null;

  return buildTicker(payload.s, {
    last: payload.c,
    change: payload.P,
    high: payload.h,
    low: payload.l,
    baseVolume: payload.v,
    quoteVolume: payload.q
  });
}

function mapBitgetTicker(message: unknown): Ticker | null {
  const payload = asRecord(message);
  if (!payload || (payload.action !== "snapshot" && payload.action !== "update")) return null;
  const argument = asRecord(payload.arg);
  const row = Array.isArray(payload.data) ? asRecord(payload.data[0]) : null;
  if (!argument || argument.channel !== "ticker" || !row) return null;

  const changeRatio = numericValue(row.change24h);
  return buildTicker(argument.instId ?? row.instId, {
    last: row.lastPr,
    change: changeRatio === null ? null : changeRatio * 100,
    high: row.high24h,
    low: row.low24h,
    baseVolume: row.baseVolume,
    quoteVolume: row.quoteVolume
  });
}

function MarketCandleChart({
  exchange,
  symbol,
  interval,
  onLivePrice,
  sharedFeedStatus,
  sharedCandle
}: {
  exchange: Exchange;
  symbol: string;
  interval: Interval;
  onLivePrice: (price: number) => void;
  sharedFeedStatus: SharedFeedStatus;
  sharedCandle: SharedMarketEvent | null;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const aggregateRef = useRef<{ bucket: number; candle: CandlestickData<UTCTimestamp> } | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [streamStatus, setStreamStatus] = useState<"connecting" | "connected" | "live" | "reconnecting">("connecting");

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight || 430,
      layout: {
        background: { type: ColorType.Solid, color: "#101a22" },
        textColor: "#93a4b0",
        fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
        attributionLogo: false
      },
      grid: {
        vertLines: { color: "rgba(143, 163, 178, 0.08)" },
        horzLines: { color: "rgba(143, 163, 178, 0.08)" }
      },
      rightPriceScale: { borderColor: "rgba(143, 163, 178, 0.18)" },
      timeScale: {
        borderColor: "rgba(143, 163, 178, 0.18)",
        timeVisible: true,
        secondsVisible: false
      },
      crosshair: { vertLine: { color: "rgba(139, 171, 184, 0.35)" }, horzLine: { color: "rgba(139, 171, 184, 0.35)" } }
    });

    const series = chart.addSeries(CandlestickSeries, {
      upColor: "#1db68b",
      downColor: "#ed6a76",
      borderUpColor: "#1db68b",
      borderDownColor: "#ed6a76",
      wickUpColor: "#1db68b",
      wickDownColor: "#ed6a76"
    });

    chartRef.current = chart;
    seriesRef.current = series;

    const observer = new ResizeObserver((entries) => {
      const bounds = entries[0]?.contentRect;
      if (!bounds) return;
      const width = Math.floor(bounds.width);
      const height = Math.floor(bounds.height);
      if (width > 0 && height > 0) chart.applyOptions({ width, height });
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    async function loadHistory() {
      setHistoryLoading(true);
      setHistoryError("");
      try {
        const query = new URLSearchParams({
          exchange,
          symbol,
          interval,
          limit: "500"
        });
        const response = await fetch(`/api/v1/markets/candles?${query.toString()}`, {
          cache: "no-store",
          signal: controller.signal
        });
        if (!response.ok) {
          const body = await response.json().catch(() => null);
          throw new Error(body?.detail || `Market history request failed (${response.status})`);
        }
        const body = (await response.json()) as { candles: Candle[] };
        if (!active) return;
        const data = body.candles.map((candle) => ({
          time: candle.time as UTCTimestamp,
          open: candle.open,
          high: candle.high,
          low: candle.low,
          close: candle.close
        }));
        seriesRef.current?.setData(data);
        const intervalSeconds: Record<Interval, number> = {
          "1m": 60,
          "5m": 300,
          "15m": 900,
          "30m": 1800,
          "1h": 3600,
          "4h": 14400,
          "6h": 21600,
          "12h": 43200,
          "1d": 86400
        };
        const last = data[data.length - 1];
        aggregateRef.current = last
          ? {
              bucket: Math.floor(Number(last.time) / intervalSeconds[interval]) * intervalSeconds[interval],
              candle: last
            }
          : null;
        chartRef.current?.timeScale().fitContent();
      } catch (cause) {
        if (!active || (cause instanceof DOMException && cause.name === "AbortError")) return;
        setHistoryError(cause instanceof Error ? cause.message : "Could not load market history.");
      } finally {
        if (active) setHistoryLoading(false);
      }
    }

    void loadHistory();
    return () => {
      active = false;
      controller.abort();
    };
  }, [exchange, symbol, interval, onLivePrice]);

  useEffect(() => {
    if (
      !sharedCandle ||
      sharedCandle.exchange !== exchange ||
      sharedCandle.symbol !== symbol ||
      sharedCandle.event_type !== "market_snapshot"
    ) {
      return;
    }

    const oneMinute = sharedCandle.data.candle_1m;
    const oneMinuteTime = Math.floor(Number(oneMinute.start_time_ms) / 1000);
    const intervalSeconds: Record<Interval, number> = {
      "1m": 60,
      "5m": 300,
      "15m": 900,
      "30m": 1800,
      "1h": 3600,
      "4h": 14400,
      "6h": 21600,
      "12h": 43200,
      "1d": 86400
    };
    const bucket = Math.floor(oneMinuteTime / intervalSeconds[interval]) * intervalSeconds[interval];
    const candleValues = {
      open: Number(oneMinute.open),
      high: Number(oneMinute.high),
      low: Number(oneMinute.low),
      close: Number(oneMinute.close)
    };
    if (
      !Number.isFinite(oneMinuteTime) ||
      !Number.isFinite(candleValues.open) ||
      !Number.isFinite(candleValues.high) ||
      !Number.isFinite(candleValues.low) ||
      !Number.isFinite(candleValues.close) ||
      candleValues.close <= 0
    ) {
      return;
    }

    const current = aggregateRef.current;
    if (current && bucket < current.bucket) return;

    let aggregate: CandlestickData<UTCTimestamp>;
    if (current && bucket === current.bucket) {
      aggregate = {
        time: bucket as UTCTimestamp,
        open: current.candle.open,
        high: Math.max(current.candle.high, candleValues.high),
        low: Math.min(current.candle.low, candleValues.low),
        close: candleValues.close
      };
    } else {
      aggregate = {
        time: bucket as UTCTimestamp,
        open: candleValues.open,
        high: candleValues.high,
        low: candleValues.low,
        close: candleValues.close
      };
    }

    aggregateRef.current = { bucket, candle: aggregate };
    seriesRef.current?.update(aggregate);
    onLivePrice(candleValues.close);
  }, [sharedCandle, exchange, symbol, interval, onLivePrice]);

  useEffect(() => {
    if (sharedFeedStatus !== "unavailable") return;

    let active = true;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let heartbeat: number | null = null;
    let staleTimer: number | null = null;
    let lastCandleAt = 0;

    const connect = () => {
      if (!active) return;
      setStreamStatus("connecting");
      const url = exchange === "binance"
        ? `wss://stream.binance.com:9443/ws/${symbol.toLowerCase()}@kline_${interval}`
        : "wss://ws.bitget.com/v2/ws/public";

      socket = new WebSocket(url);

      socket.onopen = () => {
        if (!active) return;
        lastCandleAt = Date.now();
        setStreamStatus("connected");
        if (exchange === "bitget") {
          socket?.send(JSON.stringify({
            op: "subscribe",
            args: [{ instType: "SPOT", channel: bitgetChannel(interval), instId: symbol }]
          }));
          heartbeat = window.setInterval(() => {
            if (socket?.readyState === WebSocket.OPEN) socket.send("ping");
          }, 25000);
        }
      };

      socket.onmessage = (event) => {
        if (!active || event.data === "pong") return;
        try {
          const payload = JSON.parse(String(event.data)) as Record<string, unknown>;
          let candle: CandlestickData<UTCTimestamp> | null = null;

          if (exchange === "binance") {
            const kline = payload.k as Record<string, unknown> | undefined;
            if (kline) {
              candle = {
                time: Math.floor(Number(kline.t) / 1000) as UTCTimestamp,
                open: Number(kline.o),
                high: Number(kline.h),
                low: Number(kline.l),
                close: Number(kline.c)
              };
            }
          } else if (Array.isArray(payload.data) && payload.data.length > 0) {
            const row = payload.data[0] as string[];
            if (Array.isArray(row)) candle = mapCandle(row);
          }

          if (candle && Number.isFinite(candle.close) && candle.close > 0) {
            lastCandleAt = Date.now();
            setStreamStatus("live");
            onLivePrice(candle.close);
            seriesRef.current?.update(candle);
          }
        } catch {
          // Ignore provider control frames and malformed messages; reconnect handles transport loss.
        }
      };

      socket.onerror = () => {
        if (active) setStreamStatus("reconnecting");
      };

      socket.onclose = () => {
        if (heartbeat) clearInterval(heartbeat);
        heartbeat = null;
        if (!active) return;
        setStreamStatus("reconnecting");
        reconnectTimer = window.setTimeout(connect, 3000);
      };
    };

    connect();
    staleTimer = window.setInterval(() => {
      if (
        active &&
        lastCandleAt > 0 &&
        Date.now() - lastCandleAt > 20_000 &&
        socket?.readyState === WebSocket.OPEN
      ) {
        setStreamStatus("reconnecting");
        socket.close();
      }
    }, 5_000);

    return () => {
      active = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (heartbeat) clearInterval(heartbeat);
      if (staleTimer) clearInterval(staleTimer);
      socket?.close();
    };
  }, [exchange, symbol, interval, onLivePrice, sharedFeedStatus]);

  const displayedStreamStatus = sharedFeedStatus === "unavailable"
    ? streamStatus
    : sharedFeedStatus === "live"
      ? "live"
      : sharedFeedStatus === "reconnecting"
        ? "reconnecting"
        : "connecting";

  return (
    <section className="market-chart-panel">
      <div className="market-chart-heading">
        <div>
          <div className="market-chart-title">{symbol.replace("USDT", "")} / USDT</div>
          <div className="market-chart-subtitle">{exchange === "binance" ? "Binance Spot" : "Bitget Spot"} · {interval} candles · UTC</div>
        </div>
        <span className={`market-stream-status ${displayedStreamStatus}`}>
          <span className="market-stream-dot" />
          {displayedStreamStatus === "live" ? "LIVE STREAM" : displayedStreamStatus === "connected" ? "CONNECTED · WAITING FOR CANDLE" : displayedStreamStatus === "connecting" ? "CONNECTING" : "RECONNECTING"}
        </span>
      </div>
      <div className="market-chart-canvas" ref={containerRef} />
      {historyLoading ? <div className="market-chart-message">Loading 500 historical candles…</div> : null}
      {historyError ? <div className="market-chart-error">{historyError}</div> : null}
      <div className="market-chart-footnote">
        {sharedFeedStatus === "unavailable"
          ? "Using a temporary direct public exchange feed until Atlas shared market data is configured."
          : "Live candles are delivered through Atlas's shared public market-data stream. This is market data, not a private account connection."}
      </div>
    </section>
  );
}

export function MarketTerminal() {
  const [exchange, setExchange] = useState<Exchange>("binance");
  const [symbol, setSymbol] = useState<(typeof WATCHLIST)[number]["symbol"]>("BTCUSDT");
  const [interval, setChartInterval] = useState<Interval>("1m");
  const [tickers, setTickers] = useState<Ticker[]>([]);
  const [tickerError, setTickerError] = useState("");
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [livePrice, setLivePrice] = useState<number | null>(null);
  const [sharedFeedStatus, setSharedFeedStatus] = useState<SharedFeedStatus>("checking");
  const [directTickerStatus, setDirectTickerStatus] = useState<DirectTickerStatus>("idle");
  const [sharedCandle, setSharedCandle] = useState<SharedMarketEvent | null>(null);
  const [sharedBtcPrice, setSharedBtcPrice] = useState<number | null>(null);
  const selectedSymbolRef = useRef(symbol);
  const sharedFeedStatusRef = useRef(sharedFeedStatus);
  const directTickerOverridesRef = useRef(new Map<string, Ticker>());

  useEffect(() => {
    selectedSymbolRef.current = symbol;
  }, [symbol]);

  useEffect(() => {
    sharedFeedStatusRef.current = sharedFeedStatus;
  }, [sharedFeedStatus]);

  const activeTicker = useMemo(
    () => tickers.find((ticker) => ticker.symbol === symbol),
    [tickers, symbol]
  );

  useEffect(() => {
    let active = true;
    let source: EventSource | null = null;
    let retryTimer: number | null = null;
    let staleTimer: number | null = null;
    let lastEventAt = 0;
    let serverClockOffsetMs = 0;
    const controller = new AbortController();
    const resetTimer = window.setTimeout(() => {
      if (!active) return;
      sharedFeedStatusRef.current = "checking";
      setSharedFeedStatus("checking");
      setSharedCandle(null);
      setLivePrice(null);
    }, 0);

    const scheduleRetry = () => {
      if (!active || retryTimer) return;
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        void connectSharedFeed();
      }, 15000);
    };

    const applySharedEvent = (payload: SharedMarketEvent): boolean => {
      if (
        payload.exchange !== exchange ||
        payload.symbol !== symbol ||
        payload.event_type !== "market_snapshot" ||
        !Number.isFinite(payload.received_at_ms)
      ) return false;

      // Snapshot age is computed by the feed service. Correct the client's clock
      // against that trusted age so browser clock skew does not reject fresh events.
      const ageMs = Date.now() - payload.received_at_ms - serverClockOffsetMs;
      if (!Number.isFinite(ageMs) || ageMs < -5000 || ageMs > 15000) return false;

      const data = payload.data?.ticker;
      const lastPrice = Number(data?.last_price);
      const change = Number(data?.change_24h_percent);
      const high = Number(data?.high_24h);
      const low = Number(data?.low_24h);
      const baseVolume = Number(data?.base_volume_24h);
      const quoteVolume = Number(data?.quote_volume_24h);
      if (
        !Number.isFinite(lastPrice) || lastPrice <= 0 ||
        !Number.isFinite(change) || !Number.isFinite(high) ||
        !Number.isFinite(low) || !Number.isFinite(baseVolume) ||
        !Number.isFinite(quoteVolume)
      ) return false;

      const nextTicker: Ticker = {
        symbol: payload.symbol,
        last_price: lastPrice,
        change_24h_percent: change,
        high_24h: high,
        low_24h: low,
        base_volume_24h: baseVolume,
        quote_volume_24h: quoteVolume
      };
      setTickers((current) => {
        const existing = current.filter((item) => item.symbol !== payload.symbol);
        return [...existing, nextTicker].sort(
          (left, right) =>
            WATCHLIST.findIndex((asset) => asset.symbol === left.symbol) -
            WATCHLIST.findIndex((asset) => asset.symbol === right.symbol)
        );
      });
      setUpdatedAt(payload.received_at_ms);
      setLivePrice(lastPrice);
      setSharedCandle(payload);
      if (payload.symbol === "BTCUSDT") setSharedBtcPrice(lastPrice);
      lastEventAt = Date.now();
      sharedFeedStatusRef.current = "live";
      setSharedFeedStatus("live");
      return true;
    };

    async function connectSharedFeed() {
      try {
        const snapshotQuery = new URLSearchParams({
          exchange,
          symbol,
          max_age_seconds: "15"
        });
        const snapshot = await fetch(
          `/api/v1/markets/shared/snapshot?${snapshotQuery.toString()}`,
          { cache: "no-store", signal: controller.signal }
        );
        if (!active) return;
        if (!snapshot.ok) {
          sharedFeedStatusRef.current = "unavailable";
          setSharedFeedStatus("unavailable");
          scheduleRetry();
          return;
        }

        const snapshotBody = await snapshot.json() as {
          fresh?: boolean;
          age_ms?: number;
          event?: SharedMarketEvent;
          last_event_id?: string;
        };
        const snapshotAge = Number(snapshotBody.age_ms);
        const snapshotEvent = snapshotBody.event;
        if (
          snapshotBody.fresh !== true ||
          !Number.isFinite(snapshotAge) ||
          snapshotAge < 0 ||
          snapshotAge > 15000 ||
          !snapshotEvent ||
          !Number.isFinite(snapshotEvent.received_at_ms)
        ) {
          sharedFeedStatusRef.current = "unavailable";
          setSharedFeedStatus("unavailable");
          scheduleRetry();
          return;
        }

        // Calibrate the browser-to-service clock offset from the service-computed
        // snapshot age, then apply the same skew correction to subsequent SSE events.
        serverClockOffsetMs = Date.now() - snapshotEvent.received_at_ms - snapshotAge;
        if (!applySharedEvent(snapshotEvent)) {
          sharedFeedStatusRef.current = "unavailable";
          setSharedFeedStatus("unavailable");
          scheduleRetry();
          return;
        }
        lastEventAt = Date.now() - snapshotAge;
        setSharedFeedStatus("live");

        const streamQuery = new URLSearchParams({
          exchange,
          symbols: symbol,
          event_types: "market_snapshot",
          ...(snapshotBody.last_event_id ? { after_event_id: snapshotBody.last_event_id } : {})
        });
        source?.close();
        source = new EventSource(`/api/v1/markets/shared/stream?${streamQuery.toString()}`);

        const acceptEvent = (event: MessageEvent<string>) => {
          if (!active) return;
          try {
            const payload = JSON.parse(event.data) as SharedMarketEvent;
            applySharedEvent(payload);
          } catch {
            // Ignore malformed stream frames; the freshness watchdog handles stalled delivery.
          }
        };

        source.addEventListener("market_snapshot", acceptEvent as EventListener);
        source.onerror = () => {
          if (active) {
            sharedFeedStatusRef.current = "reconnecting";
            setSharedFeedStatus("reconnecting");
          }
        };
        if (staleTimer) clearInterval(staleTimer);
        staleTimer = window.setInterval(() => {
          if (active && lastEventAt > 0 && Date.now() - lastEventAt > 15000) {
            sharedFeedStatusRef.current = "unavailable";
            setSharedFeedStatus("unavailable");
            source?.close();
            source = null;
            scheduleRetry();
          }
        }, 5000);
      } catch (cause) {
        if (!active || (cause instanceof DOMException && cause.name === "AbortError")) return;
        sharedFeedStatusRef.current = "unavailable";
        setSharedFeedStatus("unavailable");
        scheduleRetry();
      }
    }

    void connectSharedFeed();
    return () => {
      active = false;
      controller.abort();
      source?.close();
      if (retryTimer) clearTimeout(retryTimer);
      if (staleTimer) clearInterval(staleTimer);
      clearTimeout(resetTimer);
    };
  }, [exchange, symbol]);

  useEffect(() => {
    let active = true;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let heartbeat: number | null = null;
    let staleTimer: number | null = null;
    let connectedAt = 0;
    let lastMessageAt = 0;

    const publishTicker = (ticker: Ticker | null) => {
      if (!ticker) return;
      directTickerOverridesRef.current.set(ticker.symbol, ticker);
      lastMessageAt = Date.now();
      setDirectTickerStatus("live");
      setTickerError("");
      setUpdatedAt(lastMessageAt);
      setTickers((current) => {
        const existing = current.filter((item) => item.symbol !== ticker.symbol);
        return [...existing, ticker].sort(
          (left, right) =>
            WATCHLIST.findIndex((asset) => asset.symbol === left.symbol) -
            WATCHLIST.findIndex((asset) => asset.symbol === right.symbol)
        );
      });
      if (
        ticker.symbol === selectedSymbolRef.current &&
        sharedFeedStatusRef.current !== "live"
      ) {
        setLivePrice(ticker.last_price);
      }
    };

    const connect = () => {
      if (!active) return;
      setDirectTickerStatus(lastMessageAt > 0 ? "reconnecting" : "connecting");
      const url = exchange === "binance"
        ? `wss://stream.binance.com:9443/stream?${new URLSearchParams({
            streams: WATCHLIST.map((asset) => `${asset.symbol.toLowerCase()}@ticker`).join("/")
          }).toString()}`
        : "wss://ws.bitget.com/v2/ws/public";

      const nextSocket = new WebSocket(url);
      socket = nextSocket;
      nextSocket.onopen = () => {
        if (!active) return;
        connectedAt = Date.now();
        if (exchange === "bitget") {
          const subscriptions = WATCHLIST.map((asset) => ({
            instType: "SPOT",
            channel: "ticker",
            instId: asset.symbol
          }));
          nextSocket.send(JSON.stringify({ op: "subscribe", args: subscriptions }));
          heartbeat = window.setInterval(() => {
            if (nextSocket.readyState === WebSocket.OPEN) nextSocket.send("ping");
          }, 25000);
        }
      };
      nextSocket.onmessage = (event) => {
        if (!active || event.data === "pong") return;
        try {
          const payload: unknown = JSON.parse(String(event.data));
          publishTicker(exchange === "binance"
            ? mapBinanceTicker(payload)
            : mapBitgetTicker(payload));
        } catch {
          // Discard provider acknowledgements and malformed ticker frames.
        }
      };
      nextSocket.onerror = () => {
        if (active) setDirectTickerStatus("reconnecting");
      };
      nextSocket.onclose = () => {
        if (heartbeat) clearInterval(heartbeat);
        heartbeat = null;
        if (!active) return;
        setDirectTickerStatus("reconnecting");
        if (!reconnectTimer) {
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            connect();
          }, 3000);
        }
      };
    };

    connect();
    staleTimer = window.setInterval(() => {
      const newest = Math.max(lastMessageAt, connectedAt);
      if (
        active &&
        newest > 0 &&
        Date.now() - newest > 30000 &&
        socket?.readyState === WebSocket.OPEN
      ) {
        setDirectTickerStatus("reconnecting");
        socket.close();
      }
    }, 5000);

    return () => {
      active = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (heartbeat) clearInterval(heartbeat);
      if (staleTimer) clearInterval(staleTimer);
      socket?.close();
    };
  }, [exchange]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    async function loadTickers() {
      try {
        const query = new URLSearchParams({
          exchange,
          symbols: WATCHLIST.map((item) => item.symbol).join(",")
        });
        const response = await fetch(`/api/v1/markets/tickers?${query.toString()}`, {
          cache: "no-store",
          signal: controller.signal
        });
        if (!response.ok) {
          const body = await response.json().catch(() => null);
          throw new Error(body?.detail || `Market ticker request failed (${response.status})`);
        }
        const result = (await response.json()) as TickersResponse;
        if (!active || sharedFeedStatusRef.current === "live") return;
        const mergedTickers = new Map(result.tickers.map((ticker) => [ticker.symbol, ticker]));
        for (const [tickerSymbol, ticker] of directTickerOverridesRef.current) {
          mergedTickers.set(tickerSymbol, ticker);
        }
        setTickers([...mergedTickers.values()].sort(
          (left, right) =>
            WATCHLIST.findIndex((asset) => asset.symbol === left.symbol) -
            WATCHLIST.findIndex((asset) => asset.symbol === right.symbol)
        ));
        setUpdatedAt(result.retrieved_at);
        setTickerError("");
      } catch (cause) {
        if (!active || (cause instanceof DOMException && cause.name === "AbortError")) return;
        setTickerError(cause instanceof Error ? cause.message : "Market ticker request failed.");
      }
    }

    if (sharedFeedStatus !== "live" && directTickerStatus !== "live") {
      void loadTickers();
    }
    const refresh = sharedFeedStatus === "unavailable" && directTickerStatus !== "live"
      ? setInterval(() => void loadTickers(), 15000)
      : null;
    return () => {
      active = false;
      controller.abort();
      if (refresh) clearInterval(refresh);
    };
  }, [exchange, sharedFeedStatus, directTickerStatus]);

  const handleLivePrice = useCallback((nextPrice: number) => setLivePrice(nextPrice), []);
  const price = livePrice ?? activeTicker?.last_price ?? null;
  const selectedAsset = WATCHLIST.find((asset) => asset.symbol === symbol);

  return (
    <div className="market-terminal">
      <section className="market-terminal-hero">
        <div className="market-terminal-heading">
          <div>
            <p className="market-terminal-eyebrow">ATLAS QUANT · LIVE SPOT MARKETS</p>
            <h1>Markets</h1>
            <p>Live cryptocurrency prices and exchange-native candlestick charts.</p>
          </div>
          <div className="market-terminal-actions">
            <div className="market-provider-switch">
              <label htmlFor="market-exchange">Market source</label>
              <select id="market-exchange" value={exchange} onChange={(event) => {
                directTickerOverridesRef.current.clear();
                setExchange(event.target.value as Exchange);
                setTickers([]);
                setUpdatedAt(null);
                setTickerError("");
                setLivePrice(null);
              }}>
                <option value="binance">Binance Spot</option>
                <option value="bitget">Bitget Spot</option>
              </select>
            </div>
            <Link href="/accounts" className="market-connect-link">
              Connect account <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </div>
        <div className="market-ticker-strip">
          {WATCHLIST.map((asset) => {
            const ticker = tickers.find((item) => item.symbol === asset.symbol);
            const selected = symbol === asset.symbol;
            return (
              <button
                type="button"
                className={`market-ticker-card ${selected ? "selected" : ""}`}
                key={asset.symbol}
                onClick={() => {
                  setSymbol(asset.symbol);
                  setLivePrice(null);
                }}
              >
                <span className="market-ticker-asset">
                  <strong>{asset.base}</strong>
                  <small>{asset.name}</small>
                </span>
                <strong className="market-ticker-price" data-testid={`market-ticker-price-${asset.symbol}`}>
                  {ticker ? `$${formatPrice(ticker.last_price)}` : "—"}
                </strong>
                {ticker ? (
                  <span className={ticker.change_24h_percent >= 0 ? "market-positive" : "market-negative"}>
                    {formatPercent(ticker.change_24h_percent)}
                  </span>
                ) : <span className="market-ticker-loading">Loading</span>}
              </button>
            );
          })}
        </div>
        <div className="market-feed-footer">
          <span>
            <span className={`market-feed-live-dot ${sharedFeedStatus === "live" ? "active" : sharedFeedStatus === "reconnecting" || tickerError ? "error" : "pending"}`} />
            {sharedFeedStatus === "live"
              ? "ATLAS SHARED LIVE FEED"
              : directTickerStatus === "live"
                ? `${exchange.toUpperCase()} PUBLIC LIVE WEBSOCKET`
                : sharedFeedStatus === "connecting" || sharedFeedStatus === "checking"
                  ? "CONNECTING TO SHARED FEED"
                  : sharedFeedStatus === "reconnecting"
                    ? "SHARED FEED RECONNECTING"
                    : directTickerStatus === "reconnecting"
                      ? "DIRECT EXCHANGE FEED RECONNECTING"
                      : tickerError
                        ? tickers.length ? "DIRECT FALLBACK · LAST SNAPSHOT" : "PUBLIC FEED UNAVAILABLE"
                        : updatedAt ? "DIRECT REST SNAPSHOT · CONNECTING EXCHANGE STREAM" : "WAITING FOR MARKET DATA"}
          </span>
          <span data-testid="market-shared-btc-price">
            {sharedFeedStatus === "live" && sharedBtcPrice !== null
              ? `BTCUSDT shared price ${formatPrice(sharedBtcPrice)}`
              : updatedAt
                ? `Last update ${new Date(updatedAt).toLocaleTimeString()}`
                : "Waiting for ticker data"}
          </span>
        </div>
        {tickerError ? <p className="market-ticker-error">{tickerError}</p> : null}
      </section>

      <section className="market-detail-toolbar">
        <div>
          <div className="market-selected-name">{selectedAsset?.name ?? symbol}</div>
          <div className="market-selected-symbol">{symbol} · Spot</div>
        </div>
        <div className="market-selected-price">
          <strong>{price === null ? "—" : `$${formatPrice(price)}`}</strong>
          {activeTicker ? (
            <span className={activeTicker.change_24h_percent >= 0 ? "market-positive" : "market-negative"}>
              {formatPercent(activeTicker.change_24h_percent)} 24h
            </span>
          ) : null}
        </div>
        <div className="market-detail-stats">
          <div><span>24h high</span><strong>{activeTicker ? `$${formatPrice(activeTicker.high_24h)}` : "—"}</strong></div>
          <div><span>24h low</span><strong>{activeTicker ? `$${formatPrice(activeTicker.low_24h)}` : "—"}</strong></div>
          <div><span>24h volume</span><strong>{activeTicker ? `$${formatCompact(activeTicker.quote_volume_24h ?? 0)}` : "—"}</strong></div>
        </div>
      </section>

      <section className="market-chart-workspace">
        <div className="market-chart-controls">
          <div className="market-intervals" role="group" aria-label="Candlestick interval">
            {INTERVALS.map((item) => (
              <button
                type="button"
                className={interval === item ? "active" : ""}
                key={item}
                onClick={() => setChartInterval(item)}
              >
                {item}
              </button>
            ))}
          </div>
          <span className="market-chart-source-label">{exchange.toUpperCase()} · SPOT</span>
        </div>
        <MarketCandleChart
          key={`${exchange}-${symbol}-${interval}`}
          exchange={exchange}
          symbol={symbol}
          interval={interval}
          onLivePrice={handleLivePrice}
          sharedFeedStatus={sharedFeedStatus}
          sharedCandle={sharedCandle}
        />
      </section>

      <section className="market-bottom-note">
        <strong>Market data connection</strong>
        <span>Atlas prefers its shared market-data stream and falls back to exchange-native public WebSockets for watchlist tickers and live candles. Public prices require no account API key; private balances and trading activity remain isolated behind your verified exchange-account connection.</span>
      </section>
    </div>
  );
}
