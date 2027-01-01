test("falls back to direct exchange streaming when shared SSE delivery goes stale", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-31T12:00:00.000Z") });

  await page.route("**/api/v1/markets/shared/snapshot**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        fresh: true,
        age_ms: 10,
        last_event_id: "12345-0",
        event: {
          exchange: "binance",
          symbol: "BTCUSDT",
          event_type: "market_snapshot",
          exchange_time_ms: Date.now() - 15,
          received_at_ms: Date.now() - 10,
          data: {
            ticker: {
              last_price: 94000,
              change_24h_percent: 0.5,
              high_24h: 95000,
              low_24h: 93000,
              base_volume_24h: 100,
              quote_volume_24h: 9400000
            },
            candle_1m: {
              start_time_ms: Date.now() - 60_000,
              open: 93990,
              high: 94020,
              low: 93980,
              close: 94000,
              base_volume: 1,
              quote_volume: 94000,
              closed: false
            }
          }
        }
      })
    });
  });

  await page.route("**/api/v1/markets/tickers**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        tickers: WATCHLIST.map((asset) => ({
          symbol: asset.symbol,
          last_price: asset.price,
          change_24h_percent: 0.5,
          high_24h: asset.price * 1.05,
          low_24h: asset.price * 0.95,
          base_volume_24h: 1000,
          quote_volume_24h: asset.price * 1000
        })),
        retrieved_at: Date.now(),
        source: "REST backfill"
      })
    });
  });

  await page.route("**/api/v1/markets/candles**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        candles: [
          { time: 1767571200, open: 100, high: 104, low: 98, close: 102, base_volume: 12, quote_volume: 1224, closed: true },
          { time: 1767571260, open: 102, high: 106, low: 101, close: 105, base_volume: 15, quote_volume: 1575, closed: true }
        ]
      })
    });
  });

  await page.addInitScript(() => {
    class MockEventSource {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      static readonly CLOSED = 2;

      readyState = MockEventSource.CONNECTING;
      onopen: ((event: Event) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;
      private listeners = new Map<string, Array<(event: Event) => void>>();

      constructor() {
        window.setTimeout(() => {
          this.readyState = MockEventSource.OPEN;
          this.onopen?.(new Event("open"));
          const now = Date.now();
          const event = new MessageEvent("market_snapshot", {
            data: JSON.stringify({
              exchange: "binance",
              symbol: "BTCUSDT",
              event_type: "market_snapshot",
              exchange_time_ms: now,
              received_at_ms: now,
              data: {
                ticker: {
                  last_price: 94000,
                  change_24h_percent: 0.5,
                  high_24h: 95000,
                  low_24h: 93000,
                  base_volume_24h: 100,
                  quote_volume_24h: 9400000
                },
                candle_1m: {
                  start_time_ms: now,
                  open: 94000,
                  high: 94020,
                  low: 93980,
                  close: 94000,
                  base_volume: 1,
                  quote_volume: 94000,
                  closed: false
                }
              }
            })
          });
          for (const listener of this.listeners.get("market_snapshot") ?? []) listener(event);
        }, 0);
      }

      addEventListener(type: string, listener: EventListener) {
        const handlers = this.listeners.get(type) ?? [];
        handlers.push(listener);
        this.listeners.set(type, handlers);
      }

      close() {
        this.readyState = MockEventSource.CLOSED;
      }
    }

    class MockWebSocket {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      static readonly CLOSING = 2;
      static readonly CLOSED = 3;

      readyState = MockWebSocket.CONNECTING;
      onopen: ((event: Event) => void) | null = null;
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;
      onclose: ((event: CloseEvent) => void) | null = null;
      private readonly url: URL;

      constructor(url: string) {
        this.url = new URL(url);
        window.setTimeout(() => {
          this.readyState = MockWebSocket.OPEN;
          this.onopen?.(new Event("open"));
          if (this.url.pathname === "/stream") {
            (window as Window & { __directFallbackConnected?: boolean }).__directFallbackConnected = true;
            window.setTimeout(() => {
              this.onmessage?.(new MessageEvent("message", {
                data: JSON.stringify({
                  stream: "btcusdt@ticker",
                  data: {
                    e: "24hrTicker",
                    s: "BTCUSDT",
                    c: "95000.00",
                    P: "2.50",
                    h: "96000.00",
                    l: "92000.00",
                    v: "120.5",
                    q: "11400000.00"
                  }
                })
              }));
            }, 0);
          } else if (this.url.pathname.startsWith("/ws/")) {
            (window as Window & { __directChartFallbackConnected?: boolean }).__directChartFallbackConnected = true;
            const symbol = this.url.pathname.split("/").pop()?.split("@")[0]?.toUpperCase() ?? "BTCUSDT";
            window.setTimeout(() => {
              this.onmessage?.(new MessageEvent("message", {
                data: JSON.stringify({
                  e: "kline",
                  s: symbol,
                  k: {
                    t: Date.now() - 60_000,
                    i: "1m",
                    o: "94000",
                    h: "94020",
                    l: "93980",
                    c: "95000",
                    v: "1",
                    q: "95000",
                    x: false
                  }
                })
              }));
            }, 0);
          }
        }, 0);
      }

      send() {}

      close() {
        this.readyState = MockWebSocket.CLOSED;
        this.onclose?.(new CloseEvent("close"));
      }
    }

    Object.defineProperty(window, "EventSource", { configurable: true, value: MockEventSource });
    Object.defineProperty(window, "WebSocket", { configurable: true, value: MockWebSocket });
  });

  await page.goto("/markets");
  await page.clock.fastForward(10);
  await expect(page.getByText("ATLAS SHARED LIVE FEED")).toBeVisible();

  await page.clock.fastForward(20_000);
  await page.clock.fastForward(10);

  await expect(page.getByText("BINANCE PUBLIC LIVE WEBSOCKET")).toBeVisible();
  await expect(page.getByTestId("market-ticker-price-BTCUSDT")).toHaveText("$95,000.00");
  await expect.poll(() =>
    page.evaluate(() => (window as Window & { __directChartFallbackConnected?: boolean }).__directChartFallbackConnected)
  ).toBe(true);
  await expect(page.locator(".market-stream-status")).toContainText("LIVE STREAM");
});

