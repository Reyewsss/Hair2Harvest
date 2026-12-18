import type { ReactNode } from "react";

export function SectionHeading({
  title,
  count,
  note,
  icon,
}: {
  title: string;
  count: number;
  note: string;
  icon?: ReactNode;
}) {
  return (
    <div className="mt-4 flex items-start gap-2 first:mt-0">
      {icon ? <span className="mt-1">{icon}</span> : null}
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-lg font-medium">
          {title}
          <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
            {count}
          </span>
        </h2>
        <p className="text-sm text-muted-foreground">{note}</p>
      </div>
    </div>
  );
}
