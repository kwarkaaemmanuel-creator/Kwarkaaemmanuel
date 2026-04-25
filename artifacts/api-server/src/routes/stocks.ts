import { Router, type IRouter } from "express";
import { z } from "zod";
import { aiRateLimit } from "../middlewares/rate-limit";
import { generateText } from "../lib/anthropic";
import {
  fetchHistory,
  fetchQuote,
  STOCK_DISCLAIMER,
  TickerNotFoundError,
  validateTicker,
} from "../lib/stocks";

const router: IRouter = Router();

const FORBIDDEN_PHRASES = [
  /\byou\s+should\s+(buy|sell|hold|invest|short|long)\b/i,
  /\bwe\s+(recommend|advise|suggest)\s+(buy|sell|hold|invest|short)/i,
  /\b(strong\s+)?(buy|sell|hold)\s+(rating|recommendation|signal)\b/i,
  /\b(buy|sell)\s+this\s+(stock|ticker|company|share)/i,
  /\bhold\s+this\s+(stock|ticker|share)/i,
  /\b(must|should|need\s+to)\s+(buy|sell|own)\b/i,
  /\bgo\s+(long|short)\s+on\b/i,
  /\badd\s+(this\s+)?to\s+your\s+portfolio\b/i,
  /\bdump\s+this\b/i,
];

function violatesAdvicePolicy(text: string): boolean {
  return FORBIDDEN_PHRASES.some((re) => re.test(text));
}

const AnalysisSchema = z.object({
  headline: z.string().min(1).max(500),
  bullCase: z.string().min(20).max(2000),
  bearCase: z.string().min(20).max(2000),
  risks: z.string().min(20).max(2000),
});

const FALLBACK_ANALYSIS = {
  headline: null as string | null,
  bullCase:
    "An informational summary could not be generated right now. Please review the metrics above and consult a licensed financial advisor for personalized guidance.",
  bearCase:
    "An informational summary could not be generated right now. Please review the metrics above and consult a licensed financial advisor for personalized guidance.",
  risks:
    "All equities carry risk including loss of principal. Sector, execution, regulatory, and macroeconomic factors can all impact returns.",
};

const ANALYSIS_SYSTEM = `You are an equity research analyst writing an INFORMATIONAL summary for a retail user. You ONLY use the financial data provided in the user message — never invent numbers, dates, prices, or events that are not in the data.

OUTPUT FORMAT — return strict JSON with these keys ONLY:
{
  "headline": "<one short sentence framing the company today>",
  "bullCase": "<3-5 plain-English sentences. What could go right? Reference specific metrics from the data.>",
  "bearCase": "<3-5 plain-English sentences. What could go wrong? Reference specific metrics from the data.>",
  "risks": "<3-5 plain-English sentences listing the top concrete risks for this company.>"
}

LANGUAGE RULES — these are non-negotiable:
- This is informational, NOT investment advice.
- NEVER use directive language: do NOT write "buy", "sell", "hold", "you should", "add this to your portfolio", "recommend".
- USE measured language: "may", "could", "appears to", "is positioned to", "warrants attention", "raises concern", "could be worth watching".
- Reference real metrics ("trades at a P/E of X") rather than vague claims.
- Keep each section grounded in the supplied data. If a metric is missing, do not invent one.
- No emojis. No markdown. No headers. No bullet points. Just the four JSON string fields.`;

