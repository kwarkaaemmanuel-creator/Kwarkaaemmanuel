import { useState, useMemo, useEffect, type ReactElement } from "react";
import {
  useGetStockQuote,
  useGetStockHistory,
  useGetStockAnalysis,
  useListWatchlist,
  useAddWatchlistItem,
  useDeleteWatchlistItem,
  useUpdateWatchlistItem,
  getListWatchlistQueryKey,
  getGetStockAnalysisQueryKey,
  type WatchlistItem,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ErrorState } from "@/components/states";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
  ReferenceArea,
  ReferenceLine,
  ReferenceDot,
} from "recharts";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Circle,
  Loader2,
  Plus,
  RefreshCw,
  Scale,
  Search,
  Star,
  Tag as TagIcon,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";

const fmtMoney = (n: number | null | undefined): string => {
  if (n === null || n === undefined || !Number.isFinite(n)) return "N/A";
  if (Math.abs(n) >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (Math.abs(n) >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (Math.abs(n) >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  return `$${n.toFixed(2)}`;
};
const fmtPrice = (n: number | null | undefined): string => {
  if (n === null || n === undefined || !Number.isFinite(n)) return "N/A";
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
};
const fmtPct = (n: number | null | undefined): string => {
  if (n === null || n === undefined || !Number.isFinite(n)) return "N/A";
  return `${n.toFixed(2)}%`;
};
const fmtRatio = (n: number | null | undefined): string => {
  if (n === null || n === undefined || !Number.isFinite(n)) return "N/A";
  return n.toFixed(2);
};

const MARKET_STATE_LABELS: Record<string, { label: string; tone: string }> = {
  REGULAR: { label: "Market open", tone: "text-emerald-700 bg-emerald-50 border-emerald-200" },
  PRE: { label: "Pre-market", tone: "text-sky-700 bg-sky-50 border-sky-200" },
  PREPRE: { label: "Pre-market", tone: "text-sky-700 bg-sky-50 border-sky-200" },
  POST: { label: "After-hours", tone: "text-amber-800 bg-amber-50 border-amber-200" },
  POSTPOST: { label: "After-hours", tone: "text-amber-800 bg-amber-50 border-amber-200" },
  CLOSED: { label: "Market closed", tone: "text-muted-foreground bg-muted border-border" },
};

function formatMarketState(state: string | null | undefined): {
  label: string;
  tone: string;
} | null {
  if (!state) return null;
  return (
    MARKET_STATE_LABELS[state] ?? {
      label: state.charAt(0) + state.slice(1).toLowerCase(),
      tone: "text-muted-foreground bg-muted border-border",
    }
  );
}

function formatEarningsDate(
  raw: string | Date | null | undefined,
): string | null {
  if (!raw) return null;
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return format(d, "MMM d, yyyy");
}

function daysUntilEarnings(
  raw: string | Date | null | undefined,
): number | null {
  if (!raw) return null;
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffMs = startOfTarget.getTime() - startOfToday.getTime();
  const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays < 0 || diffDays > 7) return null;
  return diffDays;
}

function earningsBadgeLabel(days: number): string {
  if (days === 0) return "Earnings today";
  if (days === 1) return "Earnings tomorrow";
  return `Earnings in ${days}d`;
}

const SUGGESTIONS = ["AAPL", "MSFT", "NVDA", "GOOGL", "TSLA", "AMZN"];

type AnalystEventInput = {
  date: string | Date;
  firm: string;
  action: string;
  fromGrade?: string | null;
  toGrade?: string | null;
};

type AnalystMarker = {
  x: number;
  y: number;
  tone: "up" | "down";
  firm: string;
  action: string;
  fromGrade: string | null;
  toGrade: string | null;
};

function buildAnalystMarkers(
  events: AnalystEventInput[] | null | undefined,
  chartData: { date: number; close: number | null }[],
): AnalystMarker[] {
  if (!Array.isArray(events) || events.length === 0) return [];
  if (chartData.length === 0) return [];
  const markers: AnalystMarker[] = [];
  for (const e of events) {
    const action = (e.action ?? "").toLowerCase();
    let tone: "up" | "down";
    if (action === "up") tone = "up";
    else if (action === "down") tone = "down";
    else continue; // only show explicit upgrades / downgrades
    const d = e.date instanceof Date ? e.date : new Date(e.date);
    const ts = d.getTime();
    if (Number.isNaN(ts)) continue;
    // Find closest trading day's close so the marker sits on the price line.
    let nearest = chartData[0];
    let nearestDelta = Math.abs(nearest.date - ts);
    for (let i = 1; i < chartData.length; i++) {
      const delta = Math.abs(chartData[i].date - ts);
      if (delta < nearestDelta) {
        nearest = chartData[i];
        nearestDelta = delta;
      }
    }
    if (nearest.close === null || !Number.isFinite(nearest.close)) continue;
    markers.push({
      x: nearest.date,
      y: nearest.close,
      tone,
      firm: e.firm,
      action,
      fromGrade: e.fromGrade ?? null,
      toGrade: e.toGrade ?? null,
    });
  }
  return markers;
}

function renderAnalystMarker(
  props: { cx?: number; cy?: number },
  marker: AnalystMarker,
): ReactElement<SVGElement> {
  const cx = props.cx ?? 0;
  const cy = props.cy ?? 0;
  const size = 5;
  const tone = marker.tone;
  const fill = tone === "up" ? "#059669" : "#e11d48";
  const points =
    tone === "up"
      ? `${cx},${cy - size} ${cx - size},${cy + size} ${cx + size},${cy + size}`
      : `${cx},${cy + size} ${cx - size},${cy - size} ${cx + size},${cy - size}`;
  const dateLabel = format(new Date(marker.x), "MMM d, yyyy");
  const verb = tone === "up" ? "upgrade" : "downgrade";
  const grades =
    marker.fromGrade && marker.toGrade
      ? ` (${marker.fromGrade} → ${marker.toGrade})`
      : marker.toGrade
        ? ` (${marker.toGrade})`
        : "";
  const tooltip = `${dateLabel}: ${marker.firm} ${verb}${grades}`;
  return (
    <g>
      <polygon
        points={points}
        fill={fill}
        fillOpacity={0.85}
        stroke="white"
        strokeWidth={1.25}
      />
      <title>{tooltip}</title>
    </g>
  );
}

type WatchlistList = WatchlistItem[];

const UNTAGGED_KEY = "__untagged__";
const TAG_FILTER_STORAGE_KEY = "stocks.watchlist.tagFilter";
const COLLAPSED_GROUPS_STORAGE_KEY = "stocks.watchlist.collapsedGroups";

function useSessionState<T>(
  key: string,
  initial: T,
  parse: (raw: string) => T,
  serialize: (value: T) => string,
): [T, (value: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    if (typeof window === "undefined") return initial;
    try {
      const raw = window.sessionStorage.getItem(key);
      return raw === null ? initial : parse(raw);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(key, serialize(value));
    } catch {
      // ignore quota / privacy-mode errors
    }
  }, [key, value, serialize]);
  return [value, setValue];
}

const parseString = (raw: string) => raw;
const serializeString = (v: string) => v;
const parseStringArray = (raw: string): string[] => {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === "string") : [];
  } catch {
    return [];
  }
};
const serializeStringArray = (v: string[]) => JSON.stringify(v);

