import { useState, useEffect, useMemo } from "react";
import {
  Archive,
  ArchiveRestore,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  Eye,
  ChevronDown,
  ChevronLeft,
  History,
  Loader2,
  MapPin,
  MoreHorizontal,
  PackageCheck,
  Pencil,
  Phone,
  Route,
  Trash2,
  UserX,
} from "lucide-react";
import { Button } from "@/shared/ui/button";
import {
  Field,
  fieldClass,
} from "@/features/inventory/components/inventory-shared";
import { useSuppliers } from "../store/suppliers-store";
import { pickupsApi, staffApi } from "../suppliers-api";
import { SupplierLink } from "../components/supplier-link";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/ui/table";
import {
  CountPill,
  PersonCell,
  PickupStatusBadge,
  SectionCard,
  StatCard,
  TableEmpty,
  TablePager,
  TableSkeleton,
  formatPickupDate,
  formatPickupTime,
  usePaged,
} from "../components/pickup-ui";
import { ActionButton } from "../components/action-button";
import { closeModal, confirm, openModal } from "@/shared/ui/modal";
import { isDuplicateError, showResult } from "@/shared/ui/result-modal";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";

/** Native <select> with a real chevron icon inset from the right edge. */
function SelectBox({
  className = "",
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select
        {...props}
        className={`${fieldClass} h-11 w-full cursor-pointer appearance-none pr-10 ${className}`}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
    </div>
  );
}

/** Supplier/staff refs come back either populated ({ _id, ... }) or as a raw id. */
function refId(ref: any): string {
  if (!ref) return "";
  return typeof ref === "object"
    ? String(ref.id ?? ref._id ?? "")
    : String(ref);
}

/** The current date and time in the Philippines, in the formats the date/time inputs use. */
function manilaNow() {
  const now = new Date();
  return {
    date: now.toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }),
    time: now.toLocaleTimeString("en-GB", {
      timeZone: "Asia/Manila",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }),
  };
}

// Both are zero-padded, so comparing the strings compares the moments.
const isPast = (date: string, time: string) => {
  const now = manilaNow();
  return `${date}T${time}` < `${now.date}T${now.time}`;
};

const showPastTimeWarning = () =>
  showResult({
    type: "warning",
    title: "That time has passed",
    message: "Choose the current time or a later one.",
  });

