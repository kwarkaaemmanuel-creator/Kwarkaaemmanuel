/**
 * Render-time regression tests for the stocks page when Yahoo Finance returns
 * a quote with no analyst data and no upcoming earnings date.
 *
 * The page renders several optional sections (analyst targets, recommendation
 * trend, earnings badge). Each is null-safe individually, but together they
 * make the layout fragile: a future tweak could easily call `.toFixed()` on
 * an undefined target price or try to read `.length` on a missing trend
 * array. We exercise the most exposed component, `AnalystView`, with the
 * same all-null shape `fetchQuote` returns when Yahoo's modules are missing
 * (covered in artifacts/api-server/src/test/stocks-fetch-quote.test.ts) and
 * confirm:
 *   1. AnalystView renders nothing — the analyst card hides gracefully.
 *   2. Renders never throw, even when every optional field is null.
 *
 * We use `react-dom/server`'s `renderToString` so we don't need a DOM
 * environment; the component is pure and produces deterministic HTML.
 */
import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { AnalystView, HeaderBadges, SectorComparison } from "./stocks";

const allNullProps = {
  currentPrice: null,
  currency: null,
  targetMeanPrice: null,
  targetLowPrice: null,
  targetHighPrice: null,
  targetMedianPrice: null,
  recommendationKey: null,
  numberOfAnalystOpinions: null,
  strongBuy: null,
  buy: null,
  hold: null,
  sell: null,
  strongSell: null,
  trend: null,
};

