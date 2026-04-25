/**
 * Unit tests for `fetchQuote` covering the "Yahoo data is missing" cases.
 *
 * The stocks page renders several optional sections (analyst targets,
 * recommendation trend, next earnings date, sector medians). Yahoo Finance
 * regularly returns responses where one or more of those modules are missing,
 * empty, or only partially populated — especially for less-covered tickers.
 * These tests pin down the contract that `fetchQuote` must not throw in any
 * of those cases and must instead surface `null` for the missing fields so
 * the UI can hide the corresponding cards gracefully.
 *
 * Yahoo is mocked at the prototype level: the production code does
 * `import YahooFinance from "yahoo-finance2"` and `new YahooFinance(...)`
 * once at module load, and `quoteSummary` lives on the class prototype
 * (see `node_modules/.../createYahooFinance.js`), so monkey-patching the
 * prototype intercepts calls from the singleton instance.
 *
 * Each test uses a unique synthetic ticker so the in-module LRU cache in
 * `fetchQuote` doesn't return a value seeded by an earlier test.
 */
import { describe, it, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import YahooFinance from "yahoo-finance2";
import { fetchQuote } from "../lib/stocks";

type QuoteSummaryResponse = Record<string, unknown>;

let nextTickerSuffix = 0;
function uniqueTicker(prefix: string): string {
  nextTickerSuffix += 1;
  // Synthetic tickers stay inside validateTicker's [A-Z][A-Z0-9.\-]{0,11}
  // pattern (max 12 chars) and are vanishingly unlikely to clash with a real
  // Yahoo symbol, so the LRU cache key is unique per test.
  const suffix = nextTickerSuffix.toString().padStart(3, "0");
  return `${prefix}${suffix}`.slice(0, 12).toUpperCase();
}

function mockQuoteSummary(response: QuoteSummaryResponse): void {
  mock.method(
    YahooFinance.prototype as unknown as {
      quoteSummary: (...args: unknown[]) => Promise<QuoteSummaryResponse>;
    },
    "quoteSummary",
    async () => response,
  );
}

describe("fetchQuote with missing Yahoo data", () => {
  beforeEach(() => {
    // Restore between tests so each one configures its own response.
    mock.restoreAll();
  });

  afterEach(() => {
    mock.restoreAll();
  });

  it("returns nulls for every analyst, earnings, and sector field when Yahoo only sends `price`", async () => {
    const ticker = uniqueTicker("ZQNULL");
    mockQuoteSummary({
      // Only the bare minimum — price block with the ticker name.
      price: {
        regularMarketPrice: 42.5,
        regularMarketPreviousClose: 41.0,
        currency: "USD",
        marketState: "REGULAR",
        longName: "Synthetic Test Co",
        exchangeName: "TEST",
      },
      // No summaryDetail, no defaultKeyStatistics, no financialData,
      // no summaryProfile, no calendarEvents, no recommendationTrend.
    });

    const quote = await fetchQuote(ticker);

    // Function must not throw, must return a fully-shaped object…
    assert.equal(quote.ticker, ticker);
    assert.equal(quote.price, 42.5);
    assert.equal(quote.previousClose, 41.0);

    // …with every optional analyst field nulled out.
    assert.equal(quote.targetMeanPrice, null);
    assert.equal(quote.targetLowPrice, null);
    assert.equal(quote.targetHighPrice, null);
    assert.equal(quote.targetMedianPrice, null);
    assert.equal(quote.recommendationKey, null);
    assert.equal(quote.recommendationMean, null);
    assert.equal(quote.numberOfAnalystOpinions, null);
    assert.equal(quote.recommendationStrongBuy, null);
    assert.equal(quote.recommendationBuy, null);
    assert.equal(quote.recommendationHold, null);
    assert.equal(quote.recommendationSell, null);
    assert.equal(quote.recommendationStrongSell, null);
    assert.deepEqual(quote.recommendationTrend, []);

    // Earnings calendar absent → both nulls.
    assert.equal(quote.nextEarningsDate, null);
    assert.equal(quote.isEarningsDateEstimate, null);

    // Unknown sector → no medians.
    assert.equal(quote.sector, null);
    assert.equal(quote.industry, null);
    assert.equal(quote.sectorMedianPE, null);
    assert.equal(quote.sectorMedianRevenueGrowth, null);
  });

  it("returns null target prices when financialData omits the analyst block", async () => {
    const ticker = uniqueTicker("ZQTGT");
    mockQuoteSummary({
      price: { regularMarketPrice: 100, regularMarketPreviousClose: 99 },
      // financialData present but with NO target* fields and NO recommendationKey.
      financialData: {
        currentPrice: 100,
        revenueGrowth: 0.05,
      },
    });

    const quote = await fetchQuote(ticker);

    assert.equal(quote.targetMeanPrice, null);
    assert.equal(quote.targetLowPrice, null);
    assert.equal(quote.targetHighPrice, null);
    assert.equal(quote.targetMedianPrice, null);
    assert.equal(quote.recommendationKey, null);
    assert.equal(quote.recommendationMean, null);
    assert.equal(quote.numberOfAnalystOpinions, null);
    // revenueGrowth IS present so it should be surfaced (as a percent).
    assert.equal(quote.revenueGrowth, 5);
  });

  it("normalizes a 'none' recommendationKey to null so the UI doesn't show a stale label", async () => {
    const ticker = uniqueTicker("ZQNONE");
    mockQuoteSummary({
      price: { regularMarketPrice: 10, regularMarketPreviousClose: 10 },
      financialData: {
        // Yahoo returns the literal string "none" when no analysts cover the name.
        recommendationKey: "none",
      },
    });

    const quote = await fetchQuote(ticker);
    assert.equal(quote.recommendationKey, null);
  });

  it("returns an empty recommendationTrend array when Yahoo omits recommendationTrend.trend", async () => {
    const ticker = uniqueTicker("ZQTRND");
    mockQuoteSummary({
      price: { regularMarketPrice: 5, regularMarketPreviousClose: 5 },
      // recommendationTrend present but with no `trend` key.
      recommendationTrend: {},
    });

    const quote = await fetchQuote(ticker);
    assert.deepEqual(quote.recommendationTrend, []);
    assert.equal(quote.recommendationStrongBuy, null);
    assert.equal(quote.recommendationBuy, null);
    assert.equal(quote.recommendationHold, null);
    assert.equal(quote.recommendationSell, null);
    assert.equal(quote.recommendationStrongSell, null);
  });

  it("returns null next-earnings date when calendarEvents.earnings is missing entirely", async () => {
    const ticker = uniqueTicker("ZQERN1");
    mockQuoteSummary({
      price: { regularMarketPrice: 1, regularMarketPreviousClose: 1 },
      // calendarEvents present but no `earnings`.
      calendarEvents: {},
    });

    const quote = await fetchQuote(ticker);
    assert.equal(quote.nextEarningsDate, null);
    assert.equal(quote.isEarningsDateEstimate, null);
  });

  it("returns null next-earnings date when earningsDate is an empty array", async () => {
    const ticker = uniqueTicker("ZQERN2");
    mockQuoteSummary({
      price: { regularMarketPrice: 1, regularMarketPreviousClose: 1 },
      calendarEvents: { earnings: { earningsDate: [], isEarningsDateEstimate: true } },
    });

    const quote = await fetchQuote(ticker);
    assert.equal(quote.nextEarningsDate, null);
    // No upcoming date → estimate flag is also nulled, regardless of what
    // Yahoo sent, so the UI doesn't render "Estimated" with no date.
    assert.equal(quote.isEarningsDateEstimate, null);
  });

  it("ignores past earnings dates and returns null when only stale dates are present", async () => {
    const ticker = uniqueTicker("ZQERN3");
    const lastQuarter = new Date();
    lastQuarter.setMonth(lastQuarter.getMonth() - 3);
    mockQuoteSummary({
      price: { regularMarketPrice: 1, regularMarketPreviousClose: 1 },
      calendarEvents: {
        earnings: {
          earningsDate: [lastQuarter],
          isEarningsDateEstimate: false,
        },
      },
    });

    const quote = await fetchQuote(ticker);
    assert.equal(quote.nextEarningsDate, null);
    assert.equal(quote.isEarningsDateEstimate, null);
  });

  it("returns null sector medians when summaryProfile / assetProfile are absent", async () => {
    const ticker = uniqueTicker("ZQSEC");
    mockQuoteSummary({
      price: { regularMarketPrice: 1, regularMarketPreviousClose: 1 },
      // No summaryProfile, no assetProfile → sectorName resolves to null.
    });

    const quote = await fetchQuote(ticker);
    assert.equal(quote.sector, null);
    assert.equal(quote.industry, null);
    assert.equal(quote.sectorMedianPE, null);
    assert.equal(quote.sectorMedianRevenueGrowth, null);
  });

  it("returns null sector medians when sector name is unknown to the basket map", async () => {
    const ticker = uniqueTicker("ZQSECX");
    mockQuoteSummary({
      price: { regularMarketPrice: 1, regularMarketPreviousClose: 1 },
      summaryProfile: { sector: "Made Up Sector", industry: "Imaginary Widgets" },
    });

    const quote = await fetchQuote(ticker);
    assert.equal(quote.sector, "Made Up Sector");
    assert.equal(quote.industry, "Imaginary Widgets");
    // Unknown sector name → no live data, no static default.
    assert.equal(quote.sectorMedianPE, null);
    assert.equal(quote.sectorMedianRevenueGrowth, null);
  });

  it("does not throw when every optional Yahoo module is absent or empty", async () => {
    const ticker = uniqueTicker("ZQEMPTY");
    // Truly minimal — even price has no fields. fetchQuote should still
    // return a quote object (with mostly nulls) rather than throw.
    mockQuoteSummary({});

    const quote = await fetchQuote(ticker);

    assert.equal(quote.ticker, ticker);
    // Without a price we can't compute a change, but the call must succeed.
    assert.equal(quote.price, null);
    assert.equal(quote.previousClose, null);
    assert.equal(quote.change, null);
    assert.equal(quote.changePercent, null);
    assert.equal(quote.marketCap, null);
    assert.equal(quote.targetMeanPrice, null);
    assert.equal(quote.recommendationKey, null);
    assert.deepEqual(quote.recommendationTrend, []);
    assert.equal(quote.nextEarningsDate, null);
    assert.equal(quote.sector, null);
  });

  it("still parses partial recommendationTrend rows when only one period is returned", async () => {
    // Less-covered names sometimes return a single trend row. Make sure the
    // current-period totals still flow through and the UI gets a one-row trend.
    const ticker = uniqueTicker("ZQTRND2");
    mockQuoteSummary({
      price: { regularMarketPrice: 12, regularMarketPreviousClose: 12 },
      recommendationTrend: {
        trend: [
          {
            period: "0m",
            strongBuy: 1,
            buy: 2,
            hold: 3,
            sell: 0,
            strongSell: 0,
          },
        ],
      },
    });

    const quote = await fetchQuote(ticker);
    assert.equal(quote.recommendationStrongBuy, 1);
    assert.equal(quote.recommendationBuy, 2);
    assert.equal(quote.recommendationHold, 3);
    assert.equal(quote.recommendationSell, 0);
    assert.equal(quote.recommendationStrongSell, 0);
    assert.equal(quote.recommendationTrend.length, 1);
    assert.equal(quote.recommendationTrend[0]?.period, "0m");
  });
});