/* ─── Edit modal: owns its own form state ────────────────────────── */
function EditPickupModal({
  pickup,
  shopName,
  staffList,
  onSave,
}: {
  pickup: any;
  shopName: string;
  staffList: any[];
  onSave: (data: {
    date: string;
    time: string;
    assignedTo?: string;
  }) => Promise<boolean>;
}) {
  const currentStaff =
    pickup.assignedTo && typeof pickup.assignedTo === "object"
      ? (pickup.assignedTo.id ?? pickup.assignedTo._id)
      : (pickup.assignedTo ?? "");
  const [editDate, setEditDate] = useState<string>(
    pickup.scheduledDate?.slice(0, 10) ?? "",
  );
  const [editTime, setEditTime] = useState<string>(pickup.scheduledTime ?? "");
  const [editStaff, setEditStaff] = useState<string>(
    String(currentStaff ?? ""),
  );
  const [saving, setSaving] = useState(false);
  const [timeError, setTimeError] = useState("");
  // An overdue pickup keeps its old time unless someone changes it.
  const rescheduled =
    editDate !== pickup.scheduledDate?.slice(0, 10) ||
    editTime !== pickup.scheduledTime;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rescheduled && isPast(editDate, editTime)) {
      setTimeError(
        "That time has passed. Choose the current time or a later one.",
      );
      return;
    }
    setSaving(true);
    try {
      await onSave({
        date: editDate,
        time: editTime,
        assignedTo: editStaff || undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="rounded-lg bg-secondary/60 px-4 py-3 text-sm">
        <p className="text-muted-foreground">Shop</p>
        <p className="font-medium">{shopName}</p>
      </div>

      <Field label="Assign Staff">
        <SelectBox
          value={editStaff}
          onChange={(e) => setEditStaff(e.target.value)}
        >
          <option value="">-- Unassigned --</option>
          {staffList.map((s) => (
            <option key={s.id ?? s._id} value={s.id ?? s._id}>
              {s.name}
              {s.hasPhone === false ? " (no phone: SMS won't send)" : ""}
            </option>
          ))}
        </SelectBox>
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date">
          <input
            type="date"
            className={fieldClass}
            value={editDate}
            min={rescheduled ? manilaNow().date : undefined}
            onChange={(e) => {
              setEditDate(e.target.value);
              setTimeError("");
            }}
            required
          />
        </Field>
        <Field label="Time">
          <input
            type="time"
            className={fieldClass}
            value={editTime}
            onChange={(e) => {
              setEditTime(e.target.value);
              setTimeError("");
            }}
            aria-invalid={!!timeError}
            required
          />
        </Field>
      </div>
      {timeError ? (
        <p role="alert" className="text-sm text-destructive">
          {timeError}
        </p>
      ) : null}

      <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="outline"
          onClick={() => closeModal()}
          disabled={saving}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={saving} className="gap-2">
          {saving ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Pencil className="size-4" />
          )}
          {saving ? "Saving..." : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

type Channel = { sent: boolean; skipped?: boolean; error?: string };
type StaffNotice = { sms: Channel; email: Channel } | null | undefined;

/** One line saying how the assigned staff member was told, or null when nobody was assigned. */
function staffNoticeLine(notice: StaffNotice) {
  if (!notice) return null;
  // "skipped" means the staff member chose not to get that kind of message, which isn't a failure.
  const describe = (channel: Channel, name: string) =>
    channel.skipped
      ? `${name} off (their choice)`
      : channel.sent
        ? `${name} sent`
        : `${name} not sent (${channel.error ?? "unknown error"})`;
  const parts = [describe(notice.sms, "SMS"), describe(notice.email, "email")];
  const fine = (channel: Channel) => channel.sent || channel.skipped;
  return {
    ok: fine(notice.sms) && fine(notice.email),
    text: `Assigned staff: ${parts.join(", ")}.`,
  };
}

type ScheduleTab = "overview" | "upcoming" | "overdue" | "archive";

export function PickupScheduleView({
  tab = "overview",
}: {
  tab?: ScheduleTab;
}) {
  const { suppliers, allSuppliers } = useSuppliers();
  const [date, setDate] = useState(() => manilaNow().date);
  const [activePickups, setActivePickups] = useState<any[]>([]);
  const [pastPickups, setPastPickups] = useState<any[]>([]);
  const [allActive, setAllActive] = useState<any[]>([]);
  const [archivedPickups, setArchivedPickups] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [staffList, setStaffList] = useState<any[]>([]);

  const [selectedShop, setSelectedShop] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  // The time field follows the clock until someone picks a time themselves.
  const [chosenTime, setTime] = useState("");
  const [now, setNow] = useState(manilaNow);
  useEffect(() => {
    const timer = setInterval(() => setNow(manilaNow()), 10_000);
    return () => clearInterval(timer);
  }, []);
  const time = chosenTime || now.time;
  const [frequency, setFrequency] = useState("weekly");
  const [submitting, setSubmitting] = useState(false);
  // pickup id -> the action currently running on it (drives the per-row spinner)
  const [pending, setPending] = useState<Record<string, string>>({});
  const track = async (id: string, action: string, fn: () => Promise<void>) => {
    setPending((m) => ({ ...m, [id]: action }));
    try {
      await fn();
    } finally {
      setPending(({ [id]: _done, ...rest }) => rest);
    }
  };

  useEffect(() => {
    staffApi
      .list()
      .then(setStaffList)
      .catch(() =>
        showResult({
          type: "error",
          title: "Couldn't load staff",
          message:
            "The staff list failed to load. You can still schedule a pickup as unassigned.",
        }),
      );
  }, []);

  const loadSchedule = async () => {
    try {
      setLoading(true);
      const [activeData, allActiveData, pastData, archivedData] =
        await Promise.all([
          pickupsApi.getOldSchedule(date, "active"),
          pickupsApi.getOldSchedule("", "active"), // every date
          pickupsApi.getOldSchedule("", "past"),
          pickupsApi.getOldSchedule("", "archived"),
        ]);
      setActivePickups(activeData.pickups);
      setAllActive(allActiveData.pickups);
      setPastPickups(pastData.pickups);
      setArchivedPickups(archivedData.pickups);
    } catch (err: any) {
      showResult({
        type: "error",
        title: "Couldn't load the schedule",
        message: err?.message || "Please refresh and try again.",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSchedule();
  }, [date]);

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedShop) {
      showResult({
        type: "warning",
        title: "Select a shop",
        message: "Choose which shop this pickup is for before scheduling.",
      });
      return;
    }
    if (submitting) return;

    // Read the clock again: an untouched time field means "now".
    const pickupTime = chosenTime || manilaNow().time;
    if (isPast(date, pickupTime)) {
      showPastTimeWarning();
      return;
    }

    const shopName =
      suppliers.find((s) => s.id === selectedShop)?.shopName ?? "This shop";
    const details = [
      { label: "Shop", value: shopName },
      { label: "Date", value: formatPickupDate(date) },
      { label: "Time", value: formatPickupTime(pickupTime) },
    ];

    // Catch duplicates before hitting the server (the route list is for this same date).
    const alreadyScheduled = activePickups.some(
      (p) =>
        refId(p.supplierId) === selectedShop && p.scheduledTime === pickupTime,
    );
    if (alreadyScheduled) {
      showResult({
        type: "exists",
        title: "Pickup already scheduled",
        message:
          "This shop already has a pickup at this date and time. Choose a different time or edit the existing pickup.",
        details,
      });
      return;
    }

    setSubmitting(true);
    try {
      const result = await pickupsApi.schedule({
        supplierId: selectedShop,
        date,
        time: pickupTime,
        frequency,
        assignedTo: assignedTo || undefined,
      });
      setSelectedShop("");
      setAssignedTo("");
      setTime("");
      await loadSchedule();
      if (result?.sms?.sent === false) {
        showResult({
          type: "warning",
          title: "Pickup scheduled, but the SMS wasn't sent",
          message: `${result.sms.error || "The SMS gateway didn't accept the message."}${
            staffNoticeLine(result?.staffNotice)
              ? ` ${staffNoticeLine(result?.staffNotice)!.text}`
              : ""
          }`,
          details,
        });
      } else {
        const staffLine = staffNoticeLine(result?.staffNotice);
        showResult({
          type: staffLine && !staffLine.ok ? "warning" : "created",
          title: "Pickup scheduled",
          message: `The shop has been notified by SMS.${staffLine ? ` ${staffLine.text}` : ""}`,
          details,
        });
      }
    } catch (err: any) {
      if (isDuplicateError(err)) {
        showResult({
          type: "exists",
          title: "Pickup already scheduled",
          message: "This shop already has a pickup at this date and time.",
          details,
        });
      } else {
        showResult({
          type: "error",
          title: "Couldn't schedule pickup",
          message: err?.message || "Please try again.",
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = (p: any) => {
    const shopName =
      resolveShop(p.supplierId)?.shopName || "[deleted supplier]";
    openModal({
      title: "Edit pickup",
      size: "md",
      content: (
        <EditPickupModal
          pickup={p}
          shopName={shopName}
          staffList={staffList}
          onSave={async (data) => {
            const details = [
              { label: "Shop", value: shopName },
              { label: "Date", value: formatPickupDate(data.date) },
              { label: "Time", value: formatPickupTime(data.time) },
            ];
            try {
              const updated = await pickupsApi.update(p._id, data);
              closeModal();
              await loadSchedule();
              const staffLine = staffNoticeLine(updated?.staffNotice);
              showResult({
                type: staffLine && !staffLine.ok ? "warning" : "updated",
                title: "Pickup updated",
                message: staffLine?.text,
                details,
              });
              return true;
            } catch (err: any) {
              closeModal();
              showResult(
                isDuplicateError(err)
                  ? {
                      type: "exists",
                      title: "Time slot taken",
                      message:
                        "This shop already has another pickup at that date and time.",
                      details,
                    }
                  : {
                      type: "error",
                      title: "Couldn't update pickup",
                      message: err?.message || "Please try again.",
                    },
              );
              return false;
            }
          }}
        />
      ),
    });
  };

  const handleArchive = (p: any) => {
    const shopName =
      resolveShop(p.supplierId)?.shopName || "[deleted supplier]";
    confirm({
      title: "Archive this pickup?",
      description: `${shopName} · ${formatPickupDate(p.scheduledDate)} at ${formatPickupTime(p.scheduledTime)}. It moves to the Archived table and can be restored.`,
      confirmLabel: "Archive",
      cancelLabel: "Cancel",
      onConfirm: () =>
        track(p._id, "archive", async () => {
          try {
            await pickupsApi.archive(p._id);
            await loadSchedule();
            showResult({
              type: "archived",
              title: "Pickup archived",
              message: `The ${formatPickupTime(p.scheduledTime)} pickup for ${shopName} was moved to Archived.`,
            });
          } catch (err: any) {
            showResult({
              type: "error",
              title: "Couldn't archive pickup",
              message: err?.message || "Please try again.",
            });
          }
        }),
    });
  };

  const handleRestore = async (p: any) => {
    const shopName =
      resolveShop(p.supplierId)?.shopName || "[deleted supplier]";
    try {
      await pickupsApi.restore(p._id);
      await loadSchedule();
      showResult({
        type: "restored",
        title: "Pickup restored",
        message: `${shopName} is scheduled again for ${formatPickupDate(p.scheduledDate)} at ${formatPickupTime(p.scheduledTime)}.`,
      });
    } catch (err: any) {
      showResult({
        type: "error",
        title: "Couldn't restore pickup",
        message: err?.message || "Please try again.",
      });
    }
  };

  const handleDelete = (p: any) => {
    const shopName =
      resolveShop(p.supplierId)?.shopName || "[deleted supplier]";
    confirm({
      title: "Delete this pickup?",
      description: `${shopName} · ${formatPickupDate(p.scheduledDate)} at ${formatPickupTime(p.scheduledTime)}. This can't be undone.`,
      confirmLabel: "Delete",
      cancelLabel: "Cancel",
      variant: "destructive",
      onConfirm: () =>
        track(p._id, "delete", async () => {
          try {
            await pickupsApi.remove(p._id);
            await loadSchedule();
            showResult({
              type: "deleted",
              title: "Pickup deleted",
              message: `The ${formatPickupTime(p.scheduledTime)} pickup for ${shopName} was removed.`,
            });
          } catch (err: any) {
            showResult({
              type: "error",
              title: "Couldn't delete pickup",
              message: err?.message || "Please try again.",
            });
          }
        }),
    });
  };

  const enrolledShops = suppliers.filter((s) => s.status === "enrolled");

  // Resolve populated vs. raw refs → robust against old records
  const supplierById = useMemo(
    () => new Map(allSuppliers.map((s) => [s.id, s])),
    [allSuppliers],
  );
  const staffById = useMemo(
    () => new Map(staffList.map((s) => [s.id ?? s._id, s])),
    [staffList],
  );
  const resolveShop = (ref: any) =>
    ref && typeof ref === "object" ? ref : supplierById.get(String(ref));
  const resolveStaff = (ref: any) =>
    ref && typeof ref === "object" ? ref : staffById.get(String(ref));
  const shopHref = (ref: any) => {
    const shop = resolveShop(ref);
    const id = shop?.id ?? shop?.code ?? shop?._id ?? refId(ref);
    return id ? `/suppliers/${encodeURIComponent(String(id))}` : "/suppliers";
  };

  const unassignedCount = activePickups.filter(
    (p) => !resolveStaff(p.assignedTo),
  ).length;
  const deliveredCount = pastPickups.filter(
    (p) => p.status === "delivered",
  ).length;
  const isToday = date === now.date;

  // Still "scheduled" after its date and time: nobody has collected it. `now` ticks, so a row
  // turns overdue without a reload. Both sides are Philippine time.
  const isOverdue = (p: any) =>
    p.status === "scheduled" &&
    `${p.scheduledDate?.slice(0, 10)}T${p.scheduledTime}` <
      `${now.date}T${now.time}`;

  const routePickups = activePickups.filter((p) => !isOverdue(p));
  const overduePickups = allActive.filter(isOverdue);

  // Upcoming pickups exclude overdue items, which have their own view.
  const upcomingPickups = allActive.filter(
    (p) => !isOverdue(p) && p.scheduledDate?.slice(0, 10) !== date,
  );

  // 10 rows per table
  const activePaged = usePaged(routePickups);
  const upcomingPaged = usePaged(upcomingPickups);
  const overduePaged = usePaged(overduePickups);
  const pastPaged = usePaged(pastPickups);
  const archivedPaged = usePaged(archivedPickups);

  // Shared pickup actions for the active schedule tables.
  const renderActions = (p: any) => {
    const running = pending[p._id];
    return (
      <div className="inline-flex items-center gap-1">
        <SupplierLink
          href={shopHref(p.supplierId)}
          title="See shop details"
          aria-label="See shop details"
          className="inline-flex size-8 items-center justify-center rounded-md text-sky-600 transition-colors hover:bg-sky-50 hover:text-sky-700 focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none dark:text-sky-400 dark:hover:bg-sky-950/40"
        >
          <Eye className="size-4" />
        </SupplierLink>
        {p.status === "scheduled" ? (
          <>
            <ActionButton
              icon={Pencil}
              label="Update pickup"
              title="Update pickup"
              tone="muted"
              iconOnly
              className="text-amber-600 hover:bg-amber-50 hover:text-amber-700 dark:text-amber-400 dark:hover:bg-amber-950/40"
              disabled={Boolean(running)}
              onClick={() => handleEdit(p)}
            />
            <ActionButton
              icon={Archive}
              label="Archive pickup"
              title="Archive pickup"
              tone="muted"
              iconOnly
              className="text-orange-600 hover:bg-orange-50 hover:text-orange-700 dark:text-orange-400 dark:hover:bg-orange-950/40"
              loading={running === "archive"}
              disabled={Boolean(running)}
              onClick={() => handleArchive(p)}
            />
            <MoreOptionsMenu>
              <DropdownMenuItem
                variant="destructive"
                disabled={Boolean(running)}
                onClick={() => handleDelete(p)}
              >
                <Trash2 className="text-rose-600 dark:text-rose-400" />
                Delete
              </DropdownMenuItem>
            </MoreOptionsMenu>
          </>
        ) : (
          <span className="px-2 text-xs text-muted-foreground">Locked</span>
        )}
      </div>
    );
  };

  return (
    <div className="flex w-full flex-col gap-4 p-4">
      {/* Header */}
      <div className="space-y-3">
        <SupplierLink
          href="/suppliers"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronLeft className="size-4" /> All suppliers
        </SupplierLink>
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">
            {tab === "overview"
              ? "Schedule Overview"
              : tab === "upcoming"
                ? "Upcoming Schedule"
                : tab === "overdue"
                  ? "Overdue Schedule"
                  : "Schedule Archive"}
          </h1>
          <p className="text-muted-foreground">
            {tab === "overview"
              ? "Plan routes, assign staff, and notify shops via SMS."
              : tab === "upcoming"
                ? "View and manage pickups scheduled for upcoming dates."
                : tab === "overdue"
                  ? "Manage pickups that have passed their scheduled time."
                  : "Restore archived pickups or permanently delete them."}
          </p>
        </div>
      </div>

      {tab === "overview" ? (
        <>
          {/* Summary */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              icon={CalendarDays}
              label={isToday ? "Scheduled today" : "Scheduled on date"}
              value={loading ? "…" : activePickups.length}
              note={formatPickupDate(date)}
              tone="primary"
            />
            <StatCard
              icon={UserX}
              label="Unassigned"
              value={loading ? "…" : unassignedCount}
              note={
                unassignedCount > 0
                  ? "Needs a staff member"
                  : "All pickups covered"
              }
              tone={unassignedCount > 0 ? "warning" : "default"}
            />
            <StatCard
              icon={PackageCheck}
              label="Delivered"
              value={loading ? "…" : deliveredCount}
              note="From past pickups"
              tone="success"
            />
            <StatCard
              icon={History}
              label="Old records"
              value={loading ? "…" : pastPickups.length}
              note={`${enrolledShops.length} enrolled shops`}
            />
          </div>

          {/* Schedule form */}
          <SectionCard
            icon={CalendarPlus}
            title="Schedule a pickup"
            description="The shop receives an SMS once the pickup is saved."
          >
            <form
              onSubmit={handleSchedule}
              className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
            >
              <div className="min-w-0">
                <Field label="Select Shop">
                  <SelectBox
                    value={selectedShop}
                    onChange={(e) => setSelectedShop(e.target.value)}
                    required
                  >
                    <option value="">-- Choose --</option>
                    {enrolledShops.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.shopName} ({s.street})
                      </option>
                    ))}
                  </SelectBox>
                </Field>
              </div>

              <div className="min-w-0">
                <Field label="Assign Staff">
                  <SelectBox
                    value={assignedTo}
                    onChange={(e) => setAssignedTo(e.target.value)}
                  >
                    <option value="">-- Unassigned --</option>
                    {staffList.map((s) => (
                      <option key={s.id ?? s._id} value={s.id ?? s._id}>
                        {s.name}
                        {s.hasPhone === false
                          ? " (no phone: SMS won't send)"
                          : ""}
                      </option>
                    ))}
                  </SelectBox>
                </Field>
              </div>

              <div className="min-w-0">
                <Field label="Frequency">
                  <SelectBox
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value)}
                  >
                    <option value="none">Manual</option>
                    <option value="daily">Daily</option>
                    <option value="twice-weekly">Twice Weekly</option>
                    <option value="weekly">Weekly</option>
                  </SelectBox>
                </Field>
              </div>

              <div className="min-w-0">
                <Field label="Date">
                  <input
                    type="date"
                    className={`${fieldClass} h-11 w-full`}
                    value={date}
                    min={now.date}
                    onChange={(e) => setDate(e.target.value)}
                    required
                  />
                </Field>
              </div>

              <div className="min-w-0">
                <Field label="Time">
                  <input
                    type="time"
                    className={`${fieldClass} h-11 w-full`}
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    required
                  />
                </Field>
              </div>

              <div className="flex flex-col gap-3 border-t pt-4 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between lg:col-span-5">
                <p className="text-sm text-muted-foreground">
                  {selectedShop
                    ? `Pickup on ${formatPickupDate(date)} at ${formatPickupTime(time)}.`
                    : "Choose a shop to schedule a pickup."}
                </p>
                <Button
                  type="submit"
                  disabled={submitting}
                  className="h-10 gap-2 px-4"
                >
                  {submitting ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <CalendarPlus className="size-4" />
                  )}
                  {submitting ? "Scheduling..." : "Schedule & Notify"}
                </Button>
              </div>
            </form>
          </SectionCard>

          {/* Active route */}
          <SectionCard
            icon={Route}
            title={`Route for ${formatPickupDate(date)}`}
            description="Pickups for the selected date."
            aside={<CountPill>{routePickups.length} scheduled</CountPill>}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Time</TableHead>
                  <TableHead>Shop</TableHead>
                  <TableHead>Assigned Staff</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="pr-5 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableSkeleton colSpan={6} />
                ) : routePickups.length === 0 ? (
                  <TableEmpty
                    colSpan={6}
                    icon={CalendarDays}
                    title="No pickups scheduled for this day"
                    description="Use the form above to add one, or pick another date."
                  />
                ) : (
                  activePaged.rows.map((p) => {
                    const shop = resolveShop(p.supplierId);
                    return (
                      <TableRow key={p._id}>
                        <TableCell className="pl-5">
                          <span className="inline-flex rounded-md bg-secondary px-2 py-1 text-sm font-medium tabular-nums">
                            {formatPickupTime(p.scheduledTime)}
                          </span>
                        </TableCell>
                        <TableCell>
                          <p className="font-medium">
                            {shop?.shopName || "[deleted supplier]"}
                          </p>
                          {shop?.street ? (
                            <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                              <MapPin className="size-3" /> {shop.street}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <PersonCell name={resolveStaff(p.assignedTo)?.name} />
                        </TableCell>
                        <TableCell>
                          {shop?.phone ? (
                            <a
                              href={`tel:${shop.phone}`}
                              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
                            >
                              <Phone className="size-3.5" /> {shop.phone}
                            </a>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <PickupStatusBadge status={p.status} />
                          </div>
                        </TableCell>
                        <TableCell className="pr-5 text-right">
                          {renderActions(p)}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
            <TablePager {...activePaged} />
          </SectionCard>
        </>
      ) : null}

      {tab === "upcoming" ? (
        <>
          {/* Upcoming — other dates */}
          <SectionCard
            icon={CalendarClock}
            title="Upcoming Schedule"
            description="Active pickups on other dates."
            aside={<CountPill>{upcomingPickups.length} upcoming</CountPill>}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Date</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead>Shop</TableHead>
                  <TableHead>Assigned Staff</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="pr-5 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading && allActive.length === 0 ? (
                  <TableSkeleton colSpan={6} />
                ) : upcomingPickups.length === 0 ? (
                  <TableEmpty
                    colSpan={6}
                    icon={CalendarClock}
                    title="No pickups on other dates"
                    description="Pickups scheduled for other days will show up here."
                  />
                ) : (
                  upcomingPaged.rows.map((p) => {
                    const shop = resolveShop(p.supplierId);
                    return (
                      <TableRow key={p._id}>
                        <TableCell className="pl-5 tabular-nums">
                          {formatPickupDate(
                            p.scheduledDate,
                            "EEE, MMM d, yyyy",
                          )}
                        </TableCell>
                        <TableCell className="tabular-nums text-muted-foreground">
                          {formatPickupTime(p.scheduledTime)}
                        </TableCell>
                        <TableCell>
                          <p className="font-medium">
                            {shop?.shopName || "[deleted supplier]"}
                          </p>
                          {shop?.street ? (
                            <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                              <MapPin className="size-3" /> {shop.street}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <PersonCell name={resolveStaff(p.assignedTo)?.name} />
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <PickupStatusBadge status={p.status} />
                          </div>
                        </TableCell>
                        <TableCell className="pr-5 text-right">
                          {renderActions(p)}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
            <TablePager {...upcomingPaged} />
          </SectionCard>
        </>
      ) : null}

      {tab === "overdue" ? (
        <>
          <SectionCard
            icon={CalendarClock}
            title="Overdue Schedule"
            description="Scheduled pickups past their due date and time."
            aside={<CountPill>{overduePickups.length} overdue</CountPill>}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Date</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead>Shop</TableHead>
                  <TableHead>Assigned Staff</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="pr-5 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading && allActive.length === 0 ? (
                  <TableSkeleton colSpan={6} />
                ) : overduePickups.length === 0 ? (
                  <TableEmpty
                    colSpan={6}
                    icon={CalendarClock}
                    title="No overdue pickups"
                    description="Scheduled pickups past their date and time will appear here."
                  />
                ) : (
                  overduePaged.rows.map((p) => {
                    const shop = resolveShop(p.supplierId);
                    return (
                      <TableRow key={p._id}>
                        <TableCell className="pl-5 tabular-nums">
                          {formatPickupDate(
                            p.scheduledDate,
                            "EEE, MMM d, yyyy",
                          )}
                        </TableCell>
                        <TableCell className="tabular-nums text-muted-foreground">
                          {formatPickupTime(p.scheduledTime)}
                        </TableCell>
                        <TableCell>
                          <p className="font-medium">
                            {shop?.shopName || "[deleted supplier]"}
                          </p>
                          {shop?.street ? (
                            <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                              <MapPin className="size-3" /> {shop.street}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <PersonCell name={resolveStaff(p.assignedTo)?.name} />
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <PickupStatusBadge status={p.status} />
                            <span className="rounded-full bg-destructive/10 px-2.5 py-0.5 text-xs font-medium text-destructive">
                              Overdue
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="pr-5 text-right">
                          {renderActions(p)}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
            <TablePager {...overduePaged} />
          </SectionCard>
        </>
      ) : null}

      {tab === "overview" ? (
        <>
          {/* Past records */}
          <SectionCard
            icon={History}
            title="Old Records"
            description="Past pickups across all dates."
            aside={<CountPill>{pastPickups.length} records</CountPill>}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Date</TableHead>
                  <TableHead>Shop</TableHead>
                  <TableHead>Assigned Staff</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead className="pr-5">Status</TableHead>
                  <TableHead className="pr-5 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading && pastPickups.length === 0 ? (
                  <TableSkeleton colSpan={6} />
                ) : pastPickups.length === 0 ? (
                  <TableEmpty
                    colSpan={6}
                    icon={History}
                    title="No old records found"
                    description="Completed and past pickups will appear here."
                  />
                ) : (
                  pastPaged.rows.map((p) => (
                    <TableRow key={p._id}>
                      <TableCell className="pl-5 tabular-nums">
                        {formatPickupDate(p.scheduledDate, "MMM d, yyyy")}
                      </TableCell>
                      <TableCell className="font-medium">
                        {resolveShop(p.supplierId)?.shopName ||
                          "[deleted supplier]"}
                      </TableCell>
                      <TableCell>
                        <PersonCell name={resolveStaff(p.assignedTo)?.name} />
                      </TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">
                        {formatPickupTime(p.scheduledTime)}
                      </TableCell>
                      <TableCell className="pr-5">
                        <PickupStatusBadge status={p.status} />
                      </TableCell>
                      <TableCell className="pr-5 text-right">
                        <ScheduleViewAction
                          supplierRef={p.supplierId}
                          shopHref={shopHref}
                        />
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
            <TablePager {...pastPaged} />
          </SectionCard>
        </>
      ) : null}

      {tab === "archive" ? (
        <>
          {/* Archived */}
          <SectionCard
            icon={Archive}
            title="Archived"
            description="Archived pickups. Restore them or delete them for good."
            aside={<CountPill>{archivedPickups.length} archived</CountPill>}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Date</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead>Shop</TableHead>
                  <TableHead>Assigned Staff</TableHead>
                  <TableHead className="pr-5 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading && archivedPickups.length === 0 ? (
                  <TableSkeleton colSpan={5} />
                ) : archivedPickups.length === 0 ? (
                  <TableEmpty
                    colSpan={5}
                    icon={Archive}
                    title="No archived pickups"
                    description="Archive a scheduled pickup to keep it here without deleting it."
                  />
                ) : (
                  archivedPaged.rows.map((p) => (
                    <TableRow key={p._id}>
                      <TableCell className="pl-5 tabular-nums">
                        {formatPickupDate(p.scheduledDate, "MMM d, yyyy")}
                      </TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">
                        {formatPickupTime(p.scheduledTime)}
                      </TableCell>
                      <TableCell className="font-medium">
                        {resolveShop(p.supplierId)?.shopName ||
                          "[deleted supplier]"}
                      </TableCell>
                      <TableCell>
                        <PersonCell name={resolveStaff(p.assignedTo)?.name} />
                      </TableCell>
                      <TableCell className="pr-5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <ScheduleViewAction
                            supplierRef={p.supplierId}
                            shopHref={shopHref}
                          />
                          <MoreOptionsMenu>
                            <DropdownMenuItem
                              disabled={Boolean(pending[p._id])}
                              onClick={() =>
                                void track(p._id, "restore", () =>
                                  handleRestore(p),
                                )
                              }
                            >
                              <ArchiveRestore className="text-emerald-600 dark:text-emerald-400" />
                              Restore
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              variant="destructive"
                              disabled={Boolean(pending[p._id])}
                              onClick={() => handleDelete(p)}
                            >
                              <Trash2 className="text-rose-600 dark:text-rose-400" />
                              Delete
                            </DropdownMenuItem>
                          </MoreOptionsMenu>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
            <TablePager {...archivedPaged} />
          </SectionCard>
        </>
      ) : null}
    </div>
  );
}

function ScheduleViewAction({
  supplierRef,
  shopHref,
}: {
  supplierRef: any;
  shopHref: (ref: any) => string;
}) {
  return (
    <SupplierLink
      href={shopHref(supplierRef)}
      title="See shop details"
      aria-label="See shop details"
      className="inline-flex size-8 items-center justify-center rounded-md text-sky-600 transition-colors hover:bg-sky-50 hover:text-sky-700 focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none dark:text-sky-400 dark:hover:bg-sky-950/40"
    >
      <Eye className="size-4" />
    </SupplierLink>
  );
}

function MoreOptionsMenu({ children }: { children: React.ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        type="button"
        title="More options"
        aria-label="More options"
        className="inline-flex size-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-secondary hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none dark:text-slate-400 dark:hover:text-slate-200"
      >
        <MoreHorizontal className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="astrix-dashboard min-w-44">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
