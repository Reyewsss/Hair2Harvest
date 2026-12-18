import {
  Archive,
  ArrowRight,
  Plus,
  ShieldCheck,
  Store,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/shared/ui/button";
import { DashboardLink } from "@/features/dashboard-shell/components/navigation";
import {
  supplierSectionMeta,
  type SupplierSection,
} from "../data/supplier-tabs";
import { useSupplierActions } from "../store/use-supplier-actions";
import { useSupplierCounts } from "../store/use-supplier-counts";
import { SupplierRegistrationDrawer } from "../components/supplier-registration-drawer";

const sectionIcons: Record<SupplierSection, LucideIcon> = {
  enrolled: Store,
  candidates: ShieldCheck,
  rejected: X,
  archived: Archive,
};

const sectionOrder: SupplierSection[] = [
  "enrolled",
  "candidates",
  "rejected",
  "archived",
];

/** /suppliers is now the category menu for the Contributor section pages. */
export function SuppliersLandingPage() {
  const liveCounts = useSupplierCounts();
  const {
    canEdit,
    registering,
    setRegistering,
    submitting,
    handleRegister,
  } = useSupplierActions();

  const counts: Record<SupplierSection, number> = {
    enrolled: liveCounts.enrolled ?? 0,
    candidates: liveCounts.candidates ?? 0,
    rejected: liveCounts.rejected ?? 0,
    archived: liveCounts.archived ?? 0,
  };
  const grandTotal = Object.values(liveCounts).reduce(
    (sum, value) => sum + value,
    0,
  );

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">Contributor</h1>
          <p className="text-lg text-muted-foreground">
            Partner shops in Barangay Novaliches Proper.
          </p>
        </div>
        {canEdit && (
          <Button
            type="button"
            className="h-10 gap-2 px-3.5"
            onClick={() => setRegistering(true)}
          >
            <Plus className="size-4" />
            Register New Shop
          </Button>
        )}
      </div>

      <div className="flex items-center justify-between gap-4 rounded-xl border bg-card px-5 py-4">
        <div className="space-y-1">
          <p className="text-sm font-medium text-muted-foreground">
            Total of everything
          </p>
          <p className="text-xs text-muted-foreground">
            Enrolled, candidates, rejected, and archived shops.
          </p>
        </div>
        <span className="text-3xl font-semibold tabular-nums text-primary">
          {grandTotal}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {sectionOrder.map((section) => {
          const meta = supplierSectionMeta[section];
          const Icon = sectionIcons[section];
          return (
            <DashboardLink
              key={section}
              href={meta.href}
              className="group flex items-center gap-4 rounded-xl border bg-card p-5 transition-colors hover:border-primary/40 hover:bg-accent/40"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                <Icon className="size-5" />
              </span>
              <span className="min-w-0 flex-1 space-y-1">
                <span className="flex items-center gap-2 font-medium">
                  {meta.title}
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
                    {counts[section]}
                  </span>
                </span>
                <span className="block text-sm text-muted-foreground">
                  {meta.note}
                </span>
              </span>
              <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </DashboardLink>
          );
        })}
      </div>

      <SupplierRegistrationDrawer
        open={registering}
        busy={submitting}
        onClose={() => setRegistering(false)}
        onSubmit={handleRegister}
      />
    </div>
  );
}