const fmtMoney = (n: number | null): string => {
  if (n === null) return "N/A";
  if (Math.abs(n) >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (Math.abs(n) >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (Math.abs(n) >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  return `$${n.toFixed(2)}`;
};
const fmtPct = (n: number | null): string =>
  n === null ? "N/A" : `${n.toFixed(2)}%`;
const fmtRatio = (n: number | null): string =>
  n === null ? "N/A" : n.toFixed(2);

router.get("/stocks/:ticker/quote", async (req, res): Promise<void> => {
  if (!validateTicker(req.params.ticker)) {
    res.status(400).json({ error: "Invalid ticker format." });
    return;
  }
  try {
    const data = await fetchQuote(req.params.ticker);
    res.json({
      ...data,
      asOf: data.asOf.toISOString(),
      nextEarningsDate: data.nextEarningsDate
        ? data.nextEarningsDate.toISOString()
        : null,
      sectorMediansAsOf: data.sectorMediansAsOf
        ? data.sectorMediansAsOf.toISOString()
        : null,
    });
  } catch (err) {
    if (err instanceof TickerNotFoundError) {
      res.status(404).json({ error: err.message });
      return;
    }
    req.log.error({ err }, "Stock quote error");
    res.status(502).json({ error: "Could not fetch quote data right now." });
  }
});

router.get("/stocks/:ticker/history", async (req, res): Promise<void> => {
  if (!validateTicker(req.params.ticker)) {
    res.status(400).json({ error: "Invalid ticker format." });
    return;
  }
  try {
    const data = await fetchHistory(req.params.ticker);
    res.json({
      ticker: data.ticker,
      asOf: data.asOf.toISOString(),
      points: data.points.map((p) => ({
        date: p.date.toISOString(),
        close: p.close,
        sma50: p.sma50,
        sma200: p.sma200,
      })),
      analystEvents: data.analystEvents.map((e) => ({
        date: e.date.toISOString(),
        firm: e.firm,
        action: e.action,
        fromGrade: e.fromGrade,
        toGrade: e.toGrade,
      })),
    });
  } catch (err) {
    if (err instanceof TickerNotFoundError) {
      res.status(404).json({ error: err.message });
      return;
    }
    req.log.error({ err }, "Stock history error");
    res.status(502).json({ error: "Could not fetch price history right now." });
  }
});

router.get(
  "/stocks/:ticker/analysis",
  aiRateLimit,
  async (req, res): Promise<void> => {
    const tickerParam = String(req.params.ticker ?? "");
    if (!validateTicker(tickerParam)) {
      res.status(400).json({ error: "Invalid ticker format." });
      return;
    }
    let quote;
    try {
      quote = await fetchQuote(tickerParam);
    } catch (err) {
      if (err instanceof TickerNotFoundError) {
        res.status(404).json({ error: err.message });
        return;
      }
      req.log.error({ err }, "Stock analysis pre-fetch error");
      res
        .status(502)
        .json({ error: "Could not fetch underlying data for analysis." });
      return;
    }

    const dataLines = [
      `Ticker: ${quote.ticker}`,
      `Company: ${quote.name ?? quote.ticker}`,
      `Exchange: ${quote.exchange ?? "N/A"}`,
      `Sector: ${quote.sector ?? "N/A"}`,
      `Industry: ${quote.industry ?? "N/A"}`,
      `Currency: ${quote.currency ?? "N/A"}`,
      `Current price: ${fmtMoney(quote.price)}`,
      `Previous close: ${fmtMoney(quote.previousClose)}`,
      `Day change: ${fmtPct(quote.changePercent)}`,
      `Market cap: ${fmtMoney(quote.marketCap)}`,
      `52-week high / low: ${fmtMoney(quote.fiftyTwoWeekHigh)} / ${fmtMoney(quote.fiftyTwoWeekLow)}`,
      `Trailing P/E: ${fmtRatio(quote.trailingPE)}`,
      `Forward P/E: ${fmtRatio(quote.forwardPE)}`,
      `PEG ratio: ${fmtRatio(quote.pegRatio)}`,
      `Price/Sales: ${fmtRatio(quote.priceToSales)}`,
      `Price/Book: ${fmtRatio(quote.priceToBook)}`,
      `EV/EBITDA: ${fmtRatio(quote.enterpriseToEbitda)}`,
      `Dividend yield: ${fmtPct(quote.dividendYield)}`,
      `Beta: ${fmtRatio(quote.beta)}`,
      `Revenue growth (YoY): ${fmtPct(quote.revenueGrowth)}`,
      `Earnings growth (YoY): ${fmtPct(quote.earningsGrowth)}`,
      `Gross margin: ${fmtPct(quote.grossMargin)}`,
      `Operating margin: ${fmtPct(quote.operatingMargin)}`,
      `Profit margin: ${fmtPct(quote.profitMargin)}`,
      `Return on equity: ${fmtPct(quote.returnOnEquity)}`,
      `Debt / equity: ${fmtRatio(quote.debtToEquity)}`,
      `Free cash flow: ${fmtMoney(quote.freeCashflow)}`,
      `FCF yield: ${fmtPct(quote.fcfYield)}`,
      quote.summary
        ? `Business summary: ${quote.summary.slice(0, 1200)}`
        : "Business summary: N/A",
    ];

    let analysis: {
      headline: string | null;
      bullCase: string;
      bearCase: string;
      risks: string;
    } = { ...FALLBACK_ANALYSIS };

    try {
      const raw = await generateText({
        system: ANALYSIS_SYSTEM,
        messages: [
          {
            role: "user",
            content: `Write the four JSON fields for this company using only this data:\n\n${dataLines.join("\n")}`,
          },
        ],
        maxTokens: 900,
      });
      const start = raw.indexOf("{");
      const end = raw.lastIndexOf("}");
      if (start >= 0 && end > start) {
        const parsedJson = JSON.parse(raw.slice(start, end + 1));
        const result = AnalysisSchema.safeParse(parsedJson);
        if (result.success) {
          const combined = `${result.data.headline}\n${result.data.bullCase}\n${result.data.bearCase}\n${result.data.risks}`;
          if (violatesAdvicePolicy(combined)) {
            req.log.warn(
              { ticker: quote.ticker },
              "Stock analysis violated advice policy; using fallback",
            );
          } else {
            analysis = result.data;
          }
        } else {
          req.log.warn(
            { ticker: quote.ticker, err: result.error.message },
            "Stock analysis schema validation failed; using fallback",
          );
        }
      }
    } catch (err) {
      req.log.error({ err }, "Stock analysis AI error");
    }

    res.json({
      ticker: quote.ticker,
      headline: analysis.headline,
      bullCase: analysis.bullCase,
      bearCase: analysis.bearCase,
      risks: analysis.risks,
      disclaimer: STOCK_DISCLAIMER,
      asOf: new Date().toISOString(),
    });
  },
);

export default router;
