// features/reports/reports-content.tsx
// Live reports built from real pickups, suppliers, inventory, and ESP32 sensors (server)
// and the machine/compost simulator for the existing equipment/batch/lab/experiment reports.
import { useEffect, useMemo, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import { ActionButton } from "@/shared/ui/action-button";
import { Skeleton } from "@/shared/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/shared/ui/table";
import { TablePager, usePaged } from "@/shared/ui/table-pager";
import { cn } from "@/lib/utils";
import { useSimulation } from "@/features/simulation/sim-store";
import { REPORT_CATEGORIES, type ReportCategory } from "./data/reports-data";
import { DEFAULT_REPORT_CATEGORY, isReportCategory } from "./data/reports-nav";
import { buildReport, filterOptions, type ReportFilters } from "./report-engine";
import { ExportMenu } from "./export-menu";
import { RANGES, RangeFilter, daysAgo, selectClass, today, type RangeId } from "./report-range";
import { ReportsOverview } from "./reports-overview";
import { useReportsData, useSensorReport } from "./use-reports-data";

// Which filters make sense for each report.
const USES_SHOP: ReportCategory[] = ["collection"];
const USES_BATCH: ReportCategory[] = ["equipment", "batch", "lab", "traceability"];
const USES_DATES: ReportCategory[] = [
  "collection",
  "suppliers",
  "inventory",
  "sensors",
  "equipment",
  "batch",
  "lab",
  "experiment",
];
const NEEDS_SERVER: ReportCategory[] = ["collection", "suppliers", "inventory", "sensors", "traceability"];

// `category` comes from the URL (/reports/:category). A bare /reports is the overview page.
export function ReportsContent({ category }: { category?: string }) {
  if (!category || category === "overview") return <ReportsOverview />;
  return <ReportDetail category={category} />;
}

// Suppliers are registered rarely, so that report starts with every shop in view.
const defaultRange = (category: ReportCategory): { range: RangeId; from: string; to: string } =>
  category === "suppliers"
    ? { range: "all", from: "", to: "" }
    : { range: "30", from: daysAgo(30), to: today() };

function ReportDetail({ category }: { category: string }) {
  const activeCategory: ReportCategory = isReportCategory(category) ? category : DEFAULT_REPORT_CATEGORY;
  const info = REPORT_CATEGORIES.find((c) => c.id === activeCategory);
  const sim = useSimulation();
  const { pickups, logs, suppliers, stock, errors, loading, loaded, reload } = useReportsData();

  const [range, setRange] = useState<RangeId>(() => defaultRange(activeCategory).range);
  const [filters, setFilters] = useState<ReportFilters>(() => {
    const initial = defaultRange(activeCategory);
    return { from: initial.from, to: initial.to, shop: "", batch: "", search: "" };
  });
  const patch = (p: Partial<ReportFilters>) => setFilters((f) => ({ ...f, ...p }));

  const usesSensors = activeCategory === "sensors";
  const sensors = useSensorReport(filters.from, filters.to, usesSensors);

  // Each report starts clean: filters from another report don't carry over.
  useEffect(() => {
    const next = defaultRange(activeCategory);
    setRange(next.range);
    setFilters({ from: next.from, to: next.to, shop: "", batch: "", search: "" });
  }, [activeCategory]);

  const input = useMemo(
    () => ({ pickups, logs, suppliers, sensors: sensors.readings, stock, sim }),
    [pickups, logs, suppliers, sensors.readings, stock, sim],
  );
  const options = useMemo(() => filterOptions(input), [input]);
  const report = useMemo(() => buildReport(activeCategory, input, filters), [activeCategory, input, filters]);
  const paged = usePaged(report.rows); // 10 rows per page

  // Page back to the start whenever the filters change.
  useEffect(() => {
    paged.setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, activeCategory]);

  const needsServer = NEEDS_SERVER.includes(activeCategory);
  const waiting = needsServer && (usesSensors ? sensors.loading && !sensors.data : loading && !loaded);

  const sourceErrors = [
    activeCategory === "collection" || activeCategory === "traceability" ? errors.pickups : "",
    activeCategory === "traceability" ? errors.logs : "",
    activeCategory === "suppliers" ? errors.suppliers : "",
    activeCategory === "inventory" ? errors.logs || errors.stock : "",
    usesSensors ? sensors.error : "",
  ].filter(Boolean) as string[];

  const busy = usesSensors ? sensors.loading : loading;
  const refresh = () => {
    if (usesSensors) sensors.reload();
    else reload();
  };

  const note = usesSensors && sensors.truncated
    ? `Showing the latest ${sensors.readings.length.toLocaleString("en-US")} of ${sensors.total.toLocaleString("en-US")} readings in this range.`
    : report.note;

  const subtitle = () =>
    [
      info?.label,
      USES_DATES.includes(activeCategory) && (filters.from || filters.to)
        ? `${filters.from || "start"} to ${filters.to || "today"}`
        : "",
      filters.shop,
      filters.batch,
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <div className="flex w-full flex-col gap-4 p-4">
      {/* HEADER */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">{info?.label}</h1>
          <p className="text-lg text-muted-foreground">{info?.description}</p>
        </div>

        <div className="flex items-center gap-2">
          {needsServer ? (
            <ActionButton
              icon={RefreshCw}
              label="Refresh"
              variant="outline"
              tone="muted"
              loading={busy}
              onClick={refresh}
            />
          ) : null}
          <ExportMenu
            title={info?.label ?? "Report"}
            subtitle={subtitle}
            fileName={`${activeCategory}-report`}
            getReport={() => report}
          />
        </div>
      </div>

      {/* FILTERS */}
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full max-w-xs">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search this report..."
              aria-label="Search this report"
              value={filters.search}
              onChange={(e) => patch({ search: e.target.value })}
              className="h-9 w-full rounded-md border bg-background pr-3 pl-9 text-sm outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          {USES_DATES.includes(activeCategory) ? (
            <RangeFilter
              range={range}
              from={filters.from}
              to={filters.to}
              onRangeChange={(id) => {
                setRange(id);
                const preset = RANGES.find((r) => r.id === id);
                if (preset) patch({ from: preset.from(), to: preset.to() });
              }}
              onFromChange={(value) => {
                setRange("all");
                patch({ from: value });
              }}
              onToChange={(value) => {
                setRange("all");
                patch({ to: value });
              }}
            />
          ) : null}

          {USES_SHOP.includes(activeCategory) ? (
            <select aria-label="Shop" value={filters.shop} onChange={(e) => patch({ shop: e.target.value })} className={selectClass}>
              <option value="">All shops</option>
              {options.shops.map((shop) => (
                <option key={shop} value={shop}>
                  {shop}
                </option>
              ))}
            </select>
          ) : null}

          {USES_BATCH.includes(activeCategory) ? (
            <select aria-label="Batch" value={filters.batch} onChange={(e) => patch({ batch: e.target.value })} className={selectClass}>
              {activeCategory === "traceability" ? null : <option value="">All batches</option>}
              {options.batches.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      </div>

      {sourceErrors.length > 0 && needsServer ? (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <span>Couldn't load the latest data: {[...new Set(sourceErrors)].join(" · ")}</span>
          <ActionButton icon={RefreshCw} label="Try again" tone="danger" loading={busy} onClick={refresh} />
        </div>
      ) : null}

      {/* SUMMARY */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {waiting
          ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)
          : report.summary.map((s) => (
              <article key={s.label} className="flex flex-col gap-2 rounded-xl border bg-card p-4">
                <p className="text-xs font-medium text-muted-foreground md:text-sm">{s.label}</p>
                <p className="text-xl leading-tight font-semibold break-words md:text-2xl">{s.value}</p>
              </article>
            ))}
      </div>

      {/* TABLE */}
      <div className="overflow-hidden rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              {(report.columns.length ? report.columns : [{ key: "x", label: "" }]).map((c) => (
                <TableHead key={c.key} className={cn("whitespace-nowrap", "align" in c && c.align === "right" && "text-right")}>
                  {c.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {waiting ? (
              [0, 1, 2, 3, 4].map((r) => (
                <TableRow key={r} className="hover:bg-transparent">
                  {report.columns.map((c) => (
                    <TableCell key={c.key}>
                      <Skeleton className="h-4 w-full max-w-24" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : report.rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={Math.max(1, report.columns.length)} className="h-32 text-center text-muted-foreground">
                  {report.empty}
                </TableCell>
              </TableRow>
            ) : (
              paged.rows.map((row, i) => (
                <TableRow key={i}>
                  {report.columns.map((c) => (
                    <TableCell key={c.key} className={cn("whitespace-nowrap", c.align === "right" && "text-right tabular-nums")}>
                      {row[c.key] === "" ? <span className="text-muted-foreground">—</span> : row[c.key]}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        <TablePager {...paged} />
      </div>
    </div>
  );
}
