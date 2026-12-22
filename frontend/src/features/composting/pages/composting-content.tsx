import { useCallback, useEffect, useRef, useState, type Dispatch, type FormEvent, type ReactNode, type SetStateAction } from "react";
import {
  Activity,
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Blend,
  CheckCircle2,
  Download,
  Droplets,
  Eye,
  History,
  Info,
  Plus,
  Pause,
  Play,
  RefreshCw,
  Search,
  Scale,
  Signal,
  SkipForward,
  Thermometer,
  Trash2,
  Wifi,
  WifiOff,
  Battery,
  X,
} from "lucide-react";
import { Button } from "@/shared/ui/button.tsx";
import { ActionButton } from "@/shared/ui/action-button";
import { RecordCard } from "@/shared/ui/record-card";
import { TablePager, usePaged } from "@/shared/ui/table-pager";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/shared/ui/table.tsx";
import { showResult } from "@/shared/ui/result-modal";
import { confirm } from "@/shared/ui/modal";
import { AnimatedNumber } from "@/shared/ui/animated-number";
import { cn } from "@/lib/utils";
import { api, errorMessage } from "@/lib/api";
import { useCan } from "@/features/auth/access";
import { inventoryApi } from "@/features/inventory/inventory-api";
import { ListSkeleton } from "@/shared/ui/page-skeleton";
import { useAuth } from "@/features/auth/context/auth-context";
import { DashboardLink } from "@/features/dashboard-shell/components/navigation";
import { SimControls } from "@/features/simulation/sim-controls";
import {
  KG_PER_SACK,
  STAGE_DURATION,
  batchActivity,
  formatDuration,
  formatSimTime,
  isStoppedStage,
  motorOn,
  sacksForKg,
  sim,
  stageProgress,
  useSimulation,
  type SimBatch,
} from "@/features/simulation/sim-store";
import { STAGES, mockRecipeVersions } from "../data/composting-data";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/shared/ui/tooltip";

const fieldClass = "h-10 w-full rounded-lg border-none bg-secondary px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/30";

