import YahooFinance from "yahoo-finance2";
import { getSectorMedians } from "./sector-medians";

const yahooFinance = new YahooFinance({
  suppressNotices: ["yahooSurvey", "ripHistorical"],
});

const QUOTE_TTL_MS = 10 * 60 * 1000;
const HISTORY_TTL_MS = 30 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;

type CacheEntry<T> = { value: T; expiresAt: number };

class LRUCache<T> {
  private map = new Map<string, CacheEntry<T>>();
  constructor(private max: number) {}
  get(key: string): T | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.map.delete(key);
      return undefined;
    }
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }
  set(key: string, value: T, ttlMs: number): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, { value, expiresAt: Date.now() + ttlMs });
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }
}

const quoteCache = new LRUCache<StockQuoteData>(MAX_CACHE_ENTRIES);
const historyCache = new LRUCache<StockHistoryData>(MAX_CACHE_ENTRIES);
const EARNINGS_TTL_MS = 60 * 60 * 1000;
const earningsCache = new LRUCache<EarningsInfo>(MAX_CACHE_ENTRIES);

const TICKER_RE = /^[A-Z][A-Z0-9.\-]{0,11}$/;
export function validateTicker(raw: string): string | null {
  const t = raw.trim().toUpperCase();
  if (!TICKER_RE.test(t)) return null;
  return t;
}

export class TickerNotFoundError extends Error {
  constructor(ticker: string) {
    super(`Ticker not found: ${ticker}`);
    this.name = "TickerNotFoundError";
  }
}

export type StockQuoteData = {
  ticker: string;
  name: string | null;
  exchange: string | null;
  sector: string | null;
  industry: string | null;
  currency: string | null;
  price: number | null;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  marketCap: number | null;
  sharesOutstanding: number | null;
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
  trailingPE: number | null;
  forwardPE: number | null;
  pegRatio: number | null;
  priceToSales: number | null;
  priceToBook: number | null;
  enterpriseToEbitda: number | null;
  dividendYield: number | null;
  beta: number | null;
  revenueGrowth: number | null;
  earningsGrowth: number | null;
  grossMargin: number | null;
  operatingMargin: number | null;
  profitMargin: number | null;
  returnOnEquity: number | null;
  debtToEquity: number | null;
  totalDebt: number | null;
  ebitda: number | null;
  debtToEbitda: number | null;
  freeCashflow: number | null;
  fcfYield: number | null;
  nextEarningsDate: Date | null;
  isEarningsDateEstimate: boolean | null;
  marketState: string | null;
  sectorMedianPE: number | null;
  sectorMedianRevenueGrowth: number | null;
  sectorMediansAsOf: Date | null;
  targetMeanPrice: number | null;
  targetLowPrice: number | null;
  targetHighPrice: number | null;
  targetMedianPrice: number | null;
  recommendationKey: string | null;
  recommendationMean: number | null;
  numberOfAnalystOpinions: number | null;
  recommendationStrongBuy: number | null;
  recommendationBuy: number | null;
  recommendationHold: number | null;
  recommendationSell: number | null;
  recommendationStrongSell: number | null;
  recommendationTrend: RecommendationTrendRowData[];
  summary: string | null;
  website: string | null;
  asOf: Date;
};

export type RecommendationTrendRowData = {
  period: string;
  strongBuy: number | null;
  buy: number | null;
  hold: number | null;
  sell: number | null;
  strongSell: number | null;
};

export type StockHistoryPointData = {
  date: Date;
  close: number;
  sma50: number | null;
  sma200: number | null;
};

export type AnalystEventData = {
  date: Date;
  firm: string;
  action: string;
  fromGrade: string | null;
  toGrade: string | null;
};

export type StockHistoryData = {
  ticker: string;
  points: StockHistoryPointData[];
  analystEvents: AnalystEventData[];
  asOf: Date;
};

const num = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return null;
  return n;
};

function normalizeTicker(input: string): string {
  const valid = validateTicker(input);
  if (valid) return valid;
  return input.trim().toUpperCase().slice(0, 12);
}

