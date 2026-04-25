import { fetchQuote } from "./stocks";
import { logger } from "./logger";

const REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;
const RETRY_INTERVAL_MS = 60 * 60 * 1000;
const PER_TICKER_DELAY_MS = 250;

export const SECTOR_REFRESH_DESCRIPTION = "Refreshed once a day";

const SECTOR_BASKETS: Record<string, string[]> = {
  Technology: [
    "AAPL", "MSFT", "NVDA", "GOOGL", "ORCL",
    "CRM", "ADBE", "AVGO", "AMD", "CSCO",
  ],
  "Communication Services": [
    "META", "NFLX", "DIS", "CMCSA", "T", "VZ", "TMUS", "EA",
  ],
  "Consumer Cyclical": [
    "AMZN", "TSLA", "HD", "MCD", "NKE", "SBUX", "BKNG", "LOW",
  ],
  "Consumer Defensive": [
    "WMT", "COST", "PG", "KO", "PEP", "PM", "MO", "CL",
  ],
  Healthcare: [
    "UNH", "JNJ", "LLY", "PFE", "ABBV", "MRK", "TMO", "ABT",
  ],
  "Financial Services": [
    "JPM", "BAC", "WFC", "GS", "MS", "C", "AXP", "BLK", "V", "MA",
  ],
  Industrials: [
    "GE", "CAT", "UNP", "BA", "HON", "RTX", "UPS", "LMT",
  ],
  Energy: [
    "XOM", "CVX", "COP", "SLB", "EOG", "PSX", "MPC",
  ],
  "Basic Materials": [
    "LIN", "FCX", "NEM", "NUE", "APD", "SHW",
  ],
  "Real Estate": [
    "PLD", "AMT", "EQIX", "CCI", "PSA", "O", "SPG",
  ],
  Utilities: [
    "NEE", "DUK", "SO", "AEP", "D", "EXC",
  ],
};

const STATIC_DEFAULTS: Record<string, { pe: number; revenueGrowth: number }> = {
  Technology: { pe: 30, revenueGrowth: 10 },
  "Communication Services": { pe: 20, revenueGrowth: 7 },
  "Consumer Cyclical": { pe: 22, revenueGrowth: 6 },
  "Consumer Defensive": { pe: 22, revenueGrowth: 5 },
  Healthcare: { pe: 25, revenueGrowth: 7 },
  "Financial Services": { pe: 13, revenueGrowth: 5 },
  Industrials: { pe: 22, revenueGrowth: 6 },
  Energy: { pe: 13, revenueGrowth: 3 },
  "Basic Materials": { pe: 16, revenueGrowth: 4 },
  "Real Estate": { pe: 30, revenueGrowth: 5 },
  Utilities: { pe: 18, revenueGrowth: 3 },
};

type SectorMediansEntry = {
  pe: number | null;
  revenueGrowth: number | null;
};

const liveCache: Record<string, SectorMediansEntry> = {};
const liveRefreshedAt: Record<string, Date> = {};
let lastRefreshAt: Date | null = null;
let refreshInFlight: Promise<void> | null = null;
let scheduledTimer: NodeJS.Timeout | null = null;

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function computeSectorMedians(
  sector: string,
  tickers: string[],
): Promise<SectorMediansEntry> {
  const peValues: number[] = [];
  const growthValues: number[] = [];

  for (const ticker of tickers) {
    try {
      const quote = await fetchQuote(ticker);
      if (
        quote.trailingPE !== null &&
        Number.isFinite(quote.trailingPE) &&
        quote.trailingPE > 0 &&
        quote.trailingPE < 500
      ) {
        peValues.push(quote.trailingPE);
      }
      if (
        quote.revenueGrowth !== null &&
        Number.isFinite(quote.revenueGrowth)
      ) {
        growthValues.push(quote.revenueGrowth);
      }
    } catch (err) {
      logger.warn(
        { err, ticker, sector },
        "Sector median: failed to fetch ticker, skipping",
      );
    }
    await sleep(PER_TICKER_DELAY_MS);
  }

  return {
    pe: median(peValues),
    revenueGrowth: median(growthValues),
  };
}

async function runRefresh(): Promise<void> {
  logger.info("Sector medians refresh: starting");
  const start = Date.now();
  let updatedSectors = 0;

  for (const [sector, tickers] of Object.entries(SECTOR_BASKETS)) {
    try {
      const result = await computeSectorMedians(sector, tickers);
      if (result.pe !== null || result.revenueGrowth !== null) {
        liveCache[sector] = result;
        liveRefreshedAt[sector] = new Date();
        updatedSectors += 1;
      } else {
        logger.warn(
          { sector },
          "Sector median: no valid data points; keeping previous values",
        );
      }
    } catch (err) {
      logger.error({ err, sector }, "Sector median: sector refresh failed");
    }
  }

  lastRefreshAt = new Date();
  logger.info(
    { updatedSectors, durationMs: Date.now() - start },
    "Sector medians refresh: complete",
  );
}

export async function refreshSectorMedians(): Promise<void> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = runRefresh().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

export function getSectorMedians(
  sector: string | null,
): {
  pe: number | null;
  revenueGrowth: number | null;
  refreshedAt: Date | null;
} {
  if (!sector) return { pe: null, revenueGrowth: null, refreshedAt: null };
  const live = liveCache[sector];
  if (live) {
    return {
      pe: live.pe,
      revenueGrowth: live.revenueGrowth,
      refreshedAt: liveRefreshedAt[sector] ?? null,
    };
  }
  const fallback = STATIC_DEFAULTS[sector];
  if (!fallback) return { pe: null, revenueGrowth: null, refreshedAt: null };
  return {
    pe: fallback.pe,
    revenueGrowth: fallback.revenueGrowth,
    refreshedAt: null,
  };
}

export function getSectorMediansMeta(): {
  refreshedAt: Date | null;
  intervalMs: number;
} {
  return { refreshedAt: lastRefreshAt, intervalMs: REFRESH_INTERVAL_MS };
}

export function startSectorMediansScheduler(): void {
  if (scheduledTimer !== null) return;

  const tick = async (): Promise<void> => {
    try {
      await refreshSectorMedians();
      scheduledTimer = setTimeout(() => {
        void tick();
      }, REFRESH_INTERVAL_MS);
    } catch (err) {
      logger.error(
        { err },
        "Sector medians refresh failed; will retry sooner",
      );
      scheduledTimer = setTimeout(() => {
        void tick();
      }, RETRY_INTERVAL_MS);
    }
    if (scheduledTimer && typeof scheduledTimer.unref === "function") {
      scheduledTimer.unref();
    }
  };

  // Mark immediately so concurrent calls don't double-schedule.
  scheduledTimer = setTimeout(() => {
    void tick();
  }, 0);
  if (scheduledTimer && typeof scheduledTimer.unref === "function") {
    scheduledTimer.unref();
  }
}
