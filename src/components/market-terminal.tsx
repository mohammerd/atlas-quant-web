"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { TestnetOrderTicket } from "@/components/testnet-order-ticket";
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

function MarketCandleChart({
  exchange,
  symbol,
  interval,
  onLivePrice
}: {
  exchange: Exchange;
  symbol: string;
  interval: Interval;
  onLivePrice: (price: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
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
    let active = true;
    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let heartbeat: ReturnType<typeof setInterval> | null = null;

    const connect = () => {
      if (!active) return;
      setStreamStatus("connecting");
      const url = exchange === "binance"
        ? `wss://stream.binance.com:9443/ws/${symbol.toLowerCase()}@kline_${interval}`
        : "wss://ws.bitget.com/v2/ws/public";

      socket = new WebSocket(url);

      socket.onopen = () => {
        if (!active) return;
        setStreamStatus("connected");
        if (exchange === "bitget") {
          socket?.send(JSON.stringify({
            op: "subscribe",
            args: [{ instType: "SPOT", channel: bitgetChannel(interval), instId: symbol }]
          }));
          heartbeat = setInterval(() => {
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
            seriesRef.current?.update(candle);
            setStreamStatus("live");
            onLivePrice(candle.close);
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
        reconnectTimer = setTimeout(connect, 3000);
      };
    };

    connect();
    return () => {
      active = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (heartbeat) clearInterval(heartbeat);
      socket?.close();
    };
  }, [exchange, symbol, interval, onLivePrice]);

  return (
    <section className="market-chart-panel">
      <div className="market-chart-heading">
        <div>
          <div className="market-chart-title">{symbol.replace("USDT", "")} / USDT</div>
          <div className="market-chart-subtitle">{exchange === "binance" ? "Binance Spot" : "Bitget Spot"} · {interval} candles · UTC</div>
        </div>
        <span className={`market-stream-status ${streamStatus}`}>
          <span className="market-stream-dot" />
          {streamStatus === "live" ? "LIVE STREAM" : streamStatus === "connected" ? "CONNECTED · WAITING FOR CANDLE" : streamStatus === "connecting" ? "CONNECTING" : "RECONNECTING"}
        </span>
      </div>
      <div className="market-chart-canvas" ref={containerRef} />
      {historyLoading ? <div className="market-chart-message">Loading 500 historical candles…</div> : null}
      {historyError ? <div className="market-chart-error">{historyError}</div> : null}
      <div className="market-chart-footnote">
        Live candle updates come directly from the selected exchange public spot stream. This is market data, not an account connection.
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

  const activeTicker = useMemo(
    () => tickers.find((ticker) => ticker.symbol === symbol),
    [tickers, symbol]
  );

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
        if (!active) return;
        setTickers(result.tickers);
        setUpdatedAt(result.retrieved_at);
        setTickerError("");
      } catch (cause) {
        if (!active || (cause instanceof DOMException && cause.name === "AbortError")) return;
        setTickerError(cause instanceof Error ? cause.message : "Market ticker request failed.");
      }
    }

    void loadTickers();
    const refresh = setInterval(() => void loadTickers(), 15000);
    return () => {
      active = false;
      controller.abort();
      clearInterval(refresh);
    };
  }, [exchange]);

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
                <strong className="market-ticker-price">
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
            <span className={`market-feed-live-dot ${tickerError ? "error" : updatedAt ? "active" : "pending"}`} />
            {tickerError
              ? tickers.length ? "LAST SNAPSHOT · REFRESH FAILED" : "PUBLIC FEED UNAVAILABLE"
              : updatedAt ? "PUBLIC TICKER SNAPSHOT" : "CONNECTING TO PUBLIC FEED"}
          </span>
          <span>{updatedAt ? `Ticker snapshot ${new Date(updatedAt).toLocaleTimeString()}` : "Waiting for ticker data"}</span>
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
        />
      </section>

      <TestnetOrderTicket instrumentId={`${selectedAsset?.base ?? "BTC"}/USDT`} />

      <section className="market-bottom-note">
        <strong>Market data connection</strong>
        <span>Public price and candle feeds are independent of private exchange-account access. Your balances and trading activity will appear only after you connect and verify your own API credentials.</span>
      </section>
    </div>
  );
}