async function withRetry<T>(fn: () => Promise<T>, retries = 1): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i < retries) await new Promise((r) => setTimeout(r, 250));
    }
  }
  throw lastErr;
}

export async function fetchQuote(rawTicker: string): Promise<StockQuoteData> {
  const ticker = normalizeTicker(rawTicker);
  if (!ticker) throw new TickerNotFoundError(rawTicker);

  const cached = quoteCache.get(ticker);
  if (cached) return cached;

  type AnyObj = Record<string, unknown> & {
    price?: Record<string, unknown>;
    summaryDetail?: Record<string, unknown>;
    defaultKeyStatistics?: Record<string, unknown>;
    financialData?: Record<string, unknown>;
    summaryProfile?: Record<string, unknown>;
    assetProfile?: Record<string, unknown>;
    calendarEvents?: Record<string, unknown>;
    recommendationTrend?: Record<string, unknown>;
  };
  let summary: AnyObj;
  try {
    summary = (await withRetry(() =>
      yahooFinance.quoteSummary(ticker, {
        modules: [
          "price",
          "summaryDetail",
          "defaultKeyStatistics",
          "financialData",
          "summaryProfile",
          "assetProfile",
          "calendarEvents",
          "recommendationTrend",
        ],
      }),
    )) as AnyObj;
  } catch (err) {
    const msg = (err as Error)?.message ?? "";
    if (/not found|invalid|no data/i.test(msg)) {
      throw new TickerNotFoundError(rawTicker);
    }
    throw err;
  }

  const price = summary.price ?? {};
  const detail = summary.summaryDetail ?? {};
  const stats = summary.defaultKeyStatistics ?? {};
  const fin = summary.financialData ?? {};
  const profile = summary.summaryProfile ?? summary.assetProfile ?? {};
  const calendar = (summary.calendarEvents ?? {}) as {
    earnings?: {
      earningsDate?: Date[];
      isEarningsDateEstimate?: boolean;
    };
  };

  const earningsDates = calendar.earnings?.earningsDate ?? [];
  // Compare against the start of "today" so a same-day earnings date that
  // arrives as midnight UTC is still treated as upcoming, not missed.
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const earningsCutoff = startOfToday.getTime();
  const upcomingEarnings = earningsDates
    .map((d) => (d instanceof Date ? d : new Date(d as unknown as string)))
    .filter((d) => !Number.isNaN(d.getTime()) && d.getTime() >= earningsCutoff)
    .sort((a, b) => a.getTime() - b.getTime());
  const nextEarningsDate = upcomingEarnings[0] ?? null;
  const isEarningsDateEstimate =
    nextEarningsDate !== null
      ? (calendar.earnings?.isEarningsDateEstimate ?? null)
      : null;

  const sectorName = (profile as { sector?: string }).sector ?? null;
  const sectorMedians = getSectorMedians(sectorName);

  type TrendRow = {
    period?: string;
    strongBuy?: number;
    buy?: number;
    hold?: number;
    sell?: number;
    strongSell?: number;
  };
  const recTrend = (summary.recommendationTrend ?? {}) as {
    trend?: TrendRow[];
  };
  const trendRows = Array.isArray(recTrend.trend) ? recTrend.trend : [];
  // Period "0m" is the most recent month; fall back to the first available row.
  const currentTrend =
    trendRows.find((t) => t.period === "0m") ?? trendRows[0] ?? null;
  const recommendationTrend: RecommendationTrendRowData[] = trendRows
    .filter(
      (t): t is TrendRow & { period: string } =>
        typeof t.period === "string" && t.period.length > 0,
    )
    .map((t) => ({
      period: t.period,
      strongBuy: num(t.strongBuy),
      buy: num(t.buy),
      hold: num(t.hold),
      sell: num(t.sell),
      strongSell: num(t.strongSell),
    }));
  const recKey = (fin.recommendationKey as string | undefined) ?? null;
  const normalizedRecKey =
    recKey && recKey.toLowerCase() !== "none" ? recKey : null;

  const currentPrice =
    num(price.regularMarketPrice) ?? num(fin.currentPrice);
  const prevClose = num(price.regularMarketPreviousClose);
  const change =
    currentPrice !== null && prevClose !== null
      ? currentPrice - prevClose
      : null;
  const changePercent =
    change !== null && prevClose !== null && prevClose !== 0
      ? (change / prevClose) * 100
      : null;

  const marketCap = num(price.marketCap) ?? num(summary.price?.marketCap);
  const fcf = num(fin.freeCashflow);
  const fcfYield =
    fcf !== null && marketCap !== null && marketCap > 0
      ? (fcf / marketCap) * 100
      : null;
  const totalDebt = num(fin.totalDebt);
  const ebitda = num(fin.ebitda);
  const debtToEbitda =
    totalDebt !== null && ebitda !== null && ebitda > 0
      ? totalDebt / ebitda
      : null;

  const data: StockQuoteData = {
    ticker,
    name:
      (price.longName as string | undefined) ??
      (price.shortName as string | undefined) ??
      ticker,
    exchange: (price.exchangeName as string | undefined) ?? null,
    sector: sectorName,
    industry: (profile as { industry?: string }).industry ?? null,
    currency: (price.currency as string | undefined) ?? null,
    price: currentPrice,
    previousClose: prevClose,
    change,
    changePercent,
    marketCap,
    sharesOutstanding: num(stats.sharesOutstanding),
    fiftyTwoWeekHigh: num(detail.fiftyTwoWeekHigh),
    fiftyTwoWeekLow: num(detail.fiftyTwoWeekLow),
    trailingPE: num(detail.trailingPE) ?? num(summary.price?.trailingPE),
    forwardPE: num(detail.forwardPE) ?? num(stats.forwardPE),
    pegRatio: num(stats.pegRatio),
    priceToSales: num(detail.priceToSalesTrailing12Months),
    priceToBook: num(stats.priceToBook),
    enterpriseToEbitda: num(stats.enterpriseToEbitda),
    dividendYield:
      num(detail.dividendYield) !== null
        ? (num(detail.dividendYield) as number) * 100
        : null,
    beta: num(detail.beta) ?? num(stats.beta),
    revenueGrowth:
      num(fin.revenueGrowth) !== null
        ? (num(fin.revenueGrowth) as number) * 100
        : null,
    earningsGrowth:
      num(fin.earningsGrowth) !== null
        ? (num(fin.earningsGrowth) as number) * 100
        : null,
    grossMargin:
      num(fin.grossMargins) !== null
        ? (num(fin.grossMargins) as number) * 100
        : null,
    operatingMargin:
      num(fin.operatingMargins) !== null
        ? (num(fin.operatingMargins) as number) * 100
        : null,
    profitMargin:
      num(fin.profitMargins) !== null
        ? (num(fin.profitMargins) as number) * 100
        : null,
    returnOnEquity:
      num(fin.returnOnEquity) !== null
        ? (num(fin.returnOnEquity) as number) * 100
        : null,
    debtToEquity: num(fin.debtToEquity),
    totalDebt,
    ebitda,
    debtToEbitda,
    freeCashflow: fcf,
    fcfYield,
    nextEarningsDate,
    isEarningsDateEstimate,
    marketState: (price.marketState as string | undefined) ?? null,
    sectorMedianPE: sectorMedians.pe,
    sectorMedianRevenueGrowth: sectorMedians.revenueGrowth,
    sectorMediansAsOf: sectorMedians.refreshedAt,
    targetMeanPrice: num(fin.targetMeanPrice),
    targetLowPrice: num(fin.targetLowPrice),
    targetHighPrice: num(fin.targetHighPrice),
    targetMedianPrice: num(fin.targetMedianPrice),
    recommendationKey: normalizedRecKey,
    recommendationMean: num(fin.recommendationMean),
    numberOfAnalystOpinions: num(fin.numberOfAnalystOpinions),
    recommendationStrongBuy: currentTrend ? num(currentTrend.strongBuy) : null,
    recommendationBuy: currentTrend ? num(currentTrend.buy) : null,
    recommendationHold: currentTrend ? num(currentTrend.hold) : null,
    recommendationSell: currentTrend ? num(currentTrend.sell) : null,
    recommendationStrongSell: currentTrend
      ? num(currentTrend.strongSell)
      : null,
    recommendationTrend,
    summary: (profile as { longBusinessSummary?: string }).longBusinessSummary ?? null,
    website: (profile as { website?: string }).website ?? null,
    asOf: new Date(),
  };

  quoteCache.set(ticker, data, QUOTE_TTL_MS);
  return data;
}