test("market terminal consumes shared SSE data when the Atlas feed is fresh", async ({ page }) => {
  await page.route("**/api/v1/markets/shared/snapshot**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        fresh: true,
        age_ms: 25,
        last_event_id: "12345-0",
        event: {
          exchange: "binance",
          symbol: "BTCUSDT",
          event_type: "market_snapshot",
          exchange_time_ms: Date.now() - 35,
          received_at_ms: Date.now() - 25,
          data: {
            ticker: {
              last_price: 41999.5,
              change_24h_percent: 1.2,
              high_24h: 43000,
              low_24h: 41000,
              base_volume_24h: 100,
              quote_volume_24h: 4199950
            },
            candle_1m: {
              start_time_ms: Date.now() - 60_000,
              open: 41990,
              high: 42010,
              low: 41980,
              close: 41999.5,
              base_volume: 1,
              quote_volume: 41999.5,
              closed: false
            }
          }
        }
      })
    });
  });

  await page.route("**/api/v1/markets/tickers**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ tickers: [], retrieved_at: Date.now(), source: "REST backfill" })
    });
  });

  await page.route("**/api/v1/markets/candles**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        candles: [
          { time: 1767571200, open: 100, high: 104, low: 98, close: 102, base_volume: 12, quote_volume: 1224, closed: true },
          { time: 1767571260, open: 102, high: 106, low: 101, close: 105, base_volume: 15, quote_volume: 1575, closed: true }
        ]
      })
    });
  });

  await page.addInitScript(() => {
    class MockEventSource {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      static readonly CLOSED = 2;

      readyState = MockEventSource.CONNECTING;
      onopen: ((event: Event) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;
      private listeners = new Map<string, Array<(event: Event) => void>>();

      constructor(url: string) {
        const parsed = new URL(url, window.location.origin);
        (window as unknown as {
          __marketFeedCursor?: string;
          __marketFeedSymbols?: string;
        }).__marketFeedCursor = parsed.searchParams.get("after_event_id") ?? undefined;
        (window as unknown as { __marketFeedSymbols?: string }).__marketFeedSymbols =
          parsed.searchParams.get("symbols") ?? undefined;
        window.setTimeout(() => {
          this.readyState = MockEventSource.OPEN;
          this.onopen?.(new Event("open"));
          const now = Date.now();
          const emit = (type: string, payload: object) => {
            const message = new MessageEvent(type, { data: JSON.stringify(payload) });
            for (const listener of this.listeners.get(type) ?? []) listener(message);
          };
          emit("market_snapshot", {
            exchange: "binance",
            symbol: "BTCUSDT",
            event_type: "market_snapshot",
            exchange_time_ms: now - 10,
            received_at_ms: now,
            data: {
              ticker: {
                last_price: 42000.5,
                change_24h_percent: 1.25,
                high_24h: 43000,
                low_24h: 41000,
                base_volume_24h: 100,
                quote_volume_24h: 4200000
              },
              candle_1m: {
                start_time_ms: 1767571320000,
                open: 105,
                high: 108,
                low: 103,
                close: 107,
                base_volume: 20,
                quote_volume: 2140,
                closed: false
              }
            }
          });
        }, 3000);
      }

      addEventListener(type: string, listener: EventListener) {
        const handlers = this.listeners.get(type) ?? [];
        handlers.push(listener);
        this.listeners.set(type, handlers);
      }

      close() {
        this.readyState = MockEventSource.CLOSED;
      }
    }

    class MockWebSocket {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      static readonly CLOSING = 2;
      static readonly CLOSED = 3;

      readyState = MockWebSocket.CONNECTING;
      onopen: ((event: Event) => void) | null = null;
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;
      onclose: ((event: CloseEvent) => void) | null = null;

      constructor(url: string) {
        const parsed = new URL(url);
        if (parsed.pathname !== "/stream") {
          throw new Error("A fresh shared chart must not open a direct candlestick WebSocket.");
        }
        window.setTimeout(() => {
          this.readyState = MockWebSocket.OPEN;
          this.onopen?.(new Event("open"));
        }, 0);
      }

      send() {}

      close() {
        this.readyState = MockWebSocket.CLOSED;
        this.onclose?.(new CloseEvent("close"));
      }
    }

    Object.defineProperty(window, "EventSource", { configurable: true, value: MockEventSource });
    Object.defineProperty(window, "WebSocket", { configurable: true, value: ForbiddenWebSocket });
  });

  await page.goto("/markets");

  await expect(page.getByText("ATLAS SHARED LIVE FEED")).toBeVisible();
  await expect(page.getByTestId("market-shared-btc-price")).toContainText("BTCUSDT shared price 41,999.50");
  await expect(page.locator(".market-stream-status")).toContainText("LIVE STREAM");
  await expect.poll(() =>
    page.evaluate(() => (window as Window & { __marketFeedSymbols?: string }).__marketFeedSymbols)
  ).toBe("BTCUSDT");
  await expect.poll(() =>
    page.evaluate(() => (window as Window & { __marketFeedCursor?: string }).__marketFeedCursor)
  ).toBe("12345-0");
  await expect(page.getByTestId("market-shared-btc-price")).toContainText("BTCUSDT shared price 42,000.50");
  await expect(page.locator(".market-stream-status")).toContainText("LIVE STREAM");
  await expect(page.locator(".market-chart-error")).toHaveCount(0);
});


