import { useMemo, useState } from "react";
import { Plus, ShieldCheck, X } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { PageSkeleton } from "@/shared/ui/page-skeleton";
import { DashboardLink } from "@/features/dashboard-shell/components/navigation";
import { displayName, type Supplier } from "../data/suppliers-data";
import {
  supplierSectionMeta,
  type SupplierSection,
} from "../data/supplier-tabs";
import { useSuppliers } from "../store/suppliers-store";
import { useSupplierActions } from "../store/use-supplier-actions";
import { ArchivedSuppliersTable } from "../components/archived-suppliers-table";
import { EnrolledSuppliersTable } from "../components/enrolled-suppliers-table";
import {
  SupplierFiltersBar,
  type FrequencyFilter,
  type View,
} from "../components/supplier-filters-bar";
import { SupplierPinMap } from "../components/supplier-map";
import { ReviewSuppliersTable } from "../components/review-suppliers-table";
import { SupplierRegistrationDrawer } from "../components/supplier-registration-drawer";
import { approveShop, rejectShop } from "../components/review-panel";

/** Shared shell for each dedicated Contributor section page. */
export function SupplierSectionPage({ section }: { section: SupplierSection }) {
  const { suppliers, archivedSuppliers, loading } = useSuppliers();
  const {
    canEdit,
    canApprove,
    canDelete,
    pending,
    registering,
    setRegistering,
    submitting,
    review,
    handleRegister,
    handleArchive,
    handleRestore,
    handleDelete,
  } = useSupplierActions();

  const [search, setSearch] = useState("");
  const [frequency, setFrequency] = useState<FrequencyFilter>("all");
  const [view, setView] = useState<View>("list");

  const matches = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (s: Supplier) =>
      (frequency === "all" || s.frequency === frequency) &&
      (query === "" ||
        s.shopName.toLowerCase().includes(query) ||
        displayName(s).toLowerCase().includes(query) ||
        (s.street || "").toLowerCase().includes(query) ||
        Boolean(s.unit && s.unit.toLowerCase().includes(query)));
  }, [search, frequency]);

  const rows = useMemo(() => suppliers.filter(matches), [suppliers, matches]);
  const archivedRows = archivedSuppliers.filter(matches);
  const enrolled = rows.filter((s) => s.status === "enrolled");
  const candidates = rows.filter(
    (s) => s.status !== "enrolled" && s.review !== "rejected",
  );
  const rejected = rows.filter(
    (s) => s.status !== "enrolled" && s.review === "rejected",
  );
  const filtered = search.trim() !== "" || frequency !== "all";

  if (loading) return <PageSkeleton variant="table" />;

  return (
    <div className="flex w-full flex-col gap-4 p-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">Contributor</h1>
          <p className="text-lg text-muted-foreground">
            Partner shops in Barangay Novaliches Proper.
          </p>
          <DashboardLink
            href="/suppliers"
            className="inline-block text-sm text-primary hover:underline"
          >
            ← All contributor sections
          </DashboardLink>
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

      <div className="flex flex-col gap-5">
        <SupplierFiltersBar
          search={search}
          onSearchChange={setSearch}
          frequency={frequency}
          onFrequencyChange={setFrequency}
          view={view}
          onViewChange={setView}
        />

        {view === "map" ? (
          <SupplierPinMap suppliers={rows} />
        ) : section === "enrolled" ? (
          <EnrolledSuppliersTable
            shops={enrolled}
            filtered={filtered}
            canEdit={canEdit}
            pending={pending}
            onArchive={handleArchive}
          />
        ) : section === "candidates" ? (
          <ReviewSuppliersTable
            shops={candidates}
            kind="candidate"
            title="Candidates"
            note={supplierSectionMeta.candidates.note}
            icon={<ShieldCheck className="size-5 text-primary" />}
            canApprove={canApprove}
            canEdit={canEdit}
            pending={pending}
            onApprove={(s) => approveShop(s, review(s))}
            onReject={(s) => rejectShop(s, review(s))}
            onArchive={(s) => handleArchive(s.id, s.shopName)}
            empty={
              filtered
                ? "No candidates match your search or filters."
                : "No shops waiting for approval."
            }
          />
        ) : section === "rejected" ? (
          <ReviewSuppliersTable
            shops={rejected}
            kind="rejected"
            title="Rejected"
            note={supplierSectionMeta.rejected.note}
            icon={<X className="size-5 text-destructive" />}
            canApprove={canApprove}
            canEdit={canEdit}
            pending={pending}
            onApprove={(s) => approveShop(s, review(s))}
            onReject={(s) => rejectShop(s, review(s))}
            onArchive={(s) => handleArchive(s.id, s.shopName)}
            empty={
              filtered
                ? "No rejected shops match your search or filters."
                : "No rejected shops."
            }
          />
        ) : (
          <ArchivedSuppliersTable
            shops={archivedRows}
            filtered={filtered}
            canEdit={canEdit}
            canDelete={canDelete}
            pending={pending}
            onRestore={handleRestore}
            onDelete={handleDelete}
          />
        )}

        <p className="text-sm text-muted-foreground">
          Showing {rows.length} of {suppliers.length} shop
          {suppliers.length === 1 ? "" : "s"}
        </p>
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