function rollingMean(values: (number | null)[], window: number, idx: number): number | null {
  if (idx + 1 < window) return null;
  let sum = 0;
  for (let i = idx - window + 1; i <= idx; i++) {
    const v = values[i];
    if (v === null || v === undefined) return null;
    sum += v;
  }
  return sum / window;
}

export async function fetchHistory(rawTicker: string): Promise<StockHistoryData> {
  const ticker = normalizeTicker(rawTicker);
  if (!ticker) throw new TickerNotFoundError(rawTicker);

  const cached = historyCache.get(ticker);
  if (cached) return cached;

  const period2 = new Date();
  const period1 = new Date();
  period1.setFullYear(period1.getFullYear() - 1);
  period1.setDate(period1.getDate() - 14);

  type HistRow = { date: Date; close: number | null | undefined };
  let rows: HistRow[];
  try {
    rows = (await withRetry(() =>
      yahooFinance.historical(ticker, {
        period1,
        period2,
        interval: "1d",
      }),
    )) as unknown as HistRow[];
  } catch (err) {
    const msg = (err as Error)?.message ?? "";
    if (/not found|invalid|no data/i.test(msg)) {
      throw new TickerNotFoundError(rawTicker);
    }
    throw err;
  }

  if (!rows || rows.length === 0) throw new TickerNotFoundError(rawTicker);

  const sorted = rows
    .filter((r) => r.close !== null && r.close !== undefined)
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  const closes = sorted.map((r) => r.close as number);
  const points: StockHistoryPointData[] = sorted.map((r, i) => ({
    date: r.date,
    close: r.close as number,
    sma50: rollingMean(closes, 50, i),
    sma200: rollingMean(closes, 200, i),
  }));

  // Fetch analyst upgrade/downgrade history alongside price history.
  // This is best-effort — if Yahoo doesn't have it, we just return an empty array.
  const chartStart = points[0]?.date.getTime() ?? period1.getTime();
  const chartEnd = points[points.length - 1]?.date.getTime() ?? period2.getTime();
  const analystEvents = await fetchAnalystEvents(ticker, chartStart, chartEnd);

  const data: StockHistoryData = {
    ticker,
    points,
    analystEvents,
    asOf: new Date(),
  };
  historyCache.set(ticker, data, HISTORY_TTL_MS);
  return data;
}

