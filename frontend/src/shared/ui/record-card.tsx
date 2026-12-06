// One table row shown as a card, for screens too narrow for the table.
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function RecordCard({
  title,
  aside,
  fields,
  footer,
  className,
}: {
  title: ReactNode;
  aside?: ReactNode;
  fields: [label: string, value: ReactNode][];
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <li className={cn("rounded-lg border p-3", className)}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-sm font-semibold break-words">{title}</p>
        {aside ? <div className="shrink-0 text-xs text-muted-foreground">{aside}</div> : null}
      </div>
      <dl className="mt-2 grid grid-cols-3 gap-x-3 gap-y-2">
        {fields.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-[0.7rem] text-muted-foreground">{label}</dt>
            <dd className="text-sm font-medium break-words tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {footer ? <div className="mt-2 flex justify-end">{footer}</div> : null}
    </li>
  );
}
