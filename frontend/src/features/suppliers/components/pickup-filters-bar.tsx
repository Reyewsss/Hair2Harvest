import { Search } from "lucide-react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/shared/ui/input-group";
import { fieldClass } from "@/features/inventory/components/inventory-shared";

export type PickupFilters = {
  search: string;
  status: string;
  staff: string;
  from: string;
  to: string;
};

export const emptyPickupFilters: PickupFilters = {
  search: "",
  status: "all",
  staff: "all",
  from: "",
  to: "",
};

const statusOptions = [
  { value: "all", label: "All statuses" },
  { value: "scheduled", label: "Scheduled" },
  { value: "collected", label: "Collected" },
  { value: "delivered", label: "Delivered" },
  { value: "cancelled", label: "Cancelled" },
];

/** Filters shared by the Schedule and Track pages. */
export function PickupFiltersBar({
  filters,
  onChange,
  staffList,
  showStatus = true,
}: {
  filters: PickupFilters;
  onChange: (next: PickupFilters) => void;
  staffList: { id?: string; _id?: string; name: string }[];
  showStatus?: boolean;
}) {
  const set = (patch: Partial<PickupFilters>) =>
    onChange({ ...filters, ...patch });

  return (
    <div className="grid gap-3 rounded-xl border bg-card p-4 md:grid-cols-2 xl:grid-cols-5">
      <InputGroup className="h-11 border-none bg-secondary px-3 py-1">
        <InputGroupAddon className="pl-0">
          <Search className="size-3.5 text-input-addon-foreground" />
        </InputGroupAddon>
        <InputGroupInput
          className="h-full p-0 px-1.5!"
          aria-label="Search pickups"
          placeholder="Search by shop, owner, or street..."
          value={filters.search}
          onChange={(e) => set({ search: e.target.value })}
        />
      </InputGroup>

      {showStatus ? (
        <select
          aria-label="Filter by status"
          className={`${fieldClass} h-11 w-full`}
          value={filters.status}
          onChange={(e) => set({ status: e.target.value })}
        >
          {statusOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : null}

      <select
        aria-label="Filter by staff"
        className={`${fieldClass} h-11 w-full`}
        value={filters.staff}
        onChange={(e) => set({ staff: e.target.value })}
      >
        <option value="all">All staff</option>
        <option value="unassigned">Unassigned only</option>
        {staffList.map((s) => (
          <option key={s.id ?? s._id} value={s.id ?? s._id}>
            {s.name}
          </option>
        ))}
      </select>

      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className="shrink-0">From</span>
        <input
          type="date"
          aria-label="From date"
          className={`${fieldClass} h-11 w-full`}
          value={filters.from}
          onChange={(e) => set({ from: e.target.value })}
        />
      </label>

      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className="shrink-0">To</span>
        <input
          type="date"
          aria-label="To date"
          className={`${fieldClass} h-11 w-full`}
          value={filters.to}
          onChange={(e) => set({ to: e.target.value })}
        />
      </label>
    </div>
  );
}

/** Client-side filter over the already-loaded pickup lists. */
export function filterPickups<T extends Record<string, any>>(
  pickups: T[],
  filters: PickupFilters,
  resolveShop: (ref: any) => any,
  resolveStaff: (ref: any) => any,
  staffId: (ref: any) => string,
): T[] {
  const search = filters.search.trim().toLowerCase();
  return pickups.filter((p) => {
    const date = String(p.scheduledDate ?? "").slice(0, 10);
    if (filters.from && date < filters.from) return false;
    if (filters.to && date > filters.to) return false;
    if (filters.status !== "all" && p.status !== filters.status) return false;
    if (filters.staff === "unassigned") {
      if (resolveStaff(p.assignedTo)) return false;
    } else if (filters.staff !== "all") {
      if (staffId(p.assignedTo) !== filters.staff) return false;
    }
    if (search) {
      const shop = resolveShop(p.supplierId) ?? {};
      const haystack = [shop.shopName, shop.owner, shop.street, shop.code]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });
}