// Yahoo's epochGradeDate is normally a Date, but a numeric epoch can sneak
// through. Treat values smaller than year-2001-in-ms as seconds-since-epoch
// rather than milliseconds, so we don't end up plotting events in 1970.
const EPOCH_MS_THRESHOLD = 1_000_000_000_000;
function parseEpochGradeDate(raw: unknown): Date | null {
  if (raw instanceof Date) return raw;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const ms = Math.abs(raw) < EPOCH_MS_THRESHOLD ? raw * 1000 : raw;
    return new Date(ms);
  }
  if (typeof raw === "string" && raw.length > 0) {
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && /^\d+$/.test(raw.trim())) {
      const ms = Math.abs(asNum) < EPOCH_MS_THRESHOLD ? asNum * 1000 : asNum;
      return new Date(ms);
    }
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

async function fetchAnalystEvents(
  ticker: string,
  chartStart: number,
  chartEnd: number,
): Promise<AnalystEventData[]> {
  type RawEvent = {
    epochGradeDate?: Date | string | number;
    firm?: string;
    action?: string;
    fromGrade?: string;
    toGrade?: string;
  };
  type RawHistory = {
    upgradeDowngradeHistory?: { history?: RawEvent[] };
  };

  let summary: RawHistory;
  try {
    summary = (await yahooFinance.quoteSummary(ticker, {
      modules: ["upgradeDowngradeHistory"],
    })) as RawHistory;
  } catch {
    return [];
  }

  const raw = summary.upgradeDowngradeHistory?.history ?? [];
  const events: AnalystEventData[] = [];
  for (const r of raw) {
    const d = parseEpochGradeDate(r.epochGradeDate);
    if (!d || Number.isNaN(d.getTime())) continue;
    const ts = d.getTime();
    if (ts < chartStart || ts > chartEnd) continue;
    const firm = (r.firm ?? "").trim();
    const action = (r.action ?? "").trim();
    if (!firm || !action) continue;
    events.push({
      date: d,
      firm,
      action,
      fromGrade: r.fromGrade?.trim() || null,
      toGrade: r.toGrade?.trim() || null,
    });
  }
  events.sort((a, b) => a.date.getTime() - b.date.getTime());
  return events;
}

