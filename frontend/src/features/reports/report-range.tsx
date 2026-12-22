// Shared date-range control for the Reports pages.
import { cn } from "@/lib/utils";

export const today = () => new Date().toISOString().slice(0, 10);
export const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

export const RANGES = [
  { id: "7", label: "7 days", from: () => daysAgo(7), to: () => today() },
  { id: "30", label: "30 days", from: () => daysAgo(30), to: () => today() },
  { id: "90", label: "90 days", from: () => daysAgo(90), to: () => today() },
  { id: "all", label: "All time", from: () => "", to: () => "" },
] as const;

export type RangeId = (typeof RANGES)[number]["id"];

export const selectClass =
  "h-9 rounded-md border bg-background px-3 text-sm outline-none focus:ring-1 focus:ring-primary";

export function RangeFilter({
  range,
  from,
  to,
  onRangeChange,
  onFromChange,
  onToChange,
}: {
  range: RangeId;
  from: string;
  to: string;
  onRangeChange: (id: RangeId) => void;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
}) {
  return (
    <>
      <div className="flex rounded-lg bg-secondary p-0.5" role="group" aria-label="Date range">
        {RANGES.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => onRangeChange(r.id)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              range === r.id ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {r.label}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        From
        <input
          type="date"
          value={from}
          max={to || undefined}
          onChange={(e) => onFromChange(e.target.value)}
          className={selectClass}
        />
      </label>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        To
        <input
          type="date"
          value={to}
          min={from || undefined}
          onChange={(e) => onToChange(e.target.value)}
          className={selectClass}
        />
      </label>
    </>
  );
}
