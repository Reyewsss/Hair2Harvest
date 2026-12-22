// features/reports/reports-overview.tsx
// Overall Reports page: live totals across collection, suppliers, inventory, and ESP32 sensors,
// plus links to each report page.
import { useMemo, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  Package,
  RefreshCw,
  Store,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { ActionButton } from "@/shared/ui/action-button";
import { Skeleton } from "@/shared/ui/skeleton";
import { DashboardLink } from "@/features/dashboard-shell/components/navigation";
import { ExportMenu } from "./export-menu";
import { RANGES, RangeFilter, daysAgo, today, type RangeId } from "./report-range";
import { buildOverview } from "./report-engine";
import { useReportsData, useSensorReport } from "./use-reports-data";

const num = (value: number) => value.toLocaleString("en-US");
const dec = (value: number | null, digits = 1, unit = "") =>
  value == null ? "—" : `${value.toFixed(digits)}${unit}`;

function StatCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <article className="flex flex-col gap-1.5 rounded-xl border bg-card p-4">
      <p className="text-xs font-medium text-muted-foreground md:text-sm">{label}</p>
      <p className="text-xl leading-tight font-semibold break-words md:text-2xl">{value}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </article>
  );
}

function ReportCard({
  href,
  label,
  description,
  value,
  hint,
  icon: Icon,
}: {
  href: string;
  label: string;
  description: string;
  value: string;
  hint: string;
  icon: LucideIcon;
}) {
  return (
    <DashboardLink
      href={href}
      className="group flex flex-col gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-primary/40"
    >
      <div className="flex items-start justify-between gap-3">
        <span className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon className="size-5" />
        </span>
        <ArrowUpRight className="size-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
      </div>
      <div className="space-y-1">
        <h3 className="font-semibold">{label}</h3>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <p className="mt-auto text-sm font-medium">
        {value}
        <span className="font-normal text-muted-foreground"> · {hint}</span>
      </p>
    </DashboardLink>
  );
}