export const STOCK_DISCLAIMER =
  "This is informational only and not investment advice, a recommendation, or a solicitation to buy, sell, or hold any security. Consult a licensed financial advisor before making investment decisions.";

export type EarningsInfo = {
  ticker: string;
  nextEarningsDate: Date | null;
  isEarningsDateEstimate: boolean | null;
};

export async function fetchEarningsInfo(
  rawTicker: string,
): Promise<EarningsInfo> {
  const ticker = normalizeTicker(rawTicker);
  if (!ticker) {
    return { ticker: rawTicker, nextEarningsDate: null, isEarningsDateEstimate: null };
  }

  const cached = earningsCache.get(ticker);
  if (cached) return cached;

  // If a fresh full quote is already cached, reuse the values without an extra API call.
  const cachedQuote = quoteCache.get(ticker);
  if (cachedQuote) {
    const info: EarningsInfo = {
      ticker,
      nextEarningsDate: cachedQuote.nextEarningsDate,
      isEarningsDateEstimate: cachedQuote.isEarningsDateEstimate,
    };
    earningsCache.set(ticker, info, EARNINGS_TTL_MS);
    return info;
  }

  type CalendarSummary = {
    calendarEvents?: {
      earnings?: {
        earningsDate?: (Date | string)[];
        isEarningsDateEstimate?: boolean;
      };
    };
  };

  let summary: CalendarSummary;
  try {
    summary = (await yahooFinance.quoteSummary(ticker, {
      modules: ["calendarEvents"],
    })) as CalendarSummary;
  } catch {
    const info: EarningsInfo = {
      ticker,
      nextEarningsDate: null,
      isEarningsDateEstimate: null,
    };
    earningsCache.set(ticker, info, EARNINGS_TTL_MS);
    return info;
  }

  const earningsDates = summary.calendarEvents?.earnings?.earningsDate ?? [];
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const cutoff = startOfToday.getTime();
  const upcoming = earningsDates
    .map((d) => (d instanceof Date ? d : new Date(d as unknown as string)))
    .filter((d) => !Number.isNaN(d.getTime()) && d.getTime() >= cutoff)
    .sort((a, b) => a.getTime() - b.getTime());

  const nextEarningsDate = upcoming[0] ?? null;
  const isEarningsDateEstimate =
    nextEarningsDate !== null
      ? (summary.calendarEvents?.earnings?.isEarningsDateEstimate ?? null)
      : null;

  const info: EarningsInfo = {
    ticker,
    nextEarningsDate,
    isEarningsDateEstimate,
  };
  earningsCache.set(ticker, info, EARNINGS_TTL_MS);
  return info;
}
