// Totals and a month-by-month chart of the hair collected from one shop.
import { useState } from "react";
import { fmtSacks } from "@/features/inventory/data/inventory-data";
import { cn } from "@/lib/utils";

type HistoryPickup = { status: string; sacks?: number; scheduledDate: string; collectedAt?: string };

const MONTHS_SHOWN = 12;

/** The Philippine calendar date a pickup was collected, "YYYY-MM-DD". */
const collectedOn = (p: HistoryPickup) =>
  p.collectedAt
    ? new Date(p.collectedAt).toLocaleDateString("en-CA", { timeZone: "Asia/Manila" })
    : p.scheduledDate.slice(0, 10);

function lastMonths() {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
  const [year, month] = today.split("-").map(Number);
  return Array.from({ length: MONTHS_SHOWN }, (_, i) => {
    const date = new Date(Date.UTC(year, month - MONTHS_SHOWN + i, 1));
    const name = (options: Intl.DateTimeFormatOptions) => date.toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
    return { key: date.toISOString().slice(0, 7), short: name({ month: "short" }), long: name({ month: "long", year: "numeric" }) };
  });
}

export function ShopHistory({ pickups }: { pickups: HistoryPickup[] }) {
  const [active, setActive] = useState<number | null>(null);

  // Scheduled and archived pickups haven't collected anything yet.
  const done = pickups.filter((p) => p.status === "collected" || p.status === "delivered");
  const total = done.reduce((sum, p) => sum + (p.sacks || 0), 0);
  const average = done.length ? total / done.length : 0;
  const latest = done.map(collectedOn).sort().at(-1);

  const months = lastMonths().map((m) => {
    const inMonth = done.filter((p) => collectedOn(p).startsWith(m.key));
    return { ...m, pickups: inMonth.length, sacks: inMonth.reduce((sum, p) => sum + (p.sacks || 0), 0) };
  });
  const max = Math.max(...months.map((m) => m.sacks));
  const peak = months.findIndex((m) => m.sacks === max);
  const detail = (m: (typeof months)[number]) =>
    `${m.long}: ${fmtSacks(m.sacks)} from ${m.pickups} pickup${m.pickups === 1 ? "" : "s"}`;

  const tiles = [
    { label: "Pickups completed", value: String(done.length) },
    { label: "Total hair collected", value: fmtSacks(total) },
    { label: "Average per pickup", value: `${average.toLocaleString("en-US", { maximumFractionDigits: 1 })} sacks` },
    { label: "Last collected", value: latest ? new Date(latest).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" }) : "Not yet" },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-xl border bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">{t.label}</p>
            <p className="mt-1 text-xl font-semibold">{t.value}</p>
          </div>
        ))}
      </div>

      <figure className="rounded-xl border bg-card p-4">
        <figcaption className="text-sm font-semibold">Sacks collected per month</figcaption>
        {/* Reads out the hovered or focused month. */}
        <p className="mt-1 min-h-5 text-xs text-muted-foreground" aria-live="polite">
          {active !== null ? detail(months[active]) : max ? "Last 12 months" : "Nothing collected in the last 12 months."}
        </p>
        <ul className="mt-2 grid grid-cols-12 border-b" onMouseLeave={() => setActive(null)}>
          {months.map((m, i) => (
            <li key={m.key}>
              <button
                type="button"
                aria-label={detail(m)}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                className={cn(
                  "flex h-36 w-full flex-col items-center justify-end rounded-t-md px-px outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                  active === i && "bg-secondary",
                )}
              >
                {/* Only the best month is labelled; the rest are read on hover. */}
                {max > 0 && i === peak ? <span className="mb-1 text-xs font-medium tabular-nums">{m.sacks}</span> : null}
                {m.sacks > 0 ? (
                  <span className="w-full max-w-6 rounded-t-sm bg-primary" style={{ height: `${(m.sacks / max) * 80}%` }} />
                ) : null}
              </button>
            </li>
          ))}
        </ul>
        <div aria-hidden className="mt-1 grid grid-cols-12 text-center text-[0.65rem] text-muted-foreground sm:text-xs">
          {months.map((m) => (
            <span key={m.key}>{m.short}</span>
          ))}
        </div>
      </figure>
    </div>
  );
}