export function CompostingContent() {
  const s = useSimulation();
  const { user } = useAuth();
  const canControl = useCan("monitoring:compost-control");
  const canDeleteLiveBatch = useCan("monitoring:compost-batch-delete");
  const [creating, setCreating] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"simulation" | "live">("simulation");
  const [switchingMode, setSwitchingMode] = useState(false);
  const [livePaused, setLivePaused] = useState(false);
  const [liveBatches, setLiveBatches] = useState<LiveCompostBatch[]>([]);
  const [selectedLiveBatchId, setSelectedLiveBatchId] = useState<string | null>(null);
  const [liveBatchError, setLiveBatchError] = useState("");
  const knownActiveBatchId = useRef<string | null>(null);
  const liveBatchRequestVersion = useRef(0);
  const [liveReadiness, setLiveReadiness] = useState<{
    batchId: string | null;
    status: CompostReadiness;
  }>({ batchId: null, status: "unknown" });
  const handleLiveReadiness = useCallback((batchId: string | null, status: CompostReadiness) => {
    if (batchId === selectedLiveBatchId) setLiveReadiness({ batchId, status });
  }, [selectedLiveBatchId]);
  const refreshLiveBatches = useCallback(async () => {
    const requestVersion = ++liveBatchRequestVersion.current;
    try {
      const response = await api<LiveBatchesResponse>("/live-compost-batches");
      if (requestVersion !== liveBatchRequestVersion.current) return;
      setLiveBatches(response.data);
      const activeBatchChanged = response.activeBatchId !== knownActiveBatchId.current;
      knownActiveBatchId.current = response.activeBatchId;
      setSelectedLiveBatchId((current) => {
        if (activeBatchChanged && response.activeBatchId) return response.activeBatchId;
        if (response.data.some((batch) => batch.id === current)) return current;
        return response.activeBatchId ?? response.data[0]?.id ?? null;
      });
      setLiveBatchError("");
    } catch (error) {
      if (requestVersion === liveBatchRequestVersion.current) {
        setLiveBatchError(errorMessage(error));
      }
    }
  }, []);
  const createLiveBatch = useCallback(async (name: string) => {
    liveBatchRequestVersion.current += 1;
    const response = await api<{ data: LiveCompostBatch }>("/live-compost-batches", {
      body: { name },
    });
    liveBatchRequestVersion.current += 1;
    const createdBatch = response.data;
    knownActiveBatchId.current = createdBatch.id;
    setLiveBatches((current) => [
      createdBatch,
      ...current.map((batch) =>
        batch.endedAt === null
          ? { ...batch, endedAt: createdBatch.startedAt }
          : batch,
      ),
    ]);
    setSelectedLiveBatchId(createdBatch.id);
    setLiveReadiness({ batchId: createdBatch.id, status: "unknown" });
    setLiveBatchError("");
  }, []);
  const deleteLiveBatch = useCallback(async (id: string) => {
    liveBatchRequestVersion.current += 1;
    await api(`/live-compost-batches/${encodeURIComponent(id)}`, { method: "DELETE" });
    await refreshLiveBatches();
    setLiveReadiness({ batchId: null, status: "unknown" });
  }, [refreshLiveBatches]);

  // Raw hair on hand comes from the real inventory (sacks); starting a batch deducts from it.
  const [onHand, setOnHand] = useState<number | null>(null);
  const refreshStock = useCallback(() => {
    inventoryApi.stock().then(setOnHand).catch(() => setOnHand(null));
  }, []);
  useEffect(refreshStock, [refreshStock]);
  useEffect(() => {
    if (activeTab !== "live") return;
    void refreshLiveBatches();
    const timer = window.setInterval(() => void refreshLiveBatches(), 15_000);
    return () => window.clearInterval(timer);
  }, [activeTab, refreshLiveBatches]);

  const historyPaged = usePaged(s.batches); // 10 rows per page

  const active = s.batches.find((b) => b.id === activeId) ?? s.batches.find((b) => b.stage !== "completed") ?? s.batches[0] ?? null;

  return (
    <div className="flex w-full flex-col gap-4 p-4">
      {/* HEADER */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">Composting Operations</h1>
          <p className="text-base text-foreground/75 sm:text-lg">Track batch life-cycles and environmental data</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 md:justify-end">
            {activeTab === "simulation" && active ? (
              <>
                <label className="grid gap-1 text-xs font-medium text-foreground">
                  Active batch
                  <select
                    aria-label="Select compost batch"
                    value={active.id}
                    onChange={(event) => setActiveId(event.target.value)}
                    className="h-9 min-w-44 rounded-lg border border-border bg-card px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {s.batches.map((batch) => (
                      <option key={batch.id} value={batch.id}>
                        {batch.id}{batch.stage === "completed" ? " · Complete" : " · Active"}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="grid gap-1 text-xs font-medium text-foreground">
                  Compost stage
                  <StageBadge stage={active.stage} />
                </div>
              </>
            ) : activeTab === "live" ? (
              <>
                <div className="grid gap-1 text-xs font-medium text-foreground">
                  Active batch
                  <span className="flex h-9 min-w-44 items-center rounded-lg border border-border bg-card px-3 text-sm">
                    {liveBatches.find((batch) => batch.id === selectedLiveBatchId)?.name ?? "No live batch"}
                  </span>
                </div>
                <div className="grid gap-1 text-xs font-medium text-foreground">
                  Compost status
                  <span className={cn(
                    "inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm",
                    liveReadiness.batchId !== selectedLiveBatchId || liveReadiness.status === "unknown"
                      ? "border-border bg-card text-muted-foreground"
                      : liveReadiness.status === "ready"
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                        : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
                  )}>
                    <span className={cn(
                      "size-2 rounded-full",
                      liveReadiness.batchId !== selectedLiveBatchId || liveReadiness.status === "unknown"
                        ? "bg-muted-foreground"
                        : liveReadiness.status === "ready"
                          ? "bg-emerald-500"
                          : "bg-amber-500",
                    )} />
                    {liveReadiness.batchId !== selectedLiveBatchId || liveReadiness.status === "unknown"
                      ? "No usable sensor readings"
                      : liveReadiness.status === "ready"
                        ? "Ready for planting"
                        : "Not ready for planting"}
                  </span>
                </div>
              </>
            ) : null}
          </div>
      </div>

      <div className="flex w-fit rounded-lg bg-secondary p-0.5" role="tablist" aria-label="Composting data mode">
        {([
          ["simulation", "Simulation"],
          ["live", "Live monitoring"],
        ] as const).map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            disabled={switchingMode}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait",
              activeTab === tab ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => {
              if (tab === activeTab) return;
              setSwitchingMode(true);
              window.setTimeout(() => {
                setActiveTab(tab);
                setSwitchingMode(false);
              }, 250);
            }}
          >
            <span className={cn(
              "mr-1.5 inline-block size-2 rounded-full align-middle",
              tab === "live" && activeTab === tab ? "animate-pulse bg-emerald-500" : "bg-muted-foreground/50",
            )} />
            {label}
          </button>
        ))}
      </div>

      {switchingMode ? (
        <div className="grid gap-3" aria-label="Loading composting view" aria-busy="true">
          <div className="h-24 animate-pulse rounded-xl bg-muted" />
          <div className="h-64 animate-pulse rounded-xl bg-muted" />
        </div>
      ) : activeTab === "live" ? (
        <LiveCompostMonitoring
          paused={livePaused}
          setPaused={setLivePaused}
          batches={liveBatches}
          selectedBatchId={selectedLiveBatchId}
          setSelectedBatchId={(id) => {
            setSelectedLiveBatchId(id);
            setLiveReadiness({ batchId: id, status: "unknown" });
          }}
          batchError={liveBatchError}
          canDeleteBatch={canDeleteLiveBatch}
          onCreateBatch={createLiveBatch}
          onDeleteBatch={deleteLiveBatch}
          onReadinessChange={handleLiveReadiness}
        />
      ) : (
        <>
          {canControl ? (
            <Button onClick={() => setCreating((value) => !value)} className="h-10 w-fit gap-2">
              <Plus className="size-4" /> New test batch
            </Button>
          ) : null}
          <SimControls permission="monitoring:compost-control" />

          {creating && canControl ? (
            <CreateBatchForm
              operator={user?.name ?? "Operator"}
              onHand={onHand}
              onDone={(id, remaining) => {
                setCreating(false);
                if (id) setActiveId(id);
                if (remaining !== undefined) setOnHand(remaining);
                else refreshStock();
              }}
            />
          ) : null}

          {active ? <BatchTracker batch={active} clock={s.clock} canControl={canControl} /> : (
            <div className="rounded-xl border border-dashed py-12 text-center text-muted-foreground">
              No batches yet. Create a test batch to get started.
            </div>
          )}

          <section className="rounded-xl border bg-card p-4 sm:p-6">
            <h2 className="mb-4 flex items-center gap-2 text-lg font-medium">
              <History className="size-5" /> Batch history
            </h2>
            <ul className="flex flex-col gap-2 lg:hidden">
              {historyPaged.rows.map((b) => (
                <RecordCard
                  key={b.id}
                  className={b.id === active?.id ? "bg-muted/50" : ""}
                  title={b.id}
                  aside={<StageBadge stage={b.stage} />}
                  fields={[
                    ["Machine", b.machineId ?? "—"],
                    ["Recipe", b.recipe],
                    ["Started", formatSimTime(b.createdAt)],
                    ["Weight", `${b.weight.toFixed(1)} / ${b.initialWeight} kg`],
                    ["Sacks", b.sacks ?? "—"],
                  ]}
                  footer={
                    <ActionButton
                      icon={Eye}
                      label={b.id === active?.id ? "Viewing" : "View"}
                      variant="outline"
                      disabled={b.id === active?.id}
                      onClick={() => setActiveId(b.id)}
                    />
                  }
                />
              ))}
            </ul>
            <div className="hidden lg:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Batch</TableHead>
                    <TableHead>Machine</TableHead>
                    <TableHead>Recipe</TableHead>
                    <TableHead>Started</TableHead>
                    <TableHead>Weight (kg)</TableHead>
                    <TableHead>Stage</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {historyPaged.rows.map((b) => (
                    <TableRow key={b.id} className={b.id === active?.id ? "bg-muted/50" : ""}>
                      <TableCell className="font-medium">{b.id}</TableCell>
                      <TableCell>{b.machineId ?? "—"}</TableCell>
                      <TableCell>{b.recipe}</TableCell>
                      <TableCell className="text-muted-foreground">{formatSimTime(b.createdAt)}</TableCell>
                      <TableCell className="tabular-nums">
                        {b.weight.toFixed(1)} / {b.initialWeight} kg
                        {b.sacks ? <span className="text-muted-foreground"> · {b.sacks} sack{b.sacks === 1 ? "" : "s"}</span> : null}
                      </TableCell>
                      <TableCell><StageBadge stage={b.stage} /></TableCell>
                      <TableCell className="text-right">
                        <ActionButton
                          icon={Eye}
                          label={b.id === active?.id ? "Viewing" : "View"}
                          tone="default"
                          disabled={b.id === active?.id}
                          onClick={() => setActiveId(b.id)}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <TablePager {...historyPaged} />
          </section>
        </>
      )}
    </div>
  );
}

type LiveSensorReading = {
  deviceId: string;
  timestamp: string;
  temperature: number | null;
  moisture: number | null;
  ec: number | null;
  ph: number | null;
  nitrogen: number | null;
  phosphorus: number | null;
  potassium: number | null;
  ammonia: number | null;
};

type CompostReadiness = "ready" | "not-ready" | "unknown";

function compostReadiness(reading: LiveSensorReading | undefined): CompostReadiness {
  if (!reading) return "unknown";
  const metrics = [
    "temperature",
    "moisture",
    "ec",
    "ph",
    "nitrogen",
    "phosphorus",
    "potassium",
    "ammonia",
  ] as const;
  const availableMetrics = metrics.flatMap((metric) => {
    const value = reading[metric];
    return typeof value === "number" && Number.isFinite(value)
      ? [{ metric, value }]
      : [];
  });
  if (availableMetrics.length === 0) return "unknown";
  return availableMetrics.every(({ metric, value }) =>
    metricTone(metric, value) === "optimal"
  ) ? "ready" : "not-ready";
}

type LiveCompostBatch = {
  id: string;
  name: string;
  startedAt: string;
  endedAt: string | null;
};

type LiveBatchesResponse = {
  success: boolean;
  data: LiveCompostBatch[];
  activeBatchId: string | null;
};

type SensorHistoryResponse = {
  success: boolean;
  data: LiveSensorReading[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
};

type DeviceStatusResponse = {
  success: boolean;
  data: {
    deviceId: string;
    status: "online" | "offline";
    lastSeen: string | null;
    ageMs?: number | null;
  };
};

type SensorSortKey = keyof LiveSensorReading;
type SortDirection = "asc" | "desc";
type TimeRange = "24h" | "7d" | "custom";

const localDateInput = (date: Date) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
};

const relativeTime = (timestamp: string | null, now: number) => {
  if (!timestamp) return "No sync recorded";
  const elapsed = Math.max(0, now - new Date(timestamp).getTime());
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
};

function metricTone(metric: SensorSortKey, value: number): "optimal" | "warning" | "critical" {
  if (metric === "temperature") {
    return value > 45 ? "critical" : value > 30 || value < 25 ? "warning" : "optimal";
  }
  if (metric === "moisture") {
    return value < 40 || value > 65 ? "critical" : value > 60 ? "warning" : "optimal";
  }
  if (metric === "ph") {
    return value < 6 || value > 9 ? "critical" : value <= 6.5 ? "optimal" : "warning";
  }
  if (metric === "ec") {
    return value > 3500 ? "critical" : value >= 3000 ? "warning" : "optimal";
  }
  if (metric === "nitrogen") {
    return value < 0.5 ? "critical" : value < 1.5 ? "warning" : "optimal";
  }
  if (metric === "phosphorus") {
    return value < 0.2 ? "critical" : value < 0.6 ? "warning" : "optimal";
  }
  if (metric === "potassium") {
    return value < 0.6 ? "critical" : value < 2 ? "warning" : "optimal";
  }
  if (metric === "ammonia") {
    return value > 200 ? "critical" : value >= 75 ? "warning" : "optimal";
  }
  return "optimal";
}

const metricToneClass = {
  optimal: "text-emerald-500",
  warning: "text-amber-500",
  critical: "text-red-500",
} as const;

const metricHeaderDescriptions: Partial<Record<SensorSortKey, string>> = {
  temperature: "Planting-ready: 25–30°C. 30–45°C is still curing; above 45°C is not ready.",
  moisture: "Planting-ready: 40–60%. Below 40% is too dry; above 65% risks saturation.",
  ec: "Electrical conductivity. Below 3000 µS/cm is suitable for planting; above 3500 risks salinity stress.",
  ph: "Optimal: pH 6.0–6.5. Above 6.5 to 9.0 is a warning; below 6.0 or above 9.0 is critical.",
  nitrogen: "Total nitrogen. Optimal at 1.5% or higher; below 0.5% is critical.",
  phosphorus: "Total phosphorus. Optimal at 0.6% or higher; below 0.2% is critical.",
  potassium: "Total potassium. Optimal at 2.0% or higher; below 0.6% is critical.",
  ammonia: "Mature compost target: below 75 mg/kg. Above 200 mg/kg can indicate ammonia toxicity risk.",
};

function LiveCompostMonitoring({
  paused,
  setPaused,
  batches,
  selectedBatchId,
  setSelectedBatchId,
  batchError,
  canDeleteBatch,
  onCreateBatch,
  onReadinessChange,
  onDeleteBatch,
}: {
  paused: boolean;
  setPaused: (paused: boolean) => void;
  batches: LiveCompostBatch[];
  selectedBatchId: string | null;
  setSelectedBatchId: (id: string | null) => void;
  batchError: string;
  canDeleteBatch: boolean;
  onCreateBatch: (name: string) => Promise<void>;
  onReadinessChange: (batchId: string | null, status: CompostReadiness) => void;
  onDeleteBatch: (id: string) => Promise<void>;
}) {
  const [latestReadings, setLatestReadings] = useState<LiveSensorReading[]>([]);
  const [historyReadings, setHistoryReadings] = useState<LiveSensorReading[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyPage, setHistoryPage] = useState(1);
  const [deviceStatus, setDeviceStatus] = useState<DeviceStatusResponse["data"] | null>(null);
  const [loadingLatest, setLoadingLatest] = useState(true);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [latestError, setLatestError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [countdown, setCountdown] = useState(5);
  const [timeRange, setTimeRange] = useState<TimeRange>("24h");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [deviceFilter, setDeviceFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const rangeDates = useCallback((range = timeRange, from = customStart, to = customEnd) => {
    if (range === "custom") return { startDate: from, endDate: to };
    const end = new Date();
    const start = new Date();
    if (range === "24h") start.setDate(start.getDate() - 1);
    else start.setDate(start.getDate() - 7);
    return { startDate: localDateInput(start), endDate: localDateInput(end) };
  }, [customEnd, customStart, timeRange]);
  const { startDate: rangeStart, endDate: rangeEnd } = rangeDates();
  const orderedBatches = [...batches].sort(
    (left, right) => left.startedAt.localeCompare(right.startedAt),
  );
  const selectedBatchIndex = orderedBatches.findIndex(
    (batch) => batch.id === selectedBatchId,
  );
  const selectedBatch = selectedBatchIndex >= 0
    ? orderedBatches[selectedBatchIndex]
    : null;
  const batchStart = selectedBatch
    ? new Date(selectedBatch.startedAt).getTime()
    : -Infinity;
  const batchEnd = selectedBatch?.endedAt
    ? new Date(selectedBatch.endedAt).getTime()
    : Infinity;
  const isInSelectedBatch = useCallback((timestamp: string) => {
    const time = new Date(timestamp).getTime();
    return time >= batchStart && time < batchEnd;
  }, [batchEnd, batchStart]);

  const isInTimeRange = useCallback((timestamp: string) => {
    const time = new Date(timestamp).getTime();
    const current = now;
    if (timeRange === "24h") return time >= current - 24 * 60 * 60 * 1000 && time <= current;
    if (timeRange === "7d") return time >= current - 7 * 24 * 60 * 60 * 1000 && time <= current;
    const from = customStart ? new Date(`${customStart}T00:00:00`).getTime() : -Infinity;
    const to = customEnd ? new Date(`${customEnd}T23:59:59.999`).getTime() : Infinity;
    return time >= from && time <= to;
  }, [customEnd, customStart, now, timeRange]);

  const refreshLatest = useCallback(async () => {
    if (batches.length === 0 || !selectedBatch) {
      setLatestReadings([]);
      setLoadingLatest(false);
      return;
    }
    try {
      const { startDate, endDate } = rangeDates();
      const batchStartDate = selectedBatch
        ? localDateInput(new Date(batchStart))
        : "";
      const batchEndDate = selectedBatch?.endedAt
        ? localDateInput(new Date(batchEnd - 1))
        : "";
      const effectiveStart = startDate && batchStartDate
        ? startDate > batchStartDate ? startDate : batchStartDate
        : startDate || batchStartDate;
      const effectiveEnd = endDate && batchEndDate
        ? endDate < batchEndDate ? endDate : batchEndDate
        : endDate || batchEndDate;
      const params = new URLSearchParams({ page: "1" });
      if (effectiveStart) params.set("startDate", effectiveStart);
      if (effectiveEnd) params.set("endDate", effectiveEnd);
      params.set("batchId", selectedBatch.id);
      const response = await api<SensorHistoryResponse>(`/sensor-data/history?${params.toString()}`);
      const readings = [...response.data];
      let page = 1;
      while (
        page < response.pagination.totalPages &&
        readings.filter(
          (reading) => isInTimeRange(reading.timestamp) && isInSelectedBatch(reading.timestamp),
        ).length < 10
      ) {
        page += 1;
        params.set("page", String(page));
        const nextPage = await api<SensorHistoryResponse>(`/sensor-data/history?${params.toString()}`);
        readings.push(...nextPage.data);
      }
      setLatestReadings(readings.filter(
        (reading) => isInTimeRange(reading.timestamp) && isInSelectedBatch(reading.timestamp),
      ).slice(0, 10));
      setLatestError("");
    } catch (err) {
      setLatestError(errorMessage(err));
    } finally {
      setLoadingLatest(false);
    }
  }, [batchEnd, batchStart, batches.length, isInSelectedBatch, isInTimeRange, rangeDates, selectedBatch]);

  const refreshStatus = useCallback(async () => {
    try {
      const response = await api<DeviceStatusResponse>("/device/status");
      setDeviceStatus(response.data);
    } catch {
      setDeviceStatus(null);
    }
  }, []);

  const refreshHistory = useCallback(async (page: number) => {
    if (batches.length === 0 || !selectedBatch) {
      setHistoryReadings([]);
      setHistoryTotal(0);
      setLoadingHistory(false);
      onReadinessChange(selectedBatchId, "unknown");
      return;
    }
    try {
      const params = new URLSearchParams({ page: String(page) });
      params.set("batchId", selectedBatch.id);
      const response = await api<SensorHistoryResponse>(`/sensor-data/history?${params.toString()}`);
      setHistoryReadings(response.data);
      setHistoryTotal(response.pagination.total);
      onReadinessChange(selectedBatch.id, compostReadiness(response.data[0]));
      setHistoryError("");
    } catch (err) {
      setHistoryError(errorMessage(err));
    } finally {
      setLoadingHistory(false);
    }
  }, [onReadinessChange, batches.length, selectedBatch, selectedBatchId]);

  useEffect(() => {
    void refreshLatest();
    void refreshStatus();
  }, [refreshLatest, refreshStatus]);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshLatest();
        void refreshStatus();
        void refreshHistory(historyPage);
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [historyPage, paused, refreshHistory, refreshLatest, refreshStatus]);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        setCountdown((value) => value <= 1 ? 5 : value - 1);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [paused]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    void refreshHistory(historyPage);
  }, [historyPage, refreshHistory]);

  useEffect(() => {
    setHistoryPage(1);
    setLoadingHistory(true);
    void refreshLatest();
    void refreshHistory(1);
  }, [refreshHistory, refreshLatest, selectedBatchId]);

  const historyPages = Math.max(1, Math.ceil(historyTotal / 10));
  const matchesFilters = (reading: LiveSensorReading) =>
    (deviceFilter === "all" || reading.deviceId === deviceFilter) &&
    (!search.trim() || Object.values(reading).some((value) => String(value ?? "").toLowerCase().includes(search.trim().toLowerCase())));
  const visibleLatest = latestReadings.filter(matchesFilters);
  const visibleHistory = historyReadings.filter(matchesFilters);
  const deviceOptions = [...new Set([
    deviceStatus?.deviceId ?? "ESP32-001",
    ...latestReadings.map((reading) => reading.deviceId),
    ...historyReadings.map((reading) => reading.deviceId),
  ])];

  const exportCsv = async () => {
    if (!selectedBatch) {
      setLatestError("Create or select a live batch before exporting readings.");
      return;
    }
    try {
      const params = new URLSearchParams({ page: "1" });
      if (rangeStart) params.set("startDate", rangeStart);
      if (rangeEnd) params.set("endDate", rangeEnd);
      params.set("batchId", selectedBatch.id);
      const firstPage = await api<SensorHistoryResponse>(`/sensor-data/history?${params.toString()}`);
      const rows = [...firstPage.data];
      for (let page = 2; page <= firstPage.pagination.totalPages; page += 1) {
        params.set("page", String(page));
        const nextPage = await api<SensorHistoryResponse>(`/sensor-data/history?${params.toString()}`);
        rows.push(...nextPage.data);
      }
      const filtered = rows.filter(
        (reading) =>
          isInTimeRange(reading.timestamp) &&
          isInSelectedBatch(reading.timestamp) &&
          matchesFilters(reading),
      );
      const headers = ["Time", "Device", "Temperature (°C)", "Moisture (%)", "EC (µS/cm)", "pH", "N (%)", "P (%)", "K (%)", "Ammonia (ppm)"];
      const csv = [headers, ...filtered.map((reading) => [
        reading.timestamp, reading.deviceId, reading.temperature, reading.moisture,
        reading.ec, reading.ph, reading.nitrogen, reading.phosphorus, reading.potassium, reading.ammonia,
      ])].map((row) => row.map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `compost-readings-${rangeStart || "all"}-to-${rangeEnd || "all"}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setLatestError(`Could not export readings: ${errorMessage(err)}`);
    }
  };

  const updateTimeRange = (range: TimeRange) => {
    setTimeRange(range);
    if (range !== "custom") {
      const dates = rangeDates(range);
      setCustomStart(dates.startDate);
      setCustomEnd(dates.endDate);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <TargetPlantingThresholds />
      <LiveBatchControls
        batches={orderedBatches}
        selectedBatchId={selectedBatchId}
        batchError={batchError}
        canDeleteBatch={canDeleteBatch}
        onSelect={setSelectedBatchId}
        onDelete={onDeleteBatch}
        onCreate={async (name) => {
          await onCreateBatch(name);
          setHistoryPage(1);
          setLoadingHistory(true);
        }}
      />
      <SensorReadingsTable
        title="Latest ESP32 readings"
        description="Latest database readings for ESP32-001. Auto-refreshes every 5 seconds while live monitoring is active."
        readings={visibleLatest}
        loading={loadingLatest}
        error={latestError}
        status={deviceStatus?.status ?? null}
        lastSeen={deviceStatus?.lastSeen ?? null}
        now={now}
        emptyMessage="No data yet. Waiting for ESP32-001..."
        controls={{
          timeRange, setTimeRange: updateTimeRange,
          startDate: customStart, endDate: customEnd,
          setStartDate: (value) => { setLoadingHistory(true); setCustomStart(value); setHistoryPage(1); },
          setEndDate: (value) => { setLoadingHistory(true); setCustomEnd(value); setHistoryPage(1); },
          device: deviceFilter, setDevice: setDeviceFilter, devices: deviceOptions,
          search, setSearch,
          paused, setPaused, countdown, onExport: () => void exportCsv(),
        }}
        sortEnabled
      />

      <SensorReadingsTable
        title="Reading history"
        description={selectedBatch
          ? `${historyTotal.toLocaleString()} sensor readings recorded during ${selectedBatch.name}.`
          : "Start a live batch to collect sensor readings."}
        readings={visibleHistory}
        loading={loadingHistory}
        error={historyError}
        status={deviceStatus?.status ?? null}
        lastSeen={deviceStatus?.lastSeen ?? null}
        now={now}
        pager={{
          rows: visibleHistory,
          page: historyPage,
          pages: historyPages,
          total: historyTotal,
          size: 10,
          setPage: setHistoryPage,
        }}
        emptyMessage="No saved readings match this time range."
        sortEnabled
      />
    </div>
  );
}

function TargetPlantingThresholds() {
  const thresholds = [
    {
      label: "Temp (°C)",
      bands: [
        { tone: "optimal", range: "25–30°C", meaning: "Optimal / cured" },
        { tone: "warning", range: "30–45°C", meaning: "Curing" },
        { tone: "critical", range: ">45°C", meaning: "Not ready" },
      ],
    },
    {
      label: "Moisture (%)",
      bands: [
        { tone: "optimal", range: "40–60%", meaning: "Optimal" },
        { tone: "warning", range: "60–65%", meaning: "Slightly high" },
        { tone: "critical", range: ">65% or <40%", meaning: "Critical" },
      ],
    },
    {
      label: "EC (µS/cm)",
      bands: [
        { tone: "optimal", range: "<3,000", meaning: "Safe for seedlings" },
        { tone: "warning", range: "3,000–3,500", meaning: "Adult plants only" },
        { tone: "critical", range: ">3,500", meaning: "Salinity risk" },
      ],
    },
    {
      label: "pH",
      bands: [
        { tone: "optimal", range: "6.0–6.5", meaning: "Optimal" },
        { tone: "warning", range: ">6.5–9.0", meaning: "Warning" },
        { tone: "critical", range: "<6.0 or >9.0", meaning: "Critical" },
      ],
    },
    {
      label: "N (%)",
      bands: [
        { tone: "optimal", range: "≥1.5%", meaning: "High value" },
        { tone: "warning", range: "0.5–1.5%", meaning: "Moderate" },
        { tone: "critical", range: "<0.5%", meaning: "Low" },
      ],
    },
    {
      label: "P (%)",
      bands: [
        { tone: "optimal", range: "≥0.6%", meaning: "High value" },
        { tone: "warning", range: "0.2–0.6%", meaning: "Moderate" },
        { tone: "critical", range: "<0.2%", meaning: "Low" },
      ],
    },
    {
      label: "K (%)",
      bands: [
        { tone: "optimal", range: "≥2.0%", meaning: "High value" },
        { tone: "warning", range: "0.6–2.0%", meaning: "Moderate" },
        { tone: "critical", range: "<0.6%", meaning: "Low" },
      ],
    },
    {
      label: "Ammonia (ppm)",
      bands: [
        { tone: "optimal", range: "<75 mg/kg", meaning: "Mature / low risk" },
        { tone: "warning", range: "75–200 mg/kg", meaning: "Warning" },
        { tone: "critical", range: ">200 mg/kg", meaning: "Immature / toxicity risk" },
      ],
    },
  ] as const;
  const toneStyles = {
    optimal: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    warning: "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300",
    critical: "border-red-500/25 bg-red-500/10 text-red-700 dark:text-red-300",
  } as const;
  const legend = [
    { tone: "optimal", label: "Optimal / ready" },
    { tone: "warning", label: "Curing / warning" },
    { tone: "critical", label: "Critical / not ready" },
  ] as const;

  return (
    <section aria-labelledby="planting-thresholds-title" className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="planting-thresholds-title" className="text-base font-semibold">
            Target Planting Thresholds
          </h2>
          <p className="mt-1 text-sm text-foreground/75">
            Reference ranges for assessing compost maturity and planting readiness.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2" aria-label="Threshold color legend">
          {legend.map(({ tone, label }) => (
            <span key={tone} className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium", toneStyles[tone])}>
              <span className={cn("size-2 rounded-full", tone === "optimal" ? "bg-emerald-500" : tone === "warning" ? "bg-amber-500" : "bg-red-500")} />
              {label}
            </span>
          ))}
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {thresholds.map((threshold) => (
          <div key={threshold.label} className="rounded-lg border bg-background/50 p-3">
            <h3 className="mb-2 text-sm font-semibold">{threshold.label}</h3>
            <div className="flex flex-col gap-1.5">
              {threshold.bands.map((band) => (
                <div key={`${band.tone}-${band.range}`} className={cn("flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 rounded-md border px-2 py-1 text-xs", toneStyles[band.tone])}>
                  <span className="font-semibold tabular-nums">{band.range}</span>
                  <span className="text-right">{band.meaning}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger
            type="button"
            className="mt-3 rounded-sm text-xs text-foreground/70 underline decoration-dotted underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            About these colors
          </TooltipTrigger>
          <TooltipContent>
            Green indicates the target planting range, amber indicates curing or caution, and red indicates a critical value or not ready for planting.
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </section>
  );
}

function LiveBatchControls({
  batches,
  selectedBatchId,
  batchError,
  canDeleteBatch,
  onSelect,
  onCreate,
  onDelete,
}: {
  batches: LiveCompostBatch[];
  selectedBatchId: string | null;
  batchError: string;
  canDeleteBatch: boolean;
  onSelect: (id: string | null) => void;
  onCreate: (name: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    setActionError("");
    try {
      await onCreate(trimmed);
      setName("");
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="grid gap-4 rounded-xl border bg-card p-4 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,auto)] lg:items-center">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold">Live monitoring batches</h2>
        <p className="mt-1 text-xs text-foreground/75">
          Live batches are shared across users. The first batch is created as CURING-TESTING-A, and existing unassigned readings are added to batch history.
        </p>
        {batchError || actionError ? (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {actionError || batchError}
          </p>
        ) : null}
        <div className="mt-2 flex max-w-sm items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1 text-xs font-medium text-foreground">
            Display live batch
            <select
              value={selectedBatchId ?? ""}
              onChange={(event) => onSelect(event.target.value || null)}
              className="h-9 min-w-0 rounded-md border bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {batches.length === 0 ? <option value="" disabled>No live batches yet</option> : null}
              {batches.map((batch) => (
                <option key={batch.id} value={batch.id}>
                  {batch.name} · {new Date(batch.startedAt).toLocaleString()}
                </option>
              ))}
            </select>
          </label>
          {canDeleteBatch ? <Button
            type="button"
            variant="outline"
            className="h-9 gap-2 border-red-500/30 text-red-600 hover:bg-red-500/10 hover:text-red-700 dark:text-red-400"
            disabled={!selectedBatchId || saving}
            onClick={() => {
              const selected = batches.find((batch) => batch.id === selectedBatchId);
              if (!selected) return;
              confirm({
                title: "Delete live batch?",
                description: `Delete "${selected.name}"? This removes the shared batch record. Sensor readings already recorded will remain in history.`,
                confirmLabel: "Delete batch",
                variant: "destructive",
                onConfirm: async () => {
                  setSaving(true);
                  setActionError("");
                  try {
                    await onDelete(selected.id);
                  } catch (error) {
                    setActionError(errorMessage(error));
                  } finally {
                    setSaving(false);
                  }
                },
              });
            }}
          >
            <Trash2 className="size-4" />
            Delete batch
          </Button> : null}
        </div>
      </div>
      <form onSubmit={submit} className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end lg:self-end">
        <label className="grid min-w-0 gap-1 text-xs font-medium text-foreground">
          New live batch name
          <input
            required
            maxLength={60}
            value={name}
            disabled={saving}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Compost Batch 04"
            className="h-9 w-full min-w-0 rounded-md border bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <Button type="submit" disabled={saving} className="h-9 gap-2 whitespace-nowrap">
          <Plus className="size-4" /> Start live batch
        </Button>
      </form>
    </section>
  );
}

function SensorReadingsTable({
  title,
  description,
  readings,
  loading,
  error,
  status,
  lastSeen,
  now,
  pager,
  emptyMessage = "No data yet. Waiting for ESP32-001...",
  controls,
  sortEnabled = false,
}: {
  title: string;
  description: string;
  readings: LiveSensorReading[];
  loading: boolean;
  error: string;
  status?: "online" | "offline" | null;
  lastSeen?: string | null;
  now: number;
  pager?: {
    rows: LiveSensorReading[];
    page: number;
    pages: number;
    total: number;
    size: number;
    setPage: Dispatch<SetStateAction<number>>;
  };
  emptyMessage?: string;
  controls?: {
    timeRange: TimeRange;
    setTimeRange: (value: TimeRange) => void;
    startDate: string;
    endDate: string;
    setStartDate: (value: string) => void;
    setEndDate: (value: string) => void;
    device: string;
    setDevice: (value: string) => void;
    devices: string[];
    search: string;
    setSearch: (value: string) => void;
    paused: boolean;
    setPaused: (value: boolean) => void;
    countdown: number;
    onExport: () => void;
  };
  sortEnabled?: boolean;
}) {
  const [sortKey, setSortKey] = useState<SensorSortKey>("timestamp");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const stale = status === "offline";
  const sortedReadings = [...readings].sort((a, b) => {
    const left = a[sortKey];
    const right = b[sortKey];
    const comparison = typeof left === "number" && typeof right === "number"
      ? left - right
      : String(left ?? "").localeCompare(String(right ?? ""));
    return sortDirection === "asc" ? comparison : -comparison;
  });
  const toggleSort = (key: SensorSortKey) => {
    if (sortKey === key) setSortDirection((direction) => direction === "asc" ? "desc" : "asc");
    else {
      setSortKey(key);
      setSortDirection(key === "timestamp" ? "desc" : "asc");
    }
  };
  const sortHeader = (key: SensorSortKey, label: ReactNode) => (
    <TableHead className="text-left">
      <button
        type="button"
        onClick={() => toggleSort(key)}
        aria-label={`Sort by ${String(key)}`}
        className={cn(
          "inline-flex items-center gap-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        )}
      >
        {label}
        {sortKey === key ? sortDirection === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" /> : null}
      </button>
    </TableHead>
  );
  const metricCell = (key: SensorSortKey, value: number | null, digits = 1) => (
    <TableCell className={cn("text-left tabular-nums", value === null ? "text-foreground/65" : metricToneClass[metricTone(key, value)])}>
      {value === null || !Number.isFinite(value)
        ? <MissingReading offline={stale} />
        : Number.isInteger(value) || digits === 0 ? value.toLocaleString() : value.toFixed(digits)}
    </TableCell>
  );
  const headerWithHelp = (key: SensorSortKey, label: string) => {
    const content = metricHeaderDescriptions[key];
    return (
      <span className="inline-flex items-center gap-1">
        {label}
        {content ? (
          <Tooltip>
            <TooltipTrigger
              type="button"
              aria-label={`${label} planting-ready threshold`}
              className="rounded-full text-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Info className="size-3.5" />
            </TooltipTrigger>
            <TooltipContent>{content}</TooltipContent>
          </Tooltip>
        ) : null}
      </span>
    );
  };

  return (
    <TooltipProvider>
      <section className="rounded-xl border bg-card p-4 sm:p-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-medium">
              {pager ? <History className="size-5" /> : <Activity className="size-5" />} {title}
            </h2>
            <p className="mt-1 text-sm text-foreground/75">{description}</p>
          </div>
          {status !== undefined ? (
            <span
              title={`ESP32-001 last ping: ${lastSeen ? new Date(lastSeen).toLocaleString() : "not received"}; signal strength and battery level are not reported by this device.`}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
                status === "online" ? "bg-success/10 text-success" : status === "offline" ? "bg-amber-500/15 text-amber-700 dark:text-amber-400" : "bg-muted text-foreground/75",
              )}
            >
              {status === "online" ? <Wifi className="size-3.5" /> : status === "offline" ? <WifiOff className="size-3.5" /> : <AlertCircle className="size-3.5" />}
              ESP32-001 · {status ?? "Status unavailable"}
              <span className="ml-1 inline-flex items-center gap-1" title="Signal strength and battery level are not reported by this device.">
                <Signal className="size-3.5 opacity-60" aria-hidden="true" />
                <Battery className="size-3.5 opacity-60" aria-hidden="true" />
                <span className="sr-only">Signal and battery telemetry unavailable</span>
              </span>
            </span>
          ) : null}
        </div>

        {stale && !pager ? (
          <div role="status" className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
            <AlertCircle className="size-4 shrink-0" />
            <strong>Sensor is offline; displayed readings may be stale.</strong>
            <span>Last synced {relativeTime(lastSeen ?? null, now)}.</span>
          </div>
        ) : null}

        {controls ? (
          <div className="mb-4 flex flex-wrap items-end gap-3 rounded-lg bg-muted/40 p-3">
            <label className="grid gap-1 text-xs font-medium text-foreground/80">
              Time range
              <select
                value={controls.timeRange}
                onChange={(event) => controls.setTimeRange(event.target.value as TimeRange)}
                className="h-9 rounded-md border bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="24h">Last 24h</option>
                <option value="7d">Last 7d</option>
                <option value="custom">Custom</option>
              </select>
            </label>
            {controls.timeRange === "custom" ? (
              <>
                <label className="grid gap-1 text-xs font-medium text-foreground/80">
                  From
                  <input type="date" value={controls.startDate} max={controls.endDate || undefined} onChange={(event) => controls.setStartDate(event.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                </label>
                <label className="grid gap-1 text-xs font-medium text-foreground/80">
                  To
                  <input type="date" value={controls.endDate} min={controls.startDate || undefined} onChange={(event) => controls.setEndDate(event.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                </label>
              </>
            ) : null}
            <label className="grid gap-1 text-xs font-medium text-foreground/80">
              Device
              <select
                value={controls.device}
                onChange={(event) => controls.setDevice(event.target.value)}
                className="h-9 rounded-md border bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="all">All devices</option>
                {controls.devices.map((device) => <option key={device} value={device}>{device}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-xs font-medium text-foreground/80">
              Search readings
              <span className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-foreground/60" />
                <input
                  type="search"
                  value={controls.search}
                  onChange={(event) => controls.setSearch(event.target.value)}
                  placeholder="Search values or device"
                  className="h-9 w-48 rounded-md border bg-background py-1 pl-8 pr-8 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                {controls.search ? (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => controls.setSearch("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm text-foreground/65 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-4" />
                  </button>
                ) : null}
              </span>
            </label>
            <Button type="button" variant="outline" className="h-9 gap-2" onClick={controls.onExport}>
              <Download className="size-4" /> Export CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-9 gap-2"
              onClick={() => {
                controls.setPaused(!controls.paused);
              }}
              aria-label={controls.paused ? "Resume live monitoring" : "Pause live monitoring"}
            >
              {controls.paused ? <Play className="size-4" /> : <Pause className="size-4" />}
              {controls.paused ? "Resume" : "Pause"}
            </Button>
            <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-foreground/75" role="status" aria-live="polite">
              <RefreshCw className={cn("size-3.5", !controls.paused && "animate-spin")} />
              {controls.paused ? "Paused" : `Refresh in ${controls.countdown}s`}
            </span>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="mb-4 flex items-center gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
            <AlertCircle className="size-4 shrink-0" /> {error}
          </p>
        ) : null}

        {loading && readings.length === 0 ? (
          <div className="grid gap-2" aria-label="Loading readings" aria-busy="true">
            {[0, 1, 2].map((row) => (
              <div key={row} className="h-10 animate-pulse rounded-md bg-muted" />
            ))}
          </div>
        ) : sortedReadings.length > 0 ? (
          <div className="max-h-[440px] overflow-auto rounded-md border">
            <Table className="min-w-[980px]">
              <TableHeader className="sticky top-0 z-10 bg-card shadow-sm">
                <TableRow className="hover:bg-card">
                  {sortEnabled ? sortHeader("timestamp", "Time") : <TableHead>Time</TableHead>}
                  {sortEnabled ? sortHeader("deviceId", "Device") : <TableHead>Device</TableHead>}
                  {sortEnabled ? sortHeader("temperature", headerWithHelp("temperature", "Temp (°C)")) : <TableHead>{headerWithHelp("temperature", "Temp (°C)")}</TableHead>}
                  {sortEnabled ? sortHeader("moisture", headerWithHelp("moisture", "Moisture (%)")) : <TableHead>{headerWithHelp("moisture", "Moisture (%)")}</TableHead>}
                  {sortEnabled ? sortHeader("ec", headerWithHelp("ec", "EC (µS/cm)")) : <TableHead>{headerWithHelp("ec", "EC (µS/cm)")}</TableHead>}
                  {sortEnabled ? sortHeader("ph", headerWithHelp("ph", "pH")) : <TableHead>{headerWithHelp("ph", "pH")}</TableHead>}
                  {sortEnabled ? sortHeader("nitrogen", headerWithHelp("nitrogen", "N (%)")) : <TableHead>{headerWithHelp("nitrogen", "N (%)")}</TableHead>}
                  {sortEnabled ? sortHeader("phosphorus", headerWithHelp("phosphorus", "P (%)")) : <TableHead>{headerWithHelp("phosphorus", "P (%)")}</TableHead>}
                  {sortEnabled ? sortHeader("potassium", headerWithHelp("potassium", "K (%)")) : <TableHead>{headerWithHelp("potassium", "K (%)")}</TableHead>}
                  {sortEnabled ? sortHeader("ammonia", headerWithHelp("ammonia", "Ammonia (ppm)")) : <TableHead>{headerWithHelp("ammonia", "Ammonia (ppm)")}</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedReadings.map((reading) => (
                  <TableRow key={`${reading.deviceId}-${reading.timestamp}`} className="focus-within:bg-muted/50 hover:bg-muted/60">
                    <TableCell className="whitespace-nowrap text-left text-foreground/75 tabular-nums">{new Date(reading.timestamp).toLocaleString()}</TableCell>
                    <TableCell className="font-medium">{reading.deviceId}</TableCell>
                    {metricCell("temperature", reading.temperature)}
                    {metricCell("moisture", reading.moisture)}
                    {metricCell("ec", reading.ec, 0)}
                    {metricCell("ph", reading.ph)}
                    {metricCell("nitrogen", reading.nitrogen)}
                    {metricCell("phosphorus", reading.phosphorus)}
                    {metricCell("potassium", reading.potassium)}
                    {metricCell("ammonia", reading.ammonia, 0)}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <p className="rounded-lg border border-dashed py-8 text-center text-sm text-foreground/75">{emptyMessage}</p>
        )}
        {pager ? <TablePager {...pager} rows={sortedReadings} /> : null}
      </section>
    </TooltipProvider>
  );
}

function MissingReading({ offline }: { offline: boolean }) {
  const reason = offline ? "Sensor not connected; no current value is available." : "This measurement was not calibrated or was not included in the reading.";
  return (
    <Tooltip>
      <TooltipTrigger
        type="button"
        aria-label={`Reading unavailable: ${reason}`}
        className="rounded px-1 text-foreground/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        —
      </TooltipTrigger>
      <TooltipContent>{reason}</TooltipContent>
    </Tooltip>
  );
}

function CreateBatchForm({
  operator,
  onHand,
  onDone,
}: {
  operator: string;
  onHand: number | null;
  onDone: (id?: string, remaining?: number) => void;
}) {
  const s = useSimulation();
  const canProcess = useCan("inventory:process"); // the server enforces the same rule
  const free = s.machines.filter((m) => !m.batchId);
  const [recipe, setRecipe] = useState(mockRecipeVersions[0]);
  const [kgText, setKgText] = useState(String(KG_PER_SACK));
  const [machineId, setMachineId] = useState(free[0]?.id ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const kg = Number(kgText);
  const validKg = Number.isFinite(kg) && kg > 0;
  const sacks = validKg ? sacksForKg(kg) : 0;
  const maxKg = (onHand ?? 0) * KG_PER_SACK;
  const tooMany = onHand !== null && sacks > onHand;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!validKg) return setError("Enter the raw-hair weight in kg.");
    if (tooMany) return setError(`Only ${onHand} sack${onHand === 1 ? "" : "s"} (${maxKg} kg) on hand.`);
    if (!sim.machineFree(machineId)) return setError("That test machine is busy. Pick another one.");
    setError("");
    setBusy(true);
    try {
      const id = sim.nextBatchId();
      // Deduct from the real inventory first; only start the batch if that succeeds.
      const { onHand: remaining } = await inventoryApi.consume(sacks, id, `Simulation test batch on ${machineId}: ${kg} kg`);
      sim.createBatch({ machineId, kg, recipe: recipe.split(" ")[0], operator });
      showResult({
        type: "created",
        title: `Batch ${id} started with ${kg} kg (${sacks} sack${sacks === 1 ? "" : "s"} taken from inventory)`,
      });
      onDone(id, remaining);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-6 shadow-sm animate-in fade-in slide-in-from-top-4">
      <h2 className="mb-1 text-lg font-medium">Start a test batch</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Takes raw-hair sacks out of the real inventory and loads them into a free test machine.
      </p>
      {!canProcess ? (
        <p className="rounded-lg bg-secondary px-3 py-2 text-sm text-muted-foreground">
          Only an admin or operator can take sacks from inventory to start a batch.
        </p>
      ) : free.length === 0 ? (
        <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">
          Both test machines are busy. Finish a batch (or use “Next stage”) to free one.
        </p>
      ) : onHand === null ? (
        <ListSkeleton rows={1} />
      ) : onHand < 1 ? (
        <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">
          No raw hair on hand. Deliver collected pickups to add sacks to inventory.
        </p>
      ) : (
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-3">
          {error ? <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive sm:col-span-3">{error}</p> : null}
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Recipe version
            <select className={fieldClass} value={recipe} onChange={(e) => setRecipe(e.target.value)}>
              {mockRecipeVersions.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Raw hair (kg)
            <input
              type="number"
              required
              min={1}
              max={maxKg}
              step={0.1}
              className={cn(fieldClass, tooMany && "ring-2 ring-destructive/40")}
              value={kgText}
              onChange={(e) => setKgText(e.target.value)}
            />
            <span className={cn("text-xs font-normal", tooMany ? "text-destructive" : "text-muted-foreground")}>
              {validKg ? `Deducts ${sacks} sack${sacks === 1 ? "" : "s"} · ` : ""}{onHand} on hand ({maxKg} kg, {KG_PER_SACK} kg/sack)
            </span>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Test machine
            <select className={fieldClass} value={machineId} onChange={(e) => setMachineId(e.target.value)}>
              {free.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap justify-end gap-2 sm:col-span-3">
            <Button type="button" variant="outline" onClick={() => onDone()} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || tooMany || !validKg}>
              {busy ? "Starting…" : validKg ? `Start batch with ${kg} kg` : "Start batch"}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

function BatchTracker({ batch, clock, canControl }: { batch: SimBatch; clock: number; canControl: boolean }) {
  const s = useSimulation();
  const { user } = useAuth();
  const stageIndex = STAGES.indexOf(batch.stage);
  const done = batch.stage === "completed";
  const progress = stageProgress(batch, clock);
  const left = done ? 0 : Math.max(0, STAGE_DURATION[batch.stage] - batch.stageElapsed) * 1000;
  const machine = s.machines.find((m) => m.id === batch.machineId);
  const activity = batchActivity(batch, machine);
  const stopped = isStoppedStage(batch.stage);
  const logsPaged = usePaged(batch.logs); // 10 rows per page
  const lossPct = ((batch.initialWeight - batch.weight) / batch.initialWeight) * 100;
  const moistureTone = batch.moisture < 40 ? "text-amber-600 dark:text-amber-400" : batch.moisture > 70 ? "text-info" : "";

  return (
    <section className="flex min-w-0 flex-col gap-6 rounded-xl border bg-card p-4 sm:gap-8 sm:p-6">
      <div className="flex flex-col gap-4 border-b pb-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-1">
          <h2 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
            {batch.id} <StageBadge stage={batch.stage} />
          </h2>
          <p className="text-sm text-muted-foreground">
            Operator: {batch.operator} · Machine:{" "}
            {machine ? (
              <DashboardLink href="/machine" className="font-medium text-primary hover:underline">
                {machine.name} ({machine.motor})
              </DashboardLink>
            ) : (
              "released"
            )}
          </p>
          {!done ? (
            <p className="text-xs text-muted-foreground">
              {activity === "waiting-machine"
                ? "Preparation is done. Composting starts as soon as the machine is started."
                : activity === "paused"
                  ? `${Math.round(progress * 100)}% through ${batch.stage}. Paused: ${batch.stage} only advances while the machine is running.`
                  : activity === "sampling-stop"
                    ? `${Math.round(progress * 100)}% through ${batch.stage}. The machine is stopped for sampling.`
                    : `${Math.round(progress * 100)}% through ${batch.stage} · next stage in ${formatDuration(left)} (sim time)`}
            </p>
          ) : null}
        </div>
        <div className="grid grid-cols-3 gap-3 lg:gap-6 lg:text-right">
          <Reading icon={<Thermometer />} label="Core temp" value={`${batch.temp.toFixed(1)}°C`} />
          <Reading icon={<Scale />} label="Weight" value={`${batch.weight.toFixed(1)} kg`} note={`−${lossPct.toFixed(1)}%`} />
          <Reading icon={<Droplets />} label="Moisture" value={`${batch.moisture.toFixed(1)}%`} valueClass={moistureTone} note={batch.moisture < 40 ? "Too dry" : batch.moisture > 70 ? "Too wet" : "OK"} />
        </div>
      </div>

      {/* STAGE TIMELINE */}
      <div className="@container">
      <div className="relative flex justify-between">
        <div className="absolute top-3 right-3 left-3 h-1 -translate-y-1/2 rounded-full bg-secondary" />
        <div
          className="absolute top-3 left-3 h-1 -translate-y-1/2 rounded-full bg-primary transition-all duration-700"
          style={{ width: `calc((100% - 1.5rem) * ${(stageIndex + (done ? 0 : progress)) / (STAGES.length - 1)})` }}
        />
        {STAGES.map((stage, i) => {
          const complete = i < stageIndex || done;
          const current = i === stageIndex && !done;
          return (
            <div key={stage} className="relative flex flex-col items-center gap-2">
              <div
                className={cn(
                  "flex size-6 items-center justify-center rounded-full border-2 bg-card",
                  complete && "border-primary bg-primary text-primary-foreground",
                  current && "border-primary ring-4 ring-primary/20",
                  !complete && !current && "border-muted",
                )}
              >
                {complete ? <CheckCircle2 className="size-4" /> : current ? <span className="size-2 animate-pulse rounded-full bg-primary" /> : null}
              </div>
              <span className={cn("sr-only text-xs font-medium capitalize @xl:not-sr-only", current ? "text-primary" : "text-muted-foreground")}>{stage}</span>
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-center text-sm font-medium text-primary @xl:hidden" aria-hidden>
        {done ? "All stages completed" : `Stage ${stageIndex + 1} of ${STAGES.length}: `}
        {done ? null : <span className="capitalize">{batch.stage}</span>}
      </p>
      </div>

      {/* ACTIONS (admins and operators; Staff only monitor) */}
      {!done && !canControl ? (
        <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
          View only: adding water, mixing and moving stages are for admins and operators.
        </p>
      ) : null}
      {!done && canControl ? (
        <div className="grid gap-2 sm:flex sm:flex-wrap sm:items-center">
          <ActionButton
            icon={Droplets}
            label="Add water (+5%)"
            variant="outline"
            onClick={() => {
              sim.addWater(batch.id, 5);
              showResult({ type: "success", title: "Water added" });
            }}
          />
          <ActionButton
            icon={Blend}
            label="Turn / mix"
            variant="outline"
            disabled={!machine || !!machine.fault || machine.lidOpen || machine.motor === "mixing" || stopped}
            title={
              stopped
                ? "The machine is stopped from sampling onward"
                : !machine
                  ? "No machine is loaded"
                  : machine.fault
                    ? "Clear the machine fault first"
                    : machine.lidOpen
                      ? "Close the lid first"
                      : machine.motor === "mixing"
                        ? "Already mixing"
                        : "Run a 30-minute mixing cycle"
            }
            onClick={() => {
              try {
                sim.mix(machine!.id, user?.name ?? "Operator");
                showResult({ type: "success", title: "Mixing cycle started" });
              } catch (err) {
                showResult({ type: "error", title: "Can't mix", message: errorMessage(err) });
              }
            }}
          />
          <ActionButton
            icon={SkipForward}
            label="Next stage (test)"
            variant="outline"
            tone="muted"
            title={
              batch.stage === "preparation" && !motorOn(machine)
                ? "Start the machine first: composting only begins while the motor is running"
                : "Testing shortcut: skip to the next stage now"
            }
            onClick={() => {
              try {
                sim.advanceStage(batch.id);
              } catch (err) {
                showResult({ type: "warning", title: "Can't move to the next stage", message: errorMessage(err) });
              }
            }}
          />
          {!machine ? null : (
            <span className="text-xs text-muted-foreground">
              Machine {machine.id} is {machine.motor === "stopped" ? "stopped" : machine.motor}
              {stopped ? " (stops at sampling)" : ""}.
            </span>
          )}
        </div>
      ) : null}

      {/* LOGS */}
      <div>
        <h3 className="mb-3 flex items-center gap-2 font-medium">
          <Activity className="size-4" /> Environmental logs
        </h3>
        <div className="overflow-x-auto">
          <Table className="min-w-[1100px]">
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>Event</TableHead>
                <TableHead>Temp (°C)</TableHead>
                <TableHead>Weight (kg)</TableHead>
                <TableHead>Moisture (%)</TableHead>
                <TableHead>EC (µS/cm)</TableHead>
                <TableHead>pH</TableHead>
                <TableHead title="Nitrogen, % of dry matter">N</TableHead>
                <TableHead title="Phosphorus, % of dry matter">P</TableHead>
                <TableHead title="Potassium, % of dry matter">K</TableHead>
                <TableHead>Ammonia (ppm)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {logsPaged.rows.map((log, i) => (
                <TableRow key={`${log.t}-${i}`}>
                  <TableCell className="text-muted-foreground">{formatSimTime(log.t)}</TableCell>
                  <TableCell className={log.event.startsWith("Sensor") ? "text-muted-foreground" : "font-medium"}>{log.event}</TableCell>
                  <TableCell className="tabular-nums">{log.temp?.toFixed(1) ?? "—"}</TableCell>
                  <TableCell className="tabular-nums">{log.weight?.toFixed(1) ?? "—"}</TableCell>
                  <TableCell className="tabular-nums">{log.moisture?.toFixed(1) ?? "—"}</TableCell>
                  <TableCell className="tabular-nums">{log.ec?.toFixed(0) ?? "—"}</TableCell>
                  <TableCell className="tabular-nums">{log.ph?.toFixed(1) ?? "—"}</TableCell>
                  <TableCell className="tabular-nums">{log.n?.toFixed(2) ?? "—"}</TableCell>
                  <TableCell className="tabular-nums">{log.p?.toFixed(2) ?? "—"}</TableCell>
                  <TableCell className="tabular-nums">{log.k?.toFixed(2) ?? "—"}</TableCell>
                  <TableCell className="tabular-nums">{log.ammonia?.toFixed(1) ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <TablePager {...logsPaged} />
      </div>
    </section>
  );
}

function Reading({ icon, label, value, note, valueClass }: { icon: ReactNode; label: string; value: string; note?: string; valueClass?: string }) {
  return (
    <div>
      <p className="flex items-center gap-1 whitespace-nowrap lg:justify-end text-xs text-muted-foreground [&_svg]:size-3">
        {icon}
        {label}
      </p>
      <p className={cn("text-lg font-semibold", valueClass)}>
        <AnimatedNumber value={value} duration={500} />
      </p>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}

function StageBadge({ stage }: { stage: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-xl px-2 py-0.5 text-xs font-medium capitalize",
        stage === "completed" ? "bg-success/10 text-success" : "bg-primary/10 text-primary",
      )}
    >
      {stage}
    </span>
  );
}
