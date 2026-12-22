import { useEffect, useMemo, useState } from "react";
import { CalendarPlus, ChevronRight } from "lucide-react";
import { Button } from "@/shared/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/ui/table";
import {
  TODAY,
  fmtSacks,
  formatDate,
  formatTime,
  stockSummary,
  volumeByPeriod,
  type Pickup,
  type WeightLog,
} from "../data/inventory-data";
import { inventoryHref } from "../data/inventory-tabs";
import {
  LogTypeBadge,
  StageBadge,
  SummaryCard,
} from "../components/inventory-shared";
import { InventoryLink } from "../components/inventory-link";
import { VolumeChart } from "../components/volume-chart";
import { useCan } from "@/features/auth/access";
import { useInventory } from "../store/inventory-store";
import { useSuppliers } from "@/features/suppliers/store/suppliers-store";
import { ListSkeleton, PageSkeleton } from "@/shared/ui/page-skeleton";
import { pickupsApi } from "@/features/suppliers/suppliers-api";
import { SupplierLink } from "@/features/suppliers/components/supplier-link";

/** Active (scheduled / collected) pickups from the backend, in the Inventory shape. */
function useActivePickups() {
  const [pickups, setPickups] = useState<Pickup[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    pickupsApi
      .getOldSchedule("", "active")
      .then((res: { pickups?: any[] }) =>
        setPickups(
          (res.pickups ?? []).map((p) => ({
            id: p._id,
            shopId: p.supplierId?.code ?? "",
            shopLabel: p.supplierId?.shopName,
            shopArea: p.supplierId?.barangay,
            date: p.scheduledDate,
            time: p.scheduledTime,
            recurrence: (p.frequency === "none" ? "none" : p.frequency) ?? "none",
            stage: p.status === "collected" ? "collected" : "scheduled",
            estSacks: 0,
            sacks: p.sacks || 0,
          })),
        ),
      )
      .catch(() => setPickups([]))
      .finally(() => setLoading(false));
  }, []);
  return { pickups, loading };
}

type ActivePickup = Pickup & { shopLabel?: string; shopArea?: string };