export default function Stocks() {
  const qc = useQueryClient();
  const [ticker, setTicker] = useState<string>("AAPL");
  const [searchInput, setSearchInput] = useState("");

  const watchlist = useListWatchlist();
  const watchlistKey = getListWatchlistQueryKey();
  const addWatch = useAddWatchlistItem({
    mutation: {
      onMutate: async (vars) => {
        await qc.cancelQueries({ queryKey: watchlistKey });
        const previous = qc.getQueryData<WatchlistList>(watchlistKey);
        const ticker = vars.data.ticker.trim().toUpperCase();
        if (previous && !previous.some((w) => w.ticker === ticker)) {
          const optimistic: WatchlistItem = {
            id: -Date.now(),
            ticker,
            notes: vars.data.notes ?? null,
            tag: vars.data.tag ?? null,
            addedAt: new Date().toISOString(),
          };
          qc.setQueryData<WatchlistList>(watchlistKey, [optimistic, ...previous]);
        }
        return { previous };
      },
      onError: (_err, _vars, ctx) => {
        if (ctx?.previous) qc.setQueryData(watchlistKey, ctx.previous);
      },
      onSettled: () => {
        qc.invalidateQueries({ queryKey: watchlistKey });
      },
    },
  });
  const updateWatch = useUpdateWatchlistItem({
    mutation: {
      onMutate: async (vars) => {
        await qc.cancelQueries({ queryKey: watchlistKey });
        const previous = qc.getQueryData<WatchlistList>(watchlistKey);
        if (previous) {
          qc.setQueryData<WatchlistList>(
            watchlistKey,
            previous.map((w) =>
              w.id === vars.id
                ? {
                    ...w,
                    ...(vars.data.notes !== undefined
                      ? { notes: vars.data.notes }
                      : {}),
                    ...(vars.data.tag !== undefined
                      ? { tag: vars.data.tag }
                      : {}),
                  }
                : w,
            ),
          );
        }
        return { previous };
      },
      onError: (_err, _vars, ctx) => {
        if (ctx?.previous) qc.setQueryData(watchlistKey, ctx.previous);
      },
      onSettled: () => {
        qc.invalidateQueries({ queryKey: watchlistKey });
      },
    },
  });
  const removeWatch = useDeleteWatchlistItem({
    mutation: {
      onMutate: async (vars) => {
        await qc.cancelQueries({ queryKey: watchlistKey });
        const previous = qc.getQueryData<WatchlistList>(watchlistKey);
        if (previous) {
          qc.setQueryData<WatchlistList>(
            watchlistKey,
            previous.filter((w) => w.id !== vars.id),
          );
        }
        return { previous };
      },
      onError: (_err, _vars, ctx) => {
        if (ctx?.previous) qc.setQueryData(watchlistKey, ctx.previous);
      },
      onSettled: () => {
        qc.invalidateQueries({ queryKey: watchlistKey });
      },
    },
  });

  const submitSearch = (raw: string) => {
    const t = raw.trim().toUpperCase();
    if (t) {
      setTicker(t);
      setSearchInput("");
    }
  };

  const watchedTickers = useMemo(
    () => new Set((watchlist.data ?? []).map((w) => w.ticker)),
    [watchlist.data],
  );

  const [tagFilter, setTagFilter] = useSessionState<string>(
    TAG_FILTER_STORAGE_KEY,
    "",
    parseString,
    serializeString,
  );
  const [collapsedGroups, setCollapsedGroups] = useSessionState<string[]>(
    COLLAPSED_GROUPS_STORAGE_KEY,
    [],
    parseStringArray,
    serializeStringArray,
  );

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    for (const w of watchlist.data ?? []) {
      const t = (w.tag ?? "").trim();
      if (t) set.add(t);
    }
    return Array.from(set).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: "base" }),
    );
  }, [watchlist.data]);

  // Reset filter if the user-selected tag no longer exists on any item.
  useEffect(() => {
    if (tagFilter && !availableTags.includes(tagFilter)) {
      setTagFilter("");
    }
  }, [tagFilter, availableTags, setTagFilter]);

  const filteredWatchlist = useMemo(() => {
    const all = watchlist.data ?? [];
    if (!tagFilter) return all;
    return all.filter((w) => (w.tag ?? "").trim() === tagFilter);
  }, [watchlist.data, tagFilter]);

  const groupedWatchlist = useMemo(() => {
    const all = watchlist.data ?? [];
    const buckets = new Map<string, WatchlistItem[]>();
    for (const item of all) {
      const t = (item.tag ?? "").trim();
      const key = t || UNTAGGED_KEY;
      const arr = buckets.get(key);
      if (arr) arr.push(item);
      else buckets.set(key, [item]);
    }
    const tagKeys = Array.from(buckets.keys())
      .filter((k) => k !== UNTAGGED_KEY)
      .sort((a, b) =>
        a.localeCompare(b, undefined, { sensitivity: "base" }),
      );
    const order = [...tagKeys];
    if (buckets.has(UNTAGGED_KEY)) order.push(UNTAGGED_KEY);
    return order.map((key) => ({ key, items: buckets.get(key) ?? [] }));
  }, [watchlist.data]);

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="p-6 md:p-8">
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center justify-between mb-2 flex-wrap gap-3">
            <div>
              <h1 className="font-serif text-3xl">Stocks</h1>
              <p className="text-sm text-muted-foreground mt-1">
                Look up any public ticker and see fundamentals, price history, and an informational summary.
              </p>
            </div>
          </div>

          <div className="flex gap-2 items-start text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-3 py-2 mt-4 mb-6 text-xs leading-relaxed">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              Informational only — this is not investment advice. Prices may be delayed by ~15 minutes.
              Consult a licensed financial advisor before making any investment decision.
            </div>
          </div>

          <div className="grid md:grid-cols-[260px_1fr] gap-6">
            <aside className="space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitSearch(searchInput);
                }}
                className="relative"
              >
                <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Search ticker (e.g. AAPL)"
                  className="pl-9"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  data-testid="ticker-search"
                />
              </form>

              <div>
                <div className="text-xs uppercase tracking-wider text-muted-foreground mb-2">
                  Suggestions
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      onClick={() => submitSearch(s)}
                      className={`px-2.5 py-1 text-xs rounded border transition-colors ${
                        ticker === s
                          ? "bg-primary text-primary-foreground border-primary"
                          : "border-border hover:border-primary/50"
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
                  <Star className="h-3 w-3" /> Watchlist
                </div>
                {watchlist.isLoading ? (
                  <div className="text-xs text-muted-foreground py-2">Loading…</div>
                ) : (watchlist.data ?? []).length === 0 ? (
                  <div className="text-xs text-muted-foreground py-2">
                    Star a ticker to add it here.
                  </div>
                ) : (
                  <>
                    {availableTags.length > 0 && (
                      <div
                        className="flex flex-wrap gap-1.5 mb-2"
                        role="group"
                        aria-label="Filter watchlist by tag"
                      >
                        <button
                          type="button"
                          onClick={() => setTagFilter("")}
                          className={`px-2 py-0.5 text-[11px] rounded-full border transition-colors ${
                            tagFilter === ""
                              ? "bg-primary text-primary-foreground border-primary"
                              : "border-border text-muted-foreground hover:border-primary/50"
                          }`}
                          aria-pressed={tagFilter === ""}
                          data-testid="watchlist-filter-all"
                        >
                          All
                        </button>
                        {availableTags.map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setTagFilter(t)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded-full border transition-colors max-w-[140px] ${
                              tagFilter === t
                                ? "bg-primary text-primary-foreground border-primary"
                                : "border-border text-muted-foreground hover:border-primary/50"
                            }`}
                            aria-pressed={tagFilter === t}
                            title={t}
                            data-testid={`watchlist-filter-tag-${t}`}
                          >
                            <TagIcon className="h-2.5 w-2.5 shrink-0" />
                            <span className="truncate">{t}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {tagFilter ? (
                      filteredWatchlist.length === 0 ? (
                        <div
                          className="text-xs text-muted-foreground py-2"
                          data-testid="watchlist-filtered-empty"
                        >
                          No tickers tagged "{tagFilter}".
                        </div>
                      ) : (
                        <ul className="space-y-1" data-testid="watchlist-filtered-list">
                          {filteredWatchlist.map((item) => (
                            <WatchlistEntry
                              key={item.id}
                              item={item}
                              active={ticker === item.ticker}
                              onSelect={() => setTicker(item.ticker)}
                              onRemove={() =>
                                removeWatch.mutate({ id: item.id })
                              }
                              onSave={(data) =>
                                updateWatch.mutate({ id: item.id, data })
                              }
                            />
                          ))}
                        </ul>
                      )
                    ) : groupedWatchlist.length <= 1 ? (
                      <ul className="space-y-1">
                        {(watchlist.data ?? []).map((item) => (
                          <WatchlistEntry
                            key={item.id}
                            item={item}
                            active={ticker === item.ticker}
                            onSelect={() => setTicker(item.ticker)}
                            onRemove={() => removeWatch.mutate({ id: item.id })}
                            onSave={(data) =>
                              updateWatch.mutate({ id: item.id, data })
                            }
                          />
                        ))}
                      </ul>
                    ) : (
                      <div className="space-y-3">
                        {groupedWatchlist.map(({ key, items }) => {
                          const isUntagged = key === UNTAGGED_KEY;
                          const collapsed = collapsedGroups.includes(key);
                          const label = isUntagged ? "Untagged" : key;
                          const testKey = isUntagged ? "untagged" : key;
                          return (
                            <div key={key} data-testid={`watchlist-group-${testKey}`}>
                              <button
                                type="button"
                                onClick={() => toggleGroup(key)}
                                className="w-full flex items-center gap-1 text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors mb-1.5"
                                aria-expanded={!collapsed}
                                data-testid={`watchlist-group-toggle-${testKey}`}
                              >
                                {collapsed ? (
                                  <ChevronRight className="h-3 w-3" />
                                ) : (
                                  <ChevronDown className="h-3 w-3" />
                                )}
                                {!isUntagged && (
                                  <TagIcon className="h-2.5 w-2.5" />
                                )}
                                <span className="truncate" title={label}>
                                  {label}
                                </span>
                                <span className="ml-1 normal-case tracking-normal text-muted-foreground/70">
                                  ({items.length})
                                </span>
                              </button>
                              {!collapsed && (
                                <ul className="space-y-1">
                                  {items.map((item) => (
                                    <WatchlistEntry
                                      key={item.id}
                                      item={item}
                                      active={ticker === item.ticker}
                                      onSelect={() => setTicker(item.ticker)}
                                      onRemove={() =>
                                        removeWatch.mutate({ id: item.id })
                                      }
                                      onSave={(data) =>
                                        updateWatch.mutate({
                                          id: item.id,
                                          data,
                                        })
                                      }
                                    />
                                  ))}
                                </ul>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            </aside>

            <div>
              <TickerView
                ticker={ticker}
                isWatched={watchedTickers.has(ticker)}
                onWatch={() =>
                  addWatch.mutate({ data: { ticker, notes: null } })
                }
              />
            </div>
          </div>

          <div className="max-w-6xl mx-auto mt-10 pt-6 border-t border-border text-[11px] leading-relaxed text-muted-foreground">
            <p className="font-medium mb-1 text-foreground/70">Important Disclaimer</p>
            <p>
              This page is produced for informational and educational purposes only. It does not
              constitute investment advice, a recommendation, or a solicitation to buy, sell, or hold
              any security or financial instrument. Information is sourced from publicly available
              data that may be incomplete, delayed, or inaccurate, and no representation or warranty
              is made as to its accuracy, completeness, or reliability. Any opinions or summaries
              expressed are produced by an automated system and do not reflect the views of any
              licensed financial institution or registered investment advisor. Past performance is
              not indicative of future results. All investments carry risk, including the potential
              loss of principal. Before making any investment decision, consult a qualified, licensed
              financial advisor who can assess your individual circumstances, risk tolerance, and
              financial goals.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function TickerView({
  ticker,
  isWatched,
  onWatch,
}: {
  ticker: string;
  isWatched: boolean;
  onWatch: () => void;
}) {
  const quote = useGetStockQuote(ticker);
  const history = useGetStockHistory(ticker);
  const analysis = useGetStockAnalysis(ticker, {
    query: {
      queryKey: getGetStockAnalysisQueryKey(ticker),
      staleTime: 5 * 60 * 1000,
    },
  });

  if (quote.isLoading) {
    return (
      <div className="bg-card border border-border rounded-lg p-12 flex flex-col items-center justify-center gap-2">
        <Loader2 className="h-6 w-6 animate-spin text-primary opacity-50" />
        <div className="text-sm text-muted-foreground">Loading {ticker}…</div>
      </div>
    );
  }
  if (quote.error) {
    const status = (quote.error as { status?: number })?.status;
    if (status === 404) {
      return (
        <div className="bg-card border border-border rounded-lg p-12 text-center">
          <div className="font-serif text-xl mb-2">Ticker not found</div>
          <p className="text-sm text-muted-foreground">
            Couldn't find <span className="font-medium">{ticker}</span> on Yahoo Finance. Double-check
            the symbol and try again.
          </p>
        </div>
      );
    }
    return <ErrorState error={quote.error as Error} />;
  }
  if (!quote.data) return null;

  const q = quote.data;
  const positive = (q.changePercent ?? 0) >= 0;

  const chartData = (history.data?.points ?? []).map((p) => ({
    date: new Date(p.date as unknown as string | number | Date).getTime(),
    close: p.close,
    sma50: p.sma50,
    sma200: p.sma200,
  }));

  const targetLow = Number.isFinite(q.targetLowPrice as number)
    ? (q.targetLowPrice as number)
    : null;
  const targetHigh = Number.isFinite(q.targetHighPrice as number)
    ? (q.targetHighPrice as number)
    : null;
  const targetMean = Number.isFinite(q.targetMeanPrice as number)
    ? (q.targetMeanPrice as number)
    : null;
  const hasTargetBand =
    targetLow !== null && targetHigh !== null && targetHigh > targetLow;
  const hasTargetMean = targetMean !== null;
  const hasAnyTargetOverlay = hasTargetBand || hasTargetMean;

  const analystMarkers = buildAnalystMarkers(
    history.data?.analystEvents,
    chartData,
  );
  const hasAnalystOverlay = hasAnyTargetOverlay || analystMarkers.length > 0;

  return (
    <div className="space-y-6">
      <div className="bg-card border border-border rounded-lg p-5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-serif text-2xl font-semibold">{q.ticker}</span>
              {q.exchange && (
                <span className="text-xs uppercase tracking-wider text-muted-foreground">
                  {q.exchange}
                </span>
              )}
            </div>
            <div className="text-base text-foreground mt-1">{q.name ?? q.ticker}</div>
            <div className="text-xs text-muted-foreground mt-0.5">
              {q.sector ?? "—"}
              {q.industry ? ` · ${q.industry}` : ""}
            </div>
          </div>
          <div className="text-right">
            <div className="font-serif text-3xl">{fmtPrice(q.price)}</div>
            <div
              className={`flex items-center justify-end gap-1 text-sm ${
                positive ? "text-emerald-600" : "text-rose-600"
              }`}
            >
              {positive ? (
                <ArrowUpRight className="h-4 w-4" />
              ) : (
                <ArrowDownRight className="h-4 w-4" />
              )}
              {q.change !== null && q.change !== undefined && Number.isFinite(q.change)
                ? `${q.change >= 0 ? "+" : ""}${q.change.toFixed(2)}`
                : "—"}{" "}
              ({fmtPct(q.changePercent)})
            </div>
            <div className="text-[11px] text-muted-foreground mt-1">
              as of {format(new Date(q.asOf), "MMM d, h:mm a")} · ~15-min delay
            </div>
          </div>
        </div>
        <HeaderBadges
          marketState={q.marketState}
          nextEarningsDate={q.nextEarningsDate}
          isEarningsDateEstimate={q.isEarningsDateEstimate}
        />
        <div className="mt-4 flex items-center gap-2 flex-wrap">
          <Button
            size="sm"
            variant={isWatched ? "secondary" : "default"}
            onClick={onWatch}
            disabled={isWatched}
          >
            {isWatched ? (
              <>
                <Star className="h-4 w-4 mr-2 fill-current" /> In watchlist
              </>
            ) : (
              <>
                <Plus className="h-4 w-4 mr-2" /> Add to watchlist
              </>
            )}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              quote.refetch();
              history.refetch();
              analysis.refetch();
            }}
          >
            <RefreshCw className="h-4 w-4 mr-2" /> Refresh
          </Button>
        </div>
      </div>

      <div className="bg-card border border-border rounded-lg p-5">
        <div className="flex items-center gap-2 mb-1">
          <TrendingUp className="h-4 w-4 text-muted-foreground" />
          <h2 className="font-serif text-lg">
            1-year price · 50/200-day moving averages
            {hasAnyTargetOverlay ? " · analyst targets" : ""}
          </h2>
        </div>
        {hasAnalystOverlay && (
          <p
            className="text-xs text-muted-foreground mb-3"
            data-testid="analyst-overlay-legend"
          >
            {hasAnyTargetOverlay && (
              <>
                Shaded band shows the current analyst{" "}
                {hasTargetBand ? "low-to-high" : "consensus"} price target
                {hasTargetMean ? "; the dotted line is the mean target" : ""}.{" "}
              </>
            )}
            {analystMarkers.length > 0 && (
              <>
                Triangles mark recent analyst upgrades (
                <span className="text-emerald-700">▲</span>) and downgrades (
                <span className="text-rose-700">▼</span>).
              </>
            )}
          </p>
        )}
        {history.isLoading ? (
          <div className="h-[280px] flex items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-primary opacity-50" />
          </div>
        ) : chartData.length === 0 ? (
          <div className="h-[280px] flex items-center justify-center text-sm text-muted-foreground">
            No price history available.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={chartData} margin={{ top: 5, right: 12, left: -8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
              <XAxis
                dataKey="date"
                type="number"
                domain={["dataMin", "dataMax"]}
                tickFormatter={(v) => format(new Date(v), "MMM yy")}
                fontSize={11}
                stroke="currentColor"
                opacity={0.5}
              />
              <YAxis
                fontSize={11}
                stroke="currentColor"
                opacity={0.5}
                domain={["auto", "auto"]}
                tickFormatter={(v) => `$${Number(v).toFixed(0)}`}
              />
              <Tooltip
                labelFormatter={(v) => format(new Date(v as number), "PP")}
                formatter={(value: number, name: string) => [
                  fmtPrice(value),
                  name === "close" ? "Close" : name === "sma50" ? "50-day SMA" : "200-day SMA",
                ]}
                contentStyle={{ fontSize: 12 }}
              />
              <Legend
                wrapperStyle={{ fontSize: 11 }}
                formatter={(v) =>
                  v === "close" ? "Close" : v === "sma50" ? "50-day SMA" : "200-day SMA"
                }
              />
              {hasTargetBand && (
                <ReferenceArea
                  y1={targetLow as number}
                  y2={targetHigh as number}
                  fill="hsl(var(--primary))"
                  fillOpacity={0.06}
                  stroke="hsl(var(--primary))"
                  strokeOpacity={0.25}
                  strokeDasharray="2 4"
                  ifOverflow="extendDomain"
                  label={{
                    value: "Analyst target range",
                    position: "insideTopRight",
                    fontSize: 10,
                    fill: "hsl(var(--muted-foreground))",
                  }}
                />
              )}
              {hasTargetMean && (
                <ReferenceLine
                  y={targetMean as number}
                  stroke="hsl(var(--primary))"
                  strokeDasharray="6 4"
                  strokeWidth={1.5}
                  ifOverflow="extendDomain"
                  label={{
                    value: `Mean target ${fmtPrice(targetMean)}`,
                    position: "insideBottomRight",
                    fontSize: 10,
                    fill: "hsl(var(--primary))",
                  }}
                />
              )}
              <Line
                type="monotone"
                dataKey="close"
                stroke="hsl(var(--primary))"
                dot={false}
                strokeWidth={2}
              />
              <Line
                type="monotone"
                dataKey="sma50"
                stroke="#e94560"
                strokeDasharray="4 4"
                dot={false}
                strokeWidth={1.5}
              />
              <Line
                type="monotone"
                dataKey="sma200"
                stroke="#0f3460"
                strokeDasharray="4 4"
                dot={false}
                strokeWidth={1.5}
              />
              {analystMarkers.map((m) => (
                <ReferenceDot
                  key={`${m.x}-${m.firm}-${m.action}`}
                  x={m.x}
                  y={m.y}
                  r={5}
                  ifOverflow="extendDomain"
                  shape={(props: { cx?: number; cy?: number }) =>
                    renderAnalystMarker(props, m)
                  }
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      <SectorComparison
        sector={q.sector}
        trailingPE={q.trailingPE}
        revenueGrowth={q.revenueGrowth}
        sectorMedianPE={q.sectorMedianPE}
        sectorMedianRevenueGrowth={q.sectorMedianRevenueGrowth}
        sectorMediansAsOf={q.sectorMediansAsOf}
      />

      <AnalystView
        currentPrice={q.price}
        currency={q.currency}
        targetMeanPrice={q.targetMeanPrice}
        targetLowPrice={q.targetLowPrice}
        targetHighPrice={q.targetHighPrice}
        targetMedianPrice={q.targetMedianPrice}
        recommendationKey={q.recommendationKey}
        numberOfAnalystOpinions={q.numberOfAnalystOpinions}
        strongBuy={q.recommendationStrongBuy}
        buy={q.recommendationBuy}
        hold={q.recommendationHold}
        sell={q.recommendationSell}
        strongSell={q.recommendationStrongSell}
        trend={q.recommendationTrend}
      />

      <div className="bg-card border border-border rounded-lg p-5">
        <h2 className="font-serif text-lg mb-3">Key metrics</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-3">
          <Metric label="Market cap" value={fmtMoney(q.marketCap)} />
          <Metric
            label="52-week range"
            value={`${fmtPrice(q.fiftyTwoWeekLow)} – ${fmtPrice(q.fiftyTwoWeekHigh)}`}
          />
          <Metric label="Trailing P/E" value={fmtRatio(q.trailingPE)} />
          <Metric label="Forward P/E" value={fmtRatio(q.forwardPE)} />
          <Metric label="PEG ratio" value={fmtRatio(q.pegRatio)} />
          <Metric label="Price / Sales" value={fmtRatio(q.priceToSales)} />
          <Metric label="EV / EBITDA" value={fmtRatio(q.enterpriseToEbitda)} />
          <Metric label="Price / Book" value={fmtRatio(q.priceToBook)} />
          <Metric label="Dividend yield" value={fmtPct(q.dividendYield)} />
          <Metric label="Beta" value={fmtRatio(q.beta)} />
          <Metric label="Revenue growth (YoY)" value={fmtPct(q.revenueGrowth)} />
          <Metric label="Earnings growth (YoY)" value={fmtPct(q.earningsGrowth)} />
          <Metric label="Gross margin" value={fmtPct(q.grossMargin)} />
          <Metric label="Operating margin" value={fmtPct(q.operatingMargin)} />
          <Metric label="Profit margin" value={fmtPct(q.profitMargin)} />
          <Metric label="Return on equity" value={fmtPct(q.returnOnEquity)} />
          <Metric label="Debt / EBITDA" value={fmtRatio(q.debtToEbitda)} />
          <Metric label="Debt / equity" value={fmtRatio(q.debtToEquity)} />
          <Metric label="Free cash flow" value={fmtMoney(q.freeCashflow)} />
          <Metric label="FCF yield" value={fmtPct(q.fcfYield)} />
        </div>
      </div>

      {q.summary && (
        <div className="bg-card border border-border rounded-lg p-5">
          <h2 className="font-serif text-lg mb-2">About</h2>
          <p className="text-sm text-foreground/80 leading-relaxed">{q.summary}</p>
          {q.website && (
            <a
              href={q.website}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-primary hover:underline mt-3 inline-block"
            >
              {q.website}
            </a>
          )}
        </div>
      )}

      <div className="bg-card border border-border rounded-lg p-5">
        <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
          <h2 className="font-serif text-lg">Informational summary</h2>
          <span className="text-[11px] text-muted-foreground italic">
            Generated by AI · not investment advice
          </span>
        </div>
        {analysis.isLoading ? (
          <div className="py-10 flex flex-col items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-primary opacity-50" />
            Reading the fundamentals…
          </div>
        ) : analysis.error ? (
          <div className="text-sm text-muted-foreground">
            Couldn't generate a summary right now. The metrics above are the most reliable source.
          </div>
        ) : analysis.data ? (
          <div className="space-y-4 text-sm">
            {analysis.data.headline && (
              <p className="font-serif text-base text-foreground/90 italic">
                {analysis.data.headline}
              </p>
            )}
            <Section
              label="Bull case"
              text={analysis.data.bullCase}
              accent="text-emerald-700"
              border="border-emerald-200"
              bg="bg-emerald-50/50"
            />
            <Section
              label="Bear case"
              text={analysis.data.bearCase}
              accent="text-rose-700"
              border="border-rose-200"
              bg="bg-rose-50/50"
            />
            <Section
              label="Key risks"
              text={analysis.data.risks}
              accent="text-amber-800"
              border="border-amber-200"
              bg="bg-amber-50/50"
            />
            <p className="text-[11px] text-muted-foreground italic pt-1">
              {analysis.data.disclaimer}
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

// Exported so stocks.test.tsx can verify the badges hide gracefully when no
// earnings / market data is available for a ticker.
export function HeaderBadges({
  marketState,
  nextEarningsDate,
  isEarningsDateEstimate,
}: {
  marketState: string | null | undefined;
  nextEarningsDate: string | null | undefined;
  isEarningsDateEstimate: boolean | null | undefined;
}) {
  const market = formatMarketState(marketState);
  const earnings = formatEarningsDate(nextEarningsDate);
  if (!market && !earnings) return null;

  return (
    <div className="mt-4 flex items-center gap-2 flex-wrap" data-testid="header-badges">
      {market && (
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-full border ${market.tone}`}
          data-testid="market-status"
        >
          <Circle
            className={`h-2 w-2 ${
              marketState === "REGULAR" ? "fill-emerald-500 text-emerald-500" : "fill-current"
            }`}
          />
          {market.label}
        </span>
      )}
      {earnings && (
        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-full border border-border bg-muted/50 text-foreground/80"
          data-testid="next-earnings"
        >
          <CalendarClock className="h-3 w-3" />
          Next earnings · {earnings}
          {isEarningsDateEstimate ? (
            <span className="text-muted-foreground italic">(est.)</span>
          ) : null}
        </span>
      )}
    </div>
  );
}

// Exported so stocks.test.tsx can verify the panel hides gracefully when no
// sector medians are available (unknown sector, missing summaryProfile, etc).
export function SectorComparison({
  sector,
  trailingPE,
  revenueGrowth,
  sectorMedianPE,
  sectorMedianRevenueGrowth,
  sectorMediansAsOf,
}: {
  sector: string | null | undefined;
  trailingPE: number | null | undefined;
  revenueGrowth: number | null | undefined;
  sectorMedianPE: number | null | undefined;
  sectorMedianRevenueGrowth: number | null | undefined;
  sectorMediansAsOf?: Date | string | null | undefined;
}) {
  const haveAny =
    (sectorMedianPE !== null && sectorMedianPE !== undefined) ||
    (sectorMedianRevenueGrowth !== null && sectorMedianRevenueGrowth !== undefined);
  if (!haveAny) return null;

  const refreshedAt =
    sectorMediansAsOf instanceof Date
      ? sectorMediansAsOf
      : typeof sectorMediansAsOf === "string" && sectorMediansAsOf.length > 0
        ? new Date(sectorMediansAsOf)
        : null;
  const refreshedAtValid =
    refreshedAt !== null && !Number.isNaN(refreshedAt.getTime())
      ? refreshedAt
      : null;
  const STALE_THRESHOLD_MS = 48 * 60 * 60 * 1000;
  const isStale =
    refreshedAtValid !== null &&
    Date.now() - refreshedAtValid.getTime() > STALE_THRESHOLD_MS;

  return (
    <div
      className="bg-card border border-border rounded-lg p-5"
      data-testid="sector-comparison"
    >
      <div className="flex items-center gap-2 mb-1 flex-wrap">
        <Scale className="h-4 w-4 text-muted-foreground" />
        <h2 className="font-serif text-lg">vs sector</h2>
        {refreshedAtValid ? (
          <span
            className={`text-[11px] ml-auto ${
              isStale ? "text-amber-700" : "text-muted-foreground"
            }`}
            title={format(refreshedAtValid, "PPpp")}
            data-testid="sector-refreshed-at"
          >
            {isStale ? "Stale · " : ""}Refreshed{" "}
            {formatDistanceToNow(refreshedAtValid, { addSuffix: true })}
          </span>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground mb-4">
        How this company compares against {sector ?? "sector"} medians, refreshed
        once a day from a basket of representative tickers in each sector.
        {isStale ? (
          <>
            {" "}
            <span
              className="text-amber-700"
              data-testid="sector-stale-hint"
            >
              Live data hasn&apos;t refreshed in over 48 hours — Yahoo Finance
              may be unreachable.
            </span>
          </>
        ) : null}
      </p>
      <div className="grid sm:grid-cols-2 gap-4">
        <SectorRow
          label="Trailing P/E"
          companyValue={trailingPE}
          sectorValue={sectorMedianPE}
          higherIsBetter={false}
          formatter={fmtRatio}
          unit=""
        />
        <SectorRow
          label="Revenue growth (YoY)"
          companyValue={revenueGrowth}
          sectorValue={sectorMedianRevenueGrowth}
          higherIsBetter={true}
          formatter={fmtPct}
          unit="%"
        />
      </div>
    </div>
  );
}

function SectorRow({
  label,
  companyValue,
  sectorValue,
  higherIsBetter,
  formatter,
  unit,
}: {
  label: string;
  companyValue: number | null | undefined;
  sectorValue: number | null | undefined;
  higherIsBetter: boolean;
  formatter: (n: number | null | undefined) => string;
  unit: string;
}) {
  const hasCompany =
    companyValue !== null && companyValue !== undefined && Number.isFinite(companyValue);
  const hasSector =
    sectorValue !== null && sectorValue !== undefined && Number.isFinite(sectorValue);

  let comparison: { text: string; tone: string } | null = null;
  if (hasCompany && hasSector) {
    const diff = (companyValue as number) - (sectorValue as number);
    const pctDiff =
      Math.abs(sectorValue as number) > 0
        ? (diff / Math.abs(sectorValue as number)) * 100
        : 0;
    const isBetter = higherIsBetter ? diff > 0 : diff < 0;
    const isClose = Math.abs(pctDiff) < 5;
    if (isClose) {
      comparison = {
        text: "in line with sector",
        tone: "text-muted-foreground",
      };
    } else {
      const direction = diff > 0 ? "above" : "below";
      const verdict = isBetter ? "favorable" : "unfavorable";
      comparison = {
        text: `${Math.abs(pctDiff).toFixed(0)}% ${direction} sector — ${verdict}`,
        tone: isBetter ? "text-emerald-700" : "text-rose-700",
      };
    }
  }

  return (
    <div className="border border-border rounded-md p-3">
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
        {label}
      </div>
      <div className="flex items-baseline justify-between gap-3 mt-1">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
            This company
          </div>
          <div className="text-base font-semibold">{formatter(companyValue)}</div>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Sector median
          </div>
          <div className="text-base font-medium text-foreground/70">
            {hasSector ? `~${(sectorValue as number).toFixed(unit === "%" ? 1 : 1)}${unit}` : "N/A"}
          </div>
        </div>
      </div>
      {comparison && (
        <div className={`text-xs mt-2 ${comparison.tone}`}>{comparison.text}</div>
      )}
    </div>
  );
}

const RECOMMENDATION_KEY_LABELS: Record<string, string> = {
  strong_buy: "Strong buy",
  buy: "Buy",
  outperform: "Outperform",
  hold: "Hold",
  underperform: "Underperform",
  sell: "Sell",
  strong_sell: "Strong sell",
};

function formatRecommendationKey(key: string | null | undefined): string | null {
  if (!key) return null;
  const normalized = key.toLowerCase();
  if (RECOMMENDATION_KEY_LABELS[normalized]) {
    return RECOMMENDATION_KEY_LABELS[normalized];
  }
  return key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

const RECOMMENDATION_BUCKETS: {
  key: "strongBuy" | "buy" | "hold" | "sell" | "strongSell";
  label: string;
  short: string;
  color: string;
  bg: string;
}[] = [
  {
    key: "strongBuy",
    label: "Strong buy",
    short: "S. Buy",
    color: "text-emerald-700",
    bg: "bg-emerald-500",
  },
  {
    key: "buy",
    label: "Buy",
    short: "Buy",
    color: "text-emerald-600",
    bg: "bg-emerald-400",
  },
  {
    key: "hold",
    label: "Hold",
    short: "Hold",
    color: "text-muted-foreground",
    bg: "bg-amber-400",
  },
  {
    key: "sell",
    label: "Sell",
    short: "Sell",
    color: "text-rose-600",
    bg: "bg-rose-400",
  },
  {
    key: "strongSell",
    label: "Strong sell",
    short: "S. Sell",
    color: "text-rose-700",
    bg: "bg-rose-600",
  },
];

type RecommendationTrendInput = {
  period: string;
  strongBuy: number | null;
  buy: number | null;
  hold: number | null;
  sell: number | null;
  strongSell: number | null;
};

// Exported so the missing-Yahoo-data render test in stocks.test.tsx can verify
// the analyst card hides gracefully when no analyst data is supplied.
export function AnalystView({
  currentPrice,
  currency,
  targetMeanPrice,
  targetLowPrice,
  targetHighPrice,
  targetMedianPrice,
  recommendationKey,
  numberOfAnalystOpinions,
  strongBuy,
  buy,
  hold,
  sell,
  strongSell,
  trend,
}: {
  currentPrice: number | null | undefined;
  currency: string | null | undefined;
  targetMeanPrice: number | null | undefined;
  targetLowPrice: number | null | undefined;
  targetHighPrice: number | null | undefined;
  targetMedianPrice: number | null | undefined;
  recommendationKey: string | null | undefined;
  numberOfAnalystOpinions: number | null | undefined;
  strongBuy: number | null | undefined;
  buy: number | null | undefined;
  hold: number | null | undefined;
  sell: number | null | undefined;
  strongSell: number | null | undefined;
  trend: RecommendationTrendInput[] | null | undefined;
}) {
  const counts: Record<
    "strongBuy" | "buy" | "hold" | "sell" | "strongSell",
    number
  > = {
    strongBuy: Number.isFinite(strongBuy as number) ? (strongBuy as number) : 0,
    buy: Number.isFinite(buy as number) ? (buy as number) : 0,
    hold: Number.isFinite(hold as number) ? (hold as number) : 0,
    sell: Number.isFinite(sell as number) ? (sell as number) : 0,
    strongSell: Number.isFinite(strongSell as number)
      ? (strongSell as number)
      : 0,
  };
  const totalRatings =
    counts.strongBuy +
    counts.buy +
    counts.hold +
    counts.sell +
    counts.strongSell;

  const hasTargets =
    Number.isFinite(targetMeanPrice as number) ||
    Number.isFinite(targetLowPrice as number) ||
    Number.isFinite(targetHighPrice as number);
  const hasDistribution = totalRatings > 0;
  const recLabel = formatRecommendationKey(recommendationKey);

  if (!hasTargets && !hasDistribution && !recLabel) return null;

  const upside =
    Number.isFinite(targetMeanPrice as number) &&
    Number.isFinite(currentPrice as number) &&
    (currentPrice as number) > 0
      ? (((targetMeanPrice as number) - (currentPrice as number)) /
          (currentPrice as number)) *
        100
      : null;

  const fmtTarget = (n: number | null | undefined): string => {
    if (n === null || n === undefined || !Number.isFinite(n)) return "N/A";
    if (currency && currency !== "USD") {
      return `${n.toFixed(2)} ${currency}`;
    }
    return fmtPrice(n);
  };

  const opinionCount = Number.isFinite(numberOfAnalystOpinions as number)
    ? (numberOfAnalystOpinions as number)
    : null;

  const trendHistory = buildTrendHistory(trend);
  const trendShift = computeTrendShift(trendHistory);

  return (
    <div
      className="bg-card border border-border rounded-lg p-5"
      data-testid="analyst-view"
    >
      <div className="flex items-center gap-2 mb-1">
        <Target className="h-4 w-4 text-muted-foreground" />
        <h2 className="font-serif text-lg">Analyst view</h2>
      </div>
      <p className="text-xs text-muted-foreground mb-4">
        Wall Street consensus from analyst price targets and ratings — informational only.
      </p>

      {hasTargets && (
        <div className="border border-border rounded-md p-4 mb-4" data-testid="analyst-targets">
          <div className="flex items-baseline justify-between gap-3 flex-wrap">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                Mean price target
              </div>
              <div className="text-2xl font-serif font-semibold mt-0.5">
                {fmtTarget(targetMeanPrice)}
              </div>
              {upside !== null && (
                <div
                  className={`text-xs mt-1 ${
                    upside >= 0 ? "text-emerald-700" : "text-rose-700"
                  }`}
                >
                  {upside >= 0 ? "+" : ""}
                  {upside.toFixed(1)}% vs current price
                </div>
              )}
            </div>
            <div className="text-right text-xs text-muted-foreground">
              <div>
                Low{" "}
                <span className="text-foreground font-medium">
                  {fmtTarget(targetLowPrice)}
                </span>
              </div>
              <div>
                High{" "}
                <span className="text-foreground font-medium">
                  {fmtTarget(targetHighPrice)}
                </span>
              </div>
              {Number.isFinite(targetMedianPrice as number) && (
                <div>
                  Median{" "}
                  <span className="text-foreground font-medium">
                    {fmtTarget(targetMedianPrice)}
                  </span>
                </div>
              )}
            </div>
          </div>
          {Number.isFinite(targetLowPrice as number) &&
            Number.isFinite(targetHighPrice as number) &&
            (targetHighPrice as number) > (targetLowPrice as number) && (
              <TargetRangeBar
                low={targetLowPrice as number}
                high={targetHighPrice as number}
                mean={
                  Number.isFinite(targetMeanPrice as number)
                    ? (targetMeanPrice as number)
                    : null
                }
                current={
                  Number.isFinite(currentPrice as number)
                    ? (currentPrice as number)
                    : null
                }
                fmt={fmtTarget}
              />
            )}
        </div>
      )}

      <div className="border border-border rounded-md p-4" data-testid="analyst-ratings">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm font-medium">
              {hasDistribution
                ? `${totalRatings} analyst rating${totalRatings === 1 ? "" : "s"}`
                : "Analyst ratings"}
            </span>
          </div>
          {recLabel && (
            <span
              className="inline-flex items-center px-2.5 py-1 text-xs rounded-full border border-border bg-muted/50 text-foreground/80"
              data-testid="analyst-recommendation-key"
            >
              Consensus · {recLabel}
            </span>
          )}
        </div>

        {hasDistribution ? (
          <>
            <div
              className="flex h-2 rounded-full overflow-hidden bg-muted"
              data-testid="analyst-rating-bar"
            >
              {RECOMMENDATION_BUCKETS.map((b) => {
                const pct = (counts[b.key] / totalRatings) * 100;
                if (pct <= 0) return null;
                return (
                  <div
                    key={b.key}
                    className={b.bg}
                    style={{ width: `${pct}%` }}
                    title={`${b.label}: ${counts[b.key]}`}
                  />
                );
              })}
            </div>
            <div className="grid grid-cols-5 gap-2 mt-3 text-center">
              {RECOMMENDATION_BUCKETS.map((b) => {
                const count = counts[b.key];
                const pct = (count / totalRatings) * 100;
                return (
                  <div key={b.key} data-testid={`analyst-bucket-${b.key}`}>
                    <div
                      className={`text-[10px] uppercase tracking-wider ${b.color}`}
                    >
                      <span className="hidden sm:inline">{b.label}</span>
                      <span className="sm:hidden">{b.short}</span>
                    </div>
                    <div className="text-base font-semibold mt-0.5">{count}</div>
                    <div className="text-[10px] text-muted-foreground">
                      {pct.toFixed(0)}%
                    </div>
                  </div>
                );
              })}
            </div>
            {opinionCount !== null && opinionCount !== totalRatings && (
              <div className="text-[11px] text-muted-foreground mt-2">
                Price targets reflect {opinionCount} analyst opinion
                {opinionCount === 1 ? "" : "s"}.
              </div>
            )}
            {trendHistory.length >= 2 && (
              <RatingTrendHistory
                history={trendHistory}
                shift={trendShift}
              />
            )}
          </>
        ) : (
          <div className="text-sm text-muted-foreground">
            No rating breakdown available.
            {opinionCount !== null && (
              <>
                {" "}
                Price targets reflect {opinionCount} analyst opinion
                {opinionCount === 1 ? "" : "s"}.
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

type TrendHistoryEntry = {
  period: string;
  label: string;
  counts: Record<"strongBuy" | "buy" | "hold" | "sell" | "strongSell", number>;
  total: number;
  bullish: number;
  bearish: number;
};

const TREND_PERIOD_ORDER = ["-3m", "-2m", "-1m", "0m"] as const;
const TREND_PERIOD_LABELS: Record<(typeof TREND_PERIOD_ORDER)[number], string> = {
  "-3m": "3 mo ago",
  "-2m": "2 mo ago",
  "-1m": "1 mo ago",
  "0m": "Now",
};

function buildTrendHistory(
  trend: RecommendationTrendInput[] | null | undefined,
): TrendHistoryEntry[] {
  if (!Array.isArray(trend) || trend.length === 0) return [];
  const byPeriod = new Map<string, RecommendationTrendInput>();
  for (const row of trend) {
    if (row && typeof row.period === "string") {
      byPeriod.set(row.period, row);
    }
  }
  const entries: TrendHistoryEntry[] = [];
  for (const period of TREND_PERIOD_ORDER) {
    const row = byPeriod.get(period);
    if (!row) continue;
    const numOr0 = (n: number | null): number =>
      Number.isFinite(n as number) ? (n as number) : 0;
    const counts = {
      strongBuy: numOr0(row.strongBuy),
      buy: numOr0(row.buy),
      hold: numOr0(row.hold),
      sell: numOr0(row.sell),
      strongSell: numOr0(row.strongSell),
    };
    const total =
      counts.strongBuy + counts.buy + counts.hold + counts.sell + counts.strongSell;
    if (total <= 0) continue;
    entries.push({
      period,
      label: TREND_PERIOD_LABELS[period],
      counts,
      total,
      bullish: counts.strongBuy + counts.buy,
      bearish: counts.sell + counts.strongSell,
    });
  }
  return entries;
}

type TrendShift = {
  earliest: TrendHistoryEntry;
  latest: TrendHistoryEntry;
  bullishDelta: number;
  bearishDelta: number;
  netDelta: number;
  direction: "improving" | "deteriorating" | "steady";
};

function computeTrendShift(history: TrendHistoryEntry[]): TrendShift | null {
  if (history.length < 2) return null;
  const earliest = history[0];
  const latest = history[history.length - 1];
  const bullishDelta = latest.bullish - earliest.bullish;
  const bearishDelta = latest.bearish - earliest.bearish;
  const netDelta = bullishDelta - bearishDelta;
  let direction: TrendShift["direction"] = "steady";
  if (netDelta >= 2) direction = "improving";
  else if (netDelta <= -2) direction = "deteriorating";
  return { earliest, latest, bullishDelta, bearishDelta, netDelta, direction };
}

function RatingTrendHistory({
  history,
  shift,
}: {
  history: TrendHistoryEntry[];
  shift: TrendShift | null;
}) {
  const maxTotal = history.reduce((m, e) => Math.max(m, e.total), 0);
  const shiftCopy = shift ? describeShift(shift) : null;
  const shiftToneClass =
    shift?.direction === "improving"
      ? "text-emerald-700"
      : shift?.direction === "deteriorating"
        ? "text-rose-700"
        : "text-muted-foreground";
  const ShiftIcon =
    shift?.direction === "improving"
      ? TrendingUp
      : shift?.direction === "deteriorating"
        ? TrendingDown
        : null;
  return (
    <div
      className="mt-4 pt-4 border-t border-border"
      data-testid="analyst-trend-history"
    >
      <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
        <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
          Last {history.length} month{history.length === 1 ? "" : "s"}
        </div>
        {shiftCopy && (
          <div
            className={`inline-flex items-center gap-1 text-xs ${shiftToneClass}`}
            data-testid="analyst-trend-shift"
          >
            {ShiftIcon && <ShiftIcon className="h-3.5 w-3.5" />}
            <span>{shiftCopy}</span>
          </div>
        )}
      </div>
      <div className="grid grid-cols-4 gap-2 items-end">
        {TREND_PERIOD_ORDER.map((period) => {
          const entry = history.find((h) => h.period === period);
          if (!entry) {
            return (
              <div
                key={period}
                className="flex flex-col items-center gap-1"
                data-testid={`analyst-trend-col-${period}`}
              >
                <div className="h-16 w-full flex items-end">
                  <div className="w-full h-px bg-muted" />
                </div>
                <div className="text-[10px] text-muted-foreground">
                  {TREND_PERIOD_LABELS[period]}
                </div>
                <div className="text-[10px] text-muted-foreground/60">—</div>
              </div>
            );
          }
          const heightPct =
            maxTotal > 0 ? Math.max(8, (entry.total / maxTotal) * 100) : 0;
          return (
            <div
              key={period}
              className="flex flex-col items-center gap-1"
              data-testid={`analyst-trend-col-${period}`}
            >
              <div
                className="h-16 w-full flex items-end"
                title={`${entry.label}: ${entry.total} ratings`}
              >
                <div
                  className="w-full flex flex-col rounded-sm overflow-hidden bg-muted/40"
                  style={{ height: `${heightPct}%` }}
                >
                  {RECOMMENDATION_BUCKETS.map((b) => {
                    const c = entry.counts[b.key];
                    if (c <= 0) return null;
                    const segPct = (c / entry.total) * 100;
                    return (
                      <div
                        key={b.key}
                        className={b.bg}
                        style={{ height: `${segPct}%` }}
                        title={`${b.label}: ${c}`}
                      />
                    );
                  })}
                </div>
              </div>
              <div className="text-[10px] text-muted-foreground">
                {entry.label}
              </div>
              <div className="text-[10px] text-foreground/70">
                {entry.total}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function describeShift(shift: TrendShift): string | null {
  const { earliest, latest, bullishDelta, bearishDelta, direction } = shift;
  const months = monthsBetween(earliest.period, latest.period);
  const span = months > 0 ? `over the last ${months} month${months === 1 ? "" : "s"}` : "this month";
  if (direction === "improving") {
    if (bullishDelta > 0) {
      return `Buy ratings are up from ${earliest.bullish} to ${latest.bullish} ${span}.`;
    }
    if (bearishDelta < 0) {
      return `Sell ratings are down from ${earliest.bearish} to ${latest.bearish} ${span}.`;
    }
    return `Sentiment is firmer than ${months} month${months === 1 ? "" : "s"} ago.`;
  }
  if (direction === "deteriorating") {
    if (bearishDelta > 0) {
      return `Sell ratings are up from ${earliest.bearish} to ${latest.bearish} ${span}.`;
    }
    if (bullishDelta < 0) {
      return `Buy ratings are down from ${earliest.bullish} to ${latest.bullish} ${span}.`;
    }
    return `Sentiment is softer than ${months} month${months === 1 ? "" : "s"} ago.`;
  }
  return `Little change ${span}.`;
}

function monthsBetween(earliestPeriod: string, latestPeriod: string): number {
  const idxEarliest = TREND_PERIOD_ORDER.indexOf(
    earliestPeriod as (typeof TREND_PERIOD_ORDER)[number],
  );
  const idxLatest = TREND_PERIOD_ORDER.indexOf(
    latestPeriod as (typeof TREND_PERIOD_ORDER)[number],
  );
  if (idxEarliest < 0 || idxLatest < 0) return 0;
  return Math.max(0, idxLatest - idxEarliest);
}

function TargetRangeBar({
  low,
  high,
  mean,
  current,
  fmt,
}: {
  low: number;
  high: number;
  mean: number | null;
  current: number | null;
  fmt: (n: number | null | undefined) => string;
}) {
  const span = high - low;
  const clampPct = (n: number) =>
    Math.max(0, Math.min(100, ((n - low) / span) * 100));
  const meanPct = mean !== null ? clampPct(mean) : null;
  const currentPct = current !== null ? clampPct(current) : null;

  return (
    <div className="mt-4">
      <div className="relative h-2 rounded-full bg-muted">
        <div className="absolute inset-y-0 left-0 right-0 rounded-full bg-gradient-to-r from-rose-200 via-amber-200 to-emerald-200" />
        {meanPct !== null && (
          <div
            className="absolute -top-1 h-4 w-0.5 bg-foreground"
            style={{ left: `${meanPct}%` }}
            title={`Mean target ${fmt(mean)}`}
          />
        )}
        {currentPct !== null && (
          <div
            className="absolute -top-1 h-4 w-0.5 bg-primary"
            style={{ left: `${currentPct}%` }}
            title={`Current price ${fmt(current)}`}
          />
        )}
      </div>
      <div className="flex justify-between text-[10px] text-muted-foreground mt-1">
        <span>{fmt(low)}</span>
        <span>{fmt(high)}</span>
      </div>
      <div className="flex gap-3 text-[10px] text-muted-foreground mt-1">
        {mean !== null && (
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-0.5 bg-foreground" />
            Mean target
          </span>
        )}
        {current !== null && (
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-0.5 bg-primary" />
            Current price
          </span>
        )}
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="text-sm font-medium mt-0.5">{value}</div>
    </div>
  );
}

function Section({
  label,
  text,
  accent,
  border,
  bg,
}: {
  label: string;
  text: string;
  accent: string;
  border: string;
  bg: string;
}) {
  return (
    <div className={`border ${border} ${bg} rounded-md p-3`}>
      <div className={`text-xs font-semibold uppercase tracking-wider mb-1.5 ${accent}`}>
        {label}
      </div>
      <p className="text-foreground/85 leading-relaxed">{text}</p>
    </div>
  );
}

function WatchlistEntry({
  item,
  active,
  onSelect,
  onRemove,
  onSave,
}: {
  item: WatchlistItem;
  active: boolean;
  onSelect: () => void;
  onRemove: () => void;
  onSave: (data: { notes?: string | null; tag?: string | null }) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [notes, setNotes] = useState(item.notes ?? "");
  const [tag, setTag] = useState(item.tag ?? "");

  useEffect(() => {
    if (!expanded) {
      setNotes(item.notes ?? "");
      setTag(item.tag ?? "");
    }
  }, [item.notes, item.tag, expanded]);

  const dirty =
    notes !== (item.notes ?? "") || tag.trim() !== (item.tag ?? "");

  return (
    <li
      className={`rounded border text-sm transition-colors ${
        active
          ? "bg-primary text-primary-foreground border-primary"
          : "border-border"
      }`}
    >
      <div
        className="group flex items-center gap-1 px-2 py-1.5 cursor-pointer"
        onClick={onSelect}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded((v) => !v);
          }}
          className={`shrink-0 ${
            active ? "text-primary-foreground" : "text-muted-foreground"
          }`}
          aria-label={expanded ? `Collapse ${item.ticker}` : `Expand ${item.ticker}`}
          aria-expanded={expanded}
          data-testid={`watchlist-toggle-${item.ticker}`}
        >
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
        </button>
        <span className="font-medium">{item.ticker}</span>
        {item.tag && (
          <span
            className={`ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium leading-none truncate max-w-[110px] ${
              active
                ? "bg-primary-foreground/20 text-primary-foreground"
                : "bg-muted text-muted-foreground"
            }`}
            title={item.tag}
          >
            <TagIcon className="h-2.5 w-2.5 shrink-0" />
            <span className="truncate">{item.tag}</span>
          </span>
        )}
        {(() => {
          const days = daysUntilEarnings(item.nextEarningsDate);
          if (days === null) return null;
          const fullDate = formatEarningsDate(item.nextEarningsDate);
          return (
            <span
              className={`ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium leading-none ${
                active
                  ? "bg-primary-foreground/20 text-primary-foreground"
                  : "bg-amber-50 text-amber-800 border border-amber-200"
              }`}
              title={
                fullDate
                  ? `Next earnings: ${fullDate}${item.isEarningsDateEstimate ? " (estimated)" : ""}`
                  : earningsBadgeLabel(days)
              }
              data-testid={`watchlist-earnings-${item.ticker}`}
            >
              <CalendarClock className="h-2.5 w-2.5 shrink-0" />
              <span>{earningsBadgeLabel(days)}</span>
            </span>
          );
        })()}
        <span className="flex-1" />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className={`opacity-0 group-hover:opacity-100 transition-opacity ${
            active
              ? "text-primary-foreground"
              : "text-muted-foreground hover:text-destructive"
          }`}
          aria-label={`Remove ${item.ticker}`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {expanded && (
        <div
          className={`px-2.5 pb-2.5 pt-1 space-y-2 border-t ${
            active
              ? "border-primary-foreground/20 bg-primary/95"
              : "border-border bg-background"
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          <div>
            <label
              className={`block text-[10px] uppercase tracking-wider mb-1 ${
                active
                  ? "text-primary-foreground/80"
                  : "text-muted-foreground"
              }`}
              htmlFor={`watchlist-tag-${item.id}`}
            >
              Tag
            </label>
            <Input
              id={`watchlist-tag-${item.id}`}
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              placeholder="e.g. long-term"
              maxLength={40}
              className={`h-7 text-xs ${active ? "bg-background text-foreground" : ""}`}
              data-testid={`watchlist-tag-input-${item.ticker}`}
            />
          </div>
          <div>
            <label
              className={`block text-[10px] uppercase tracking-wider mb-1 ${
                active
                  ? "text-primary-foreground/80"
                  : "text-muted-foreground"
              }`}
              htmlFor={`watchlist-notes-${item.id}`}
            >
              Notes
            </label>
            <Textarea
              id={`watchlist-notes-${item.id}`}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Why are you watching this?"
              maxLength={280}
              rows={3}
              className={`text-xs resize-none ${active ? "bg-background text-foreground" : ""}`}
              data-testid={`watchlist-notes-input-${item.ticker}`}
            />
            <div
              className={`text-[10px] mt-0.5 text-right ${
                active
                  ? "text-primary-foreground/70"
                  : "text-muted-foreground"
              }`}
            >
              {notes.length}/280
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant={active ? "secondary" : "ghost"}
              className="h-7 px-2 text-xs"
              onClick={() => {
                setNotes(item.notes ?? "");
                setTag(item.tag ?? "");
              }}
              disabled={!dirty}
            >
              Reset
            </Button>
            <Button
              type="button"
              size="sm"
              variant={active ? "secondary" : "default"}
              className="h-7 px-3 text-xs"
              onClick={() => {
                const trimmedNotes = notes.trim();
                const trimmedTag = tag.trim();
                onSave({
                  notes: trimmedNotes === "" ? null : trimmedNotes,
                  tag: trimmedTag === "" ? null : trimmedTag,
                });
              }}
              disabled={!dirty}
              data-testid={`watchlist-save-${item.ticker}`}
            >
              Save
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}