test("uses the shared feed only for the selected pilot symbol and falls back for unsupported symbols", async ({ page }) => {
  const requestedSnapshotSymbols: string[] = [];

  await page.route("**/api/v1/markets/shared/snapshot**", async (route) => {
    const url = new URL(route.request().url());
    const selected = url.searchParams.get("symbol") ?? "";
    requestedSnapshotSymbols.push(selected);
    if (selected !== "BTCUSDT") {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ detail: "shared market-data snapshot not available" })
      });
      return;
    }

    const now = Date.now();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        fresh: true,
        age_ms: 10,
        last_event_id: "12345-0",
        event: {
          exchange: "binance",
          symbol: "BTCUSDT",
          event_type: "market_snapshot",
          exchange_time_ms: now - 5,
          received_at_ms: now - 10,
          data: {
            ticker: {
              last_price: 95000,
              change_24h_percent: 0.5,
              high_24h: 96000,
              low_24h: 94000,
              base_volume_24h: 100,
              quote_volume_24h: 9500000
            },
            candle_1m: {
              start_time_ms: now - 60_000,
              open: 94900,
              high: 95100,
              low: 94800,
              close: 95000,
              base_volume: 1,
              quote_volume: 95000,
              closed: false
            }
          }
        }
      })
    });
  });

  await page.route("**/api/v1/markets/tickers**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        tickers: WATCHLIST.map((asset) => ({
          symbol: asset.symbol,
          last_price: asset.price,
          change_24h_percent: 0.5,
          high_24h: asset.price * 1.05,
          low_24h: asset.price * 0.95,
          base_volume_24h: 1000,
          quote_volume_24h: asset.price * 1000
        })),
        retrieved_at: Date.now(),
        source: "REST backfill"
      })
    });
  });

  await page.route("**/api/v1/markets/candles**", async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        candles: [
          { time: 1767571200, open: 100, high: 104, low: 98, close: 102, base_volume: 12, quote_volume: 1224, closed: true },
          { time: 1767571260, open: 102, high: 106, low: 101, close: 105, base_volume: 15, quote_volume: 1575, closed: true }
        ],
        exchange: url.searchParams.get("exchange"),
        symbol: url.searchParams.get("symbol"),
        interval: url.searchParams.get("interval")
      })
    });
  });

  await page.addInitScript(() => {
    class MockEventSource {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      static readonly CLOSED = 2;
      readyState = MockEventSource.CONNECTING;
      onopen: ((event: Event) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;
      addEventListener() {}
      close() {}

      constructor(url: string) {
        (window as Window & { __sharedFeedSymbols?: string[] }).__sharedFeedSymbols ??= [];
        (window as Window & { __sharedFeedSymbols: string[] }).__sharedFeedSymbols.push(
          new URL(url, window.location.origin).searchParams.get("symbols") ?? ""
        );
        window.setTimeout(() => {
          this.readyState = MockEventSource.OPEN;
          this.onopen?.(new Event("open"));
        }, 0);
      }
    }

    class MockWebSocket {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      static readonly CLOSING = 2;
      static readonly CLOSED = 3;
      readyState = MockWebSocket.CONNECTING;
      onopen: ((event: Event) => void) | null = null;
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;
      onclose: ((event: CloseEvent) => void) | null = null;
      private readonly url: URL;

      constructor(url: string) {
        this.url = new URL(url);
        window.setTimeout(() => {
          this.readyState = MockWebSocket.OPEN;
          this.onopen?.(new Event("open"));
          if (this.url.pathname === "/stream") {
            this.onmessage?.(new MessageEvent("message", {
              data: JSON.stringify({
                stream: "ethusdt@ticker",
                data: {
                  e: "24hrTicker",
                  s: "ETHUSDT",
                  c: "3600.50",
                  P: "0.50",
                  h: "3700",
                  l: "3500",
                  v: "250",
                  q: "900000"
                }
              })
            }));
          } else if (this.url.pathname.startsWith("/ws/")) {
            (window as Window & { __directChartFallbackConnected?: boolean }).__directChartFallbackConnected = true;
            this.onmessage?.(new MessageEvent("message", {
              data: JSON.stringify({
                e: "kline",
                s: "ETHUSDT",
                k: {
                  t: Date.now() - 60_000,
                  i: "1m",
                  o: "3600",
                  h: "3602",
                  l: "3598",
                  c: "3600.50",
                  v: "2",
                  q: "7201",
                  x: false
                }
              })
            }));
          }
        }, 0);
      }

      send() {}
      close() {
        this.readyState = MockWebSocket.CLOSED;
        this.onclose?.(new CloseEvent("close"));
      }
    }

    Object.defineProperty(window, "EventSource", { configurable: true, value: MockEventSource });
    Object.defineProperty(window, "WebSocket", { configurable: true, value: MockWebSocket });
  });

  await page.goto("/markets");
  await expect(page.getByText("ATLAS SHARED LIVE FEED")).toBeVisible();
  await expect(page.getByTestId("market-shared-btc-price")).toContainText("$95,000.00");

  await page.getByRole("button", { name: /\bETH\b/ }).click();
  await expect(page.locator(".market-chart-title")).toHaveText("ETH / USDT");
  await expect.poll(() => requestedSnapshotSymbols).toContain("ETHUSDT");
  await expect(page.getByText("BINANCE PUBLIC LIVE WEBSOCKET")).toBeVisible();
  await expect(page.locator(".market-stream-status")).toContainText("LIVE STREAM");
  await expect.poll(() =>
    page.evaluate(() => (window as Window & { __directChartFallbackConnected?: boolean }).__directChartFallbackConnected)
  ).toBe(true);
});