export function InventoryContent() {
  const { logs = [], loading } = useInventory();
  const { pickups, loading: loadingPickups } = useActivePickups();
  const canEdit = useCan("inventory:process");

  const { allSuppliers } = useSuppliers();
  const supplierByCode = useMemo(
    () => new Map(allSuppliers.map((s) => [String(s.id), s])),
    [allSuppliers],
  );
  const shopName = (shopId?: string): string => {
    if (!shopId) return "Processing site";
    const supplier = supplierByCode.get(String(shopId));
    return supplier?.shopName ?? String(shopId);
  };
  const shopArea = (shopId?: string): string => {
    if (!shopId) return "";
    return supplierByCode.get(String(shopId))?.barangay ?? "";
  };

  if (loading) {
    return <PageSkeleton variant="cards" />;
  }

  const stock = stockSummary(logs, []);
  // Collected but not yet delivered to the site.
  const awaiting = pickups
    .filter((p) => p.stage === "collected")
    .reduce((sum, p) => sum + (p.sacks ?? 0), 0);

  const dueToday = pickups.filter((p) => p.date === TODAY);
  const toCollect = dueToday.filter((p) => p.stage === "scheduled").length;
  const rejectionRate =
    stock.received30 + stock.rejected30 > 0
      ? (stock.rejected30 / (stock.received30 + stock.rejected30)) * 100
      : 0;

  return (
    <div className="flex w-full flex-col gap-4 p-4">
      <section className="flex flex-col gap-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold">Inventory Overview</h1>
            <p className="text-lg text-muted-foreground">
              Raw-hair stock, pickups and collection volume at a glance
            </p>
          </div>
          {canEdit ? (
            <Button
              className="h-10 gap-1 px-3.5"
              render={<InventoryLink href={inventoryHref("stock")} />}
              nativeButton={false}
            >
              <CalendarPlus className="size-5" />
              View Raw Inventory
            </Button>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryCard
            label="Raw hair on hand"
            value={fmtSacks(stock.onHand)}
            note="Received minus processed"
            hint={"Raw-hair sacks currently stored at the site.\nAll sacks received, minus the sacks taken out for composting batches."}
          />
          <SummaryCard
            label="Awaiting delivery"
            value={fmtSacks(awaiting)}
            note="Collected, not yet at the site"
            hint={"Sacks staff have already collected from shops but that haven't been delivered to the site yet.\nThey join the stock once delivery is verified."}
          />
          <SummaryCard
            label="Pickups today"
            hint={`Pickups scheduled for today.
${dueToday.length} total, ${toCollect} still to collect.`}
            value={String(dueToday.length)}
            note={
              dueToday.length === 0
                ? "None scheduled today"
                : toCollect > 0
                  ? `${toCollect} still to collect`
                  : "All collected"
            }
          />
          <SummaryCard
            label="Collected, last 30 days"
            value={fmtSacks(Math.round(stock.received30 * 10) / 10)}
            note={`${fmtSacks(Math.round(stock.rejected30 * 10) / 10)} rejected (${rejectionRate.toFixed(1)}%)`}
            hint={`Sacks received in the last 30 days.
${fmtSacks(Math.round(stock.rejected30 * 10) / 10)} were rejected, a ${rejectionRate.toFixed(1)}% rejection rate.`}
          />
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <VolumeChart
          title="Volume collected"
          subtitle="Per week, last 6 weeks"
          volumes={volumeByPeriod(logs, "weekly")}
        />
        <UpcomingPickups
          pickups={pickups}
          loading={loadingPickups}
          shopName={shopName}
          shopArea={shopArea}
        />
      </section>

      <LatestLog logs={logs} shopName={shopName} />
    </div>
  );
}

function UpcomingPickups({
  pickups,
  loading,
  shopName,
  shopArea,
}: {
  pickups: ActivePickup[];
  loading: boolean;
  shopName: (id?: string) => string;
  shopArea: (id?: string) => string;
}) {
  // Not yet delivered: overdue ones first (oldest date), then today and later.
  const upcoming = pickups
    .filter((p) => p.stage !== "delivered")
    .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`))
    .slice(0, 5);

  return (
    <article className="flex flex-col rounded-xl border bg-card">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3 md:px-5">
        <h3 className="text-base font-medium">Upcoming pickups</h3>
        <SupplierLink
          href="/suppliers/tracking"
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          Track
        </SupplierLink>
      </div>
      {loading ? (
        <div className="px-4 py-6">
          <ListSkeleton rows={4} />
        </div>
      ) : upcoming.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">
          No upcoming pickups.
        </p>
      ) : (
        <ul className="divide-y">
          {upcoming.map((p) => (
            <li
              key={p.id}
              className="flex items-center justify-between gap-3 px-4 py-3 md:px-5"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {p.shopLabel ?? shopName(p.shopId)}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {p.date < TODAY ? (
                    <span className="font-medium text-destructive">Overdue · </span>
                  ) : p.date === TODAY ? (
                    <span className="font-medium text-foreground">Today · </span>
                  ) : null}
                  {formatDate(p.date)}, {p.time ? formatTime(p.time) : "—"}
                  {(p.shopArea ?? shopArea(p.shopId)) ? ` · ${p.shopArea ?? shopArea(p.shopId)}` : ""}
                </p>
              </div>
              <StageBadge stage={p.stage} />
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

function LatestLog({
  logs,
  shopName,
}: {
  logs: WeightLog[];
  shopName: (id?: string) => string;
}) {
  const recent = [...logs]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5);

  return (
    <section className="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-4">
        <div className="space-y-2">
          <h2 className="text-lg font-medium">Latest Sack Log</h2>
          <p className="text-sm text-muted-foreground">
            Most recent hair received, rejected and processed
          </p>
        </div>
        <Button
          variant="secondary"
          className="gap-1 pr-2 pl-3"
          render={<InventoryLink href={inventoryHref("stock")} />}
          nativeButton={false}
        >
          See all
          <ChevronRight className="size-5" />
        </Button>
      </div>

      <Table className="min-w-215">
        <colgroup>
          <col className="w-[20%]" />
          <col className="w-[34%]" />
          <col className="w-[20%]" />
          <col className="w-[26%]" />
        </colgroup>
        <TableHeader>
          <TableRow>
            <TableHead>Date</TableHead>
            <TableHead>Source</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Sacks</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {recent.map((l) => (
            <TableRow key={l.id}>
              <TableCell className="text-muted-foreground">
                {formatDate(l.date)}
              </TableCell>
              <TableCell className="font-medium">
                {shopName(l.shopId)}
              </TableCell>
              <TableCell>
                <LogTypeBadge type={l.type} />
              </TableCell>
              <TableCell className="tabular-nums">{fmtSacks(l.sacks)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}