import { useCallback, useEffect, useState, type Dispatch, type FormEvent, type ReactNode, type SetStateAction } from "react";
import {
  Activity,
  AlertCircle,
  Blend,
  CheckCircle2,
  Droplets,
  Eye,
  History,
  Plus,
  Scale,
  SkipForward,
  Thermometer,
  Wifi,
  WifiOff,
} from "lucide-react";
import { Button } from "@/shared/ui/button.tsx";
import { ActionButton } from "@/shared/ui/action-button";
import { RecordCard } from "@/shared/ui/record-card";
import { TablePager, usePaged } from "@/shared/ui/table-pager";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/shared/ui/table.tsx";
import { showResult } from "@/shared/ui/result-modal";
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

const fieldClass = "h-10 w-full rounded-lg border-none bg-secondary px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/30";

export function CompostingContent() {
  const s = useSimulation();
  const { user } = useAuth();
  const canControl = useCan("monitoring:compost-control");
  const [creating, setCreating] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"simulation" | "live">("simulation");

  // Raw hair on hand comes from the real inventory (sacks); starting a batch deducts from it.
  const [onHand, setOnHand] = useState<number | null>(null);
  const refreshStock = useCallback(() => {
    inventoryApi.stock().then(setOnHand).catch(() => setOnHand(null));
  }, []);
  useEffect(refreshStock, [refreshStock]);

  const historyPaged = usePaged(s.batches); // 10 rows per page

  const active = s.batches.find((b) => b.id === activeId) ?? s.batches.find((b) => b.stage !== "completed") ?? s.batches[0] ?? null;

  return (
    <div className="flex w-full flex-col gap-4 p-4">
      {/* HEADER */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">Composting Operations</h1>
          <p className="text-base text-muted-foreground sm:text-lg">Track batch life-cycles and environmental data</p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4 md:justify-end">
          <div className="md:text-right">
            <p className="text-sm font-medium text-muted-foreground">Raw hair on hand</p>
            <p className="text-xl font-semibold">
              {onHand === null ? "—" : <AnimatedNumber value={`${onHand} sack${onHand === 1 ? "" : "s"}`} duration={500} />}
            </p>
          </div>
          {canControl && activeTab === "simulation" ? (
            <Button onClick={() => setCreating((v) => !v)} className="h-10 gap-2">
              <Plus className="size-4" /> New test batch
            </Button>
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
            onClick={() => setActiveTab(tab)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === tab ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {activeTab === "live" ? (
        <LiveCompostMonitoring />
      ) : (
        <>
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
  temperature: number;
  moisture: number;
  ec: number;
  ph: number;
  nitrogen: number;
  phosphorus: number;
  potassium: number;
  ammonia: number | null;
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
    status: "online" | "offline";
    lastSeen: string | null;
  };
};

function LiveCompostMonitoring() {
  const [latestReadings, setLatestReadings] = useState<LiveSensorReading[]>([]);
  const [historyReadings, setHistoryReadings] = useState<LiveSensorReading[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyPage, setHistoryPage] = useState(1);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [deviceStatus, setDeviceStatus] = useState<DeviceStatusResponse["data"] | null>(null);
  const [loadingLatest, setLoadingLatest] = useState(true);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [latestError, setLatestError] = useState("");
  const [historyError, setHistoryError] = useState("");

  const refreshLatest = useCallback(async () => {
    try {
      const response = await api<SensorHistoryResponse>("/sensor-data/history?page=1");
      setLatestReadings(response.data);
      setLatestError("");
    } catch (err) {
      setLatestError(errorMessage(err));
    } finally {
      setLoadingLatest(false);
    }
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const response = await api<DeviceStatusResponse>("/device/status");
      setDeviceStatus(response.data);
    } catch {
      setDeviceStatus(null);
    }
  }, []);

  const refreshHistory = useCallback(async (page: number, from: string, to: string) => {
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (from) params.set("startDate", from);
      if (to) params.set("endDate", to);
      const response = await api<SensorHistoryResponse>(`/sensor-data/history?${params.toString()}`);
      setHistoryReadings(response.data);
      setHistoryTotal(response.pagination.total);
      setHistoryError("");
    } catch (err) {
      setHistoryError(errorMessage(err));
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void refreshLatest();
    void refreshStatus();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshLatest();
        void refreshStatus();
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [refreshLatest, refreshStatus]);

  useEffect(() => {
    void refreshHistory(historyPage, startDate, endDate);
  }, [historyPage, startDate, endDate, refreshHistory]);

  const historyPages = Math.max(1, Math.ceil(historyTotal / 10));

  return (
    <div className="flex flex-col gap-4">
      <SensorReadingsTable
        title="Latest ESP32 readings"
        description="The 10 newest readings saved to the database. Refreshes every 5 seconds while connected."
        readings={latestReadings}
        loading={loadingLatest}
        error={latestError}
        status={deviceStatus?.status ?? null}
        lastSeen={deviceStatus?.lastSeen ?? null}
      />

      <SensorReadingsTable
        title="Reading history"
        description="Database-backed readings remain available when the ESP32 disconnects. Filter by date."
        readings={historyReadings}
        loading={loadingHistory}
        error={historyError}
        dateFilter={{
          startDate,
          endDate,
          setStartDate: (value) => {
            setStartDate(value);
            setHistoryPage(1);
          },
          setEndDate: (value) => {
            setEndDate(value);
            setHistoryPage(1);
          },
        }}
        pager={{
          rows: historyReadings,
          page: historyPage,
          pages: historyPages,
          total: historyTotal,
          size: 10,
          setPage: setHistoryPage,
        }}
        emptyMessage={historyTotal === 0 ? "No saved readings match this date range." : "No readings on this page."}
      />
    </div>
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
  pager,
  dateFilter,
  emptyMessage = "No readings have been received yet.",
}: {
  title: string;
  description: string;
  readings: LiveSensorReading[];
  loading: boolean;
  error: string;
  status?: "online" | "offline" | null;
  lastSeen?: string | null;
  pager?: {
    rows: LiveSensorReading[];
    page: number;
    pages: number;
    total: number;
    size: number;
    setPage: Dispatch<SetStateAction<number>>;
  };
  dateFilter?: {
    startDate: string;
    endDate: string;
    setStartDate: (value: string) => void;
    setEndDate: (value: string) => void;
  };
  emptyMessage?: string;
}) {
  return (
    <section className="rounded-xl border bg-card p-4 sm:p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-medium">
            {pager ? <History className="size-5" /> : <Activity className="size-5" />} {title}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
        {status !== undefined ? (
          <span className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
            status === "online" ? "bg-success/10 text-success" : status === "offline" ? "bg-muted text-muted-foreground" : "bg-amber-500/10 text-amber-700",
          )}>
            {status === "online" ? <Wifi className="size-3.5" /> : status === "offline" ? <WifiOff className="size-3.5" /> : <AlertCircle className="size-3.5" />}
            {status ? `Device ${status}` : "Device status unavailable"}
            {lastSeen ? ` · Last seen ${new Date(lastSeen).toLocaleString()}` : ""}
          </span>
        ) : null}
      </div>

      {dateFilter ? (
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm text-muted-foreground">
            From
            <input
              type="date"
              value={dateFilter.startDate}
              max={dateFilter.endDate || undefined}
              onChange={(event) => dateFilter.setStartDate(event.target.value)}
              className="h-9 rounded-md border bg-background px-3 text-foreground"
              aria-label="Filter readings from date"
            />
          </label>
          <label className="grid gap-1 text-sm text-muted-foreground">
            To
            <input
              type="date"
              value={dateFilter.endDate}
              min={dateFilter.startDate || undefined}
              onChange={(event) => dateFilter.setEndDate(event.target.value)}
              className="h-9 rounded-md border bg-background px-3 text-foreground"
              aria-label="Filter readings to date"
            />
          </label>
          {(dateFilter.startDate || dateFilter.endDate) ? (
            <Button
              type="button"
              variant="outline"
              className="h-9"
              onClick={() => {
                dateFilter.setStartDate("");
                dateFilter.setEndDate("");
              }}
            >
              Clear dates
            </Button>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="mb-4 flex items-center gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertCircle className="size-4 shrink-0" /> {error}
        </p>
      ) : null}

      {loading && readings.length === 0 ? (
        <ListSkeleton rows={3} />
      ) : readings.length > 0 ? (
        <div className="overflow-x-auto">
          <Table className="min-w-[1100px]">
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>Device</TableHead>
                <TableHead>Temp (°C)</TableHead>
                <TableHead>Weight (kg)</TableHead>
                <TableHead>Moisture (%)</TableHead>
                <TableHead>EC (µS/cm)</TableHead>
                <TableHead>pH</TableHead>
                <TableHead>N</TableHead>
                <TableHead>P</TableHead>
                <TableHead>K</TableHead>
                <TableHead>Ammonia (ppm)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {readings.slice(0, 10).map((reading) => (
                <TableRow key={`${reading.deviceId}-${reading.timestamp}`}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{new Date(reading.timestamp).toLocaleString()}</TableCell>
                  <TableCell className="font-medium">{reading.deviceId}</TableCell>
                  <TableCell className="tabular-nums">{reading.temperature}</TableCell>
                  <TableCell className="tabular-nums">—</TableCell>
                  <TableCell className="tabular-nums">{reading.moisture}</TableCell>
                  <TableCell className="tabular-nums">{reading.ec}</TableCell>
                  <TableCell className="tabular-nums">{reading.ph}</TableCell>
                  <TableCell className="tabular-nums">{reading.nitrogen}</TableCell>
                  <TableCell className="tabular-nums">{reading.phosphorus}</TableCell>
                  <TableCell className="tabular-nums">{reading.potassium}</TableCell>
                  <TableCell className="tabular-nums">{reading.ammonia ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">{emptyMessage}</p>
      )}
      {pager ? <TablePager {...pager} /> : null}
    </section>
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
