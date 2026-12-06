// The one Export button used across the app: CSV, or a printable page for "Save as PDF".
import { useState } from "react";
import { FileDown, FileSpreadsheet, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import { buttonVariants } from "@/shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { errorMessage } from "@/lib/api";
import { downloadCsv, printReport, type Report } from "./report-engine";

export function ExportMenu({
  title,
  subtitle,
  fileName,
  getReport,
  label = "Export this report",
  variant = "default",
  disabled = false,
}: {
  title: string;
  /** Shown under the title on the printed page. */
  subtitle?: () => string;
  /** Without extension; the date is added. */
  fileName: string;
  /** The rows to export. May fetch them first. */
  getReport: () => Report | Promise<Report>;
  label?: string;
  variant?: "default" | "outline";
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);

  const run = async (kind: "csv" | "print") => {
    // Opened now, during the click: a window opened after waiting for data gets pop-up blocked.
    const page = kind === "print" ? window.open("", "_blank") : null;
    if (kind === "print" && !page) return void toast.error("Allow pop-ups to print or save as PDF.");
    setBusy(true);
    try {
      const report = await getReport();
      if (report.rows.length === 0) {
        page?.close();
        toast.info(kind === "csv" ? "Nothing to export with these filters." : "Nothing to print with these filters.");
      } else if (page) {
        const printed = `Generated ${new Date().toLocaleString()}`;
        printReport(title, [subtitle?.() ?? title, printed].join(" · "), report, page);
      } else {
        const name = `${fileName}-${new Date().toLocaleDateString("en-CA")}.csv`;
        downloadCsv(name, report);
        toast.success(`Saved ${name}`);
      }
    } catch (error) {
      page?.close();
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger type="button" disabled={disabled || busy} className={buttonVariants({ variant, className: "gap-2" })}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <FileDown className="size-4" />}
        {busy ? "Preparing..." : "Export"}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="astrix-dashboard w-56">
        {/* Base UI requires a label to sit inside a group, or opening the menu throws. */}
        <DropdownMenuGroup>
          <DropdownMenuLabel>{label}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => void run("csv")} className="cursor-pointer gap-2">
            <FileSpreadsheet className="size-4 text-green-600" /> CSV (opens in Excel)
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => void run("print")} className="cursor-pointer gap-2">
            <Printer className="size-4" /> Print / Save as PDF
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