describe("Stocks page — missing Yahoo data", () => {
  it("hides the AnalystView card entirely when no analyst data is available", () => {
    // Mirrors what fetchQuote returns for a less-covered ticker: every
    // analyst-related field is null. AnalystView's `if (!hasTargets &&
    // !hasDistribution && !recLabel) return null` short-circuit must trigger,
    // producing no DOM at all (no card, no header, no "N/A" placeholders).
    const html = renderToString(<AnalystView {...allNullProps} />);
    expect(html).toBe("");
  });

  it("hides the AnalystView card when recommendationKey is empty / unset", () => {
    // The "no analyst coverage" contract is enforced at the API layer:
    // fetchQuote normalizes Yahoo's literal "none" string to null
    // (verified in artifacts/api-server/src/test/stocks-fetch-quote.test.ts).
    // Once null reaches the component, the card must hide — which is the
    // shape we exercise here for the empty-string case.
    const html = renderToString(
      <AnalystView {...allNullProps} recommendationKey="" />,
    );
    expect(html).toBe("");
  });

  it("hides the AnalystView card when recommendationTrend is an empty array", () => {
    // fetchQuote returns `[]` (not null) when Yahoo omits the trend rows.
    // The component should still hide the whole card if there are no targets
    // and no rating distribution to show.
    const html = renderToString(
      <AnalystView {...allNullProps} trend={[]} />,
    );
    expect(html).toBe("");
  });

  it("renders without crashing when only a sparse rating distribution is present", () => {
    // Stress-test the "happy enough" path: just one analyst rating, no
    // targets, no recommendation key, no trend. The component should render
    // SOMETHING (a small ratings card) and not throw on the missing fields.
    const html = renderToString(
      <AnalystView
        {...allNullProps}
        strongBuy={1}
        buy={0}
        hold={0}
        sell={0}
        strongSell={0}
      />,
    );
    expect(html).not.toBe("");
    // Sanity: the testid we use to anchor downstream changes is present.
    expect(html).toContain('data-testid="analyst-view"');
    expect(html).toContain('data-testid="analyst-ratings"');
    // No targets => the targets sub-card should be omitted.
    expect(html).not.toContain('data-testid="analyst-targets"');
  });

  it("renders without crashing when only a recommendationKey is present (no targets, no ratings)", () => {
    // Some tickers come back with just a consensus key and nothing else.
    // The card should still render the "Consensus · ..." badge and the
    // "No rating breakdown available" copy without throwing.
    const html = renderToString(
      <AnalystView {...allNullProps} recommendationKey="buy" />,
    );
    expect(html).toContain('data-testid="analyst-view"');
    expect(html).toContain("Consensus");
    expect(html).toContain("No rating breakdown available");
    expect(html).not.toContain('data-testid="analyst-targets"');
  });

  it("renders the page-level data cards safely for a ticker with no Yahoo coverage", () => {
    // Page-level integration check: render the three optional data cards
    // (HeaderBadges, SectorComparison, AnalystView) together with a quote
    // payload shaped exactly like fetchQuote returns for a less-covered
    // ticker — no analyst targets, no recommendation trend, no next-earnings
    // date, no sector medians. The page must not throw, the analyst card
    // must hide, the sector panel must hide, and the earnings badge must
    // not render.
    const quoteWithNoCoverage = {
      ticker: "ZQNOCOV",
      marketState: null,
      nextEarningsDate: null,
      isEarningsDateEstimate: null,
      sector: null,
      trailingPE: null,
      revenueGrowth: null,
      sectorMedianPE: null,
      sectorMedianRevenueGrowth: null,
      sectorMediansAsOf: null,
      ...allNullProps,
    };

    const html = renderToString(
      <div data-testid="stocks-page-fixture">
        <HeaderBadges
          marketState={quoteWithNoCoverage.marketState}
          nextEarningsDate={quoteWithNoCoverage.nextEarningsDate}
          isEarningsDateEstimate={quoteWithNoCoverage.isEarningsDateEstimate}
        />
        <SectorComparison
          sector={quoteWithNoCoverage.sector}
          trailingPE={quoteWithNoCoverage.trailingPE}
          revenueGrowth={quoteWithNoCoverage.revenueGrowth}
          sectorMedianPE={quoteWithNoCoverage.sectorMedianPE}
          sectorMedianRevenueGrowth={quoteWithNoCoverage.sectorMedianRevenueGrowth}
          sectorMediansAsOf={quoteWithNoCoverage.sectorMediansAsOf}
        />
        <AnalystView {...quoteWithNoCoverage} />
      </div>,
    );

    // Wrapper renders, so we know nothing threw mid-tree.
    expect(html).toContain('data-testid="stocks-page-fixture"');
    // Each optional card hides — no analyst, no sector, no earnings badge.
    expect(html).not.toContain('data-testid="analyst-view"');
    expect(html).not.toContain('data-testid="sector-comparison"');
    expect(html).not.toContain('data-testid="header-badges"');
    expect(html).not.toContain('data-testid="next-earnings"');
    expect(html).not.toContain('data-testid="market-status"');
    // No partial / placeholder leftovers from any of the three cards.
    expect(html).not.toContain("Analyst view");
    expect(html).not.toContain("vs sector");
    expect(html).not.toContain("Next earnings");
  });

  describe("SectorComparison — refresh timestamp", () => {
    // The "vs sector" panel surfaces when the sector medians basket was last
    // refreshed so users can trust the comparison and notice when Yahoo has
    // been unreachable for a while.
    const baseProps = {
      sector: "Technology",
      trailingPE: 30,
      revenueGrowth: 10,
      sectorMedianPE: 25,
      sectorMedianRevenueGrowth: 8,
    };

    it("renders a 'Refreshed ... ago' pill (and no stale hint) for fresh data", () => {
      // 2 hours old — well under the 48h stale threshold.
      const fresh = new Date(Date.now() - 2 * 60 * 60 * 1000);
      const html = renderToString(
        <SectorComparison {...baseProps} sectorMediansAsOf={fresh} />,
      );
      expect(html).toContain('data-testid="sector-comparison"');
      expect(html).toContain('data-testid="sector-refreshed-at"');
      // Relative phrasing from date-fns; we don't pin the exact wording, just
      // that it's surfaced and labeled as a refresh.
      expect(html).toContain("Refreshed");
      expect(html).toContain("ago");
      // Fresh data should not show a stale prefix or hint.
      expect(html).not.toContain("Stale");
      expect(html).not.toContain('data-testid="sector-stale-hint"');
    });

    it("flags data older than 48 hours as stale with a subtle hint", () => {
      // 3 days old — comfortably past the 48h cutoff.
      const stale = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
      const html = renderToString(
        <SectorComparison {...baseProps} sectorMediansAsOf={stale} />,
      );
      expect(html).toContain('data-testid="sector-comparison"');
      expect(html).toContain('data-testid="sector-refreshed-at"');
      expect(html).toContain("Stale");
      expect(html).toContain('data-testid="sector-stale-hint"');
      // The stale copy explains *why* it might be stale so users have context.
      expect(html).toContain("Yahoo Finance");
    });

    it("hides the refresh pill entirely when no timestamp is available (static fallback)", () => {
      // When only the static fallback is in use, the timestamp is null and
      // the panel should still render the comparison without claiming a
      // bogus refresh time.
      const html = renderToString(
        <SectorComparison {...baseProps} sectorMediansAsOf={null} />,
      );
      expect(html).toContain('data-testid="sector-comparison"');
      expect(html).not.toContain('data-testid="sector-refreshed-at"');
      expect(html).not.toContain("Refreshed");
      expect(html).not.toContain('data-testid="sector-stale-hint"');
    });

    it("accepts an ISO 8601 string from the API (not just a Date object)", () => {
      // The serialized API response delivers the timestamp as an ISO string,
      // so the component must handle that shape too without crashing or
      // mis-parsing.
      const fresh = new Date(Date.now() - 30 * 60 * 1000).toISOString();
      const html = renderToString(
        <SectorComparison {...baseProps} sectorMediansAsOf={fresh} />,
      );
      expect(html).toContain('data-testid="sector-refreshed-at"');
      expect(html).toContain("Refreshed");
    });
  });

  it("still hides the earnings badge when only the market state is missing", () => {
    // Cross-check: even with a known market state, a missing nextEarningsDate
    // (the Yahoo `calendarEvents.earnings` gap covered by the API tests) must
    // not render the earnings pill.
    const html = renderToString(
      <HeaderBadges
        marketState="REGULAR"
        nextEarningsDate={null}
        isEarningsDateEstimate={null}
      />,
    );
    expect(html).toContain('data-testid="market-status"');
    expect(html).not.toContain('data-testid="next-earnings"');
    expect(html).not.toContain("Next earnings");
  });
});