export function ReportsOverview() {
  const [range, setRange] = useState<RangeId>("30");
  const [from, setFrom] = useState(daysAgo(30));
  const [to, setTo] = useState(today());

  const setPreset = (id: RangeId) => {
    setRange(id);
    const preset = RANGES.find((r) => r.id === id);
    if (preset) {
      setFrom(preset.from());
      setTo(preset.to());
    }
  };

  const { pickups, logs, suppliers, stock, errors, loading, loaded, reload } = useReportsData();
  const sensors = useSensorReport(from, to, true);

  const filters = useMemo(() => ({ from, to, shop: "", batch: "", search: "" }), [from, to]);
  const input = useMemo(
    () => ({ pickups, logs, suppliers, stock, sensors: sensors.readings }),
    [pickups, logs, suppliers, stock, sensors.readings],
  );
  const { stats, report } = useMemo(() => buildOverview(input, filters), [input, filters]);

  const busy = loading || sensors.loading;
  const initialLoading = busy && !loaded && !sensors.data;
  const problems = [...new Set([errors.pickups, errors.logs, errors.suppliers, errors.stock, sensors.error].filter(Boolean))] as string[];

  const refresh = () => {
    reload();
    sensors.reload();
  };

  const subtitle = () => `Reports Overview · ${from || "start"} to ${to || "today"}`;
  const latest = stats.latestReading
    ? new Date(stats.latestReading).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "";

  const cards: {
    href: string;
    label: string;
    description: string;
    value: string;
    hint: string;
    icon: LucideIcon;
  }[] = [
    {
      href: "/reports/collection",
      label: "Collection Reports",
      description: "Supplier pickups, weights, and dates.",
      value: `${num(stats.pickups)} pickups`,
      hint: `${num(stats.sacksCollected)} sacks collected`,
      icon: Truck,
    },
    {
      href: "/reports/suppliers",
      label: "Supplier Reports",
      description: "Shop registrations, status, pickup frequency, and location.",
      value: `${num(stats.shops)} shops`,
      hint: `${num(stats.enrolledShops)} enrolled · ${num(stats.newShops)} new in range`,
      icon: Store,
    },
    {
      href: "/reports/inventory",
      label: "Inventory Reports",
      description: "Raw hair received, processed, rejected, and stock on hand.",
      value: `${num(stats.stock)} sacks on hand`,
      hint: `${num(stats.sacksReceived)} received · ${num(stats.sacksProcessed)} processed`,
      icon: Package,
    },
    {
      href: "/reports/sensors",
      label: "Sensor Reports",
      description: "ESP32 compost readings: temperature, moisture, EC, pH, NPK, and ammonia.",
      value: `${num(stats.sensorReadings)} readings`,
      hint: stats.avgTemperature == null
        ? "No readings in range"
        : `${dec(stats.avgTemperature, 1, " °C")} avg temp · ${dec(stats.avgMoisture, 1, "%")} avg moisture`,
      icon: Activity,
    },
  ];

  return (
    <div className="flex w-full flex-col gap-4 p-4">
      {/* HEADER */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">Reports Overview</h1>
          <p className="text-lg text-muted-foreground">
            Live totals for collection, suppliers, inventory, and ESP32 compost sensors.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <ActionButton
            icon={RefreshCw}
            label="Refresh"
            variant="outline"
            tone="muted"
            loading={busy}
            onClick={refresh}
          />
          <ExportMenu
            title="Reports Overview"
            subtitle={subtitle}
            fileName="reports-overview"
            getReport={() => report}
          />
        </div>
      </div>

      {/* FILTERS */}
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center gap-3">
          <RangeFilter
            range={range}
            from={from}
            to={to}
            onRangeChange={setPreset}
            onFromChange={(value) => {
              setRange("all");
              setFrom(value);
            }}
            onToChange={(value) => {
              setRange("all");
              setTo(value);
            }}
          />
        </div>
        {sensors.truncated ? (
          <p className="text-xs text-muted-foreground">
            Showing the latest {num(sensors.readings.length)} of {num(sensors.total)} sensor readings in this range.
          </p>
        ) : null}
      </div>

      {problems.length > 0 ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <span>Some data couldn't be loaded: {problems.join(" · ")}</span>
          <ActionButton icon={RefreshCw} label="Try again" tone="danger" loading={busy} onClick={refresh} />
        </div>
      ) : null}

      {/* SUMMARY */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {initialLoading ? (
          [0, 1, 2, 3, 4, 5, 6, 7].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)
        ) : (
          <>
            <StatCard
              label="Pickups"
              value={num(stats.pickups)}
              hint={`${num(stats.delivered)} delivered in range`}
            />
            <StatCard
              label="Sacks collected"
              value={num(stats.sacksCollected)}
              hint="collected or delivered"
            />
            <StatCard
              label="Active shops"
              value={num(stats.enrolledShops)}
              hint={`of ${num(stats.shops)} shops on record`}
            />
            <StatCard
              label="Stock on hand"
              value={`${num(stats.stock)} sacks`}
              hint="raw hair in inventory now"
            />
            <StatCard
              label="Sacks received"
              value={num(stats.sacksReceived)}
              hint="inventory intake in range"
            />
            <StatCard
              label="Sacks processed"
              value={num(stats.sacksProcessed)}
              hint={`${num(stats.sacksRejected)} rejected in range`}
            />
            <StatCard
              label="Sensor readings"
              value={num(stats.sensorReadings)}
              hint={latest ? `latest ${latest}` : "No readings in range"}
            />
            <StatCard
              label="Avg compost temperature"
              value={dec(stats.avgTemperature, 1, " °C")}
              hint={`Avg moisture ${dec(stats.avgMoisture, 1, "%")}`}
            />
          </>
        )}
      </div>

      {/* REPORT PAGES */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Report pages</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {cards.map((card) => (
            <ReportCard key={card.href} {...card} />
          ))}
        </div>
      </section>
    </div>
  );
}
