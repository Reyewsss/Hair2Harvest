import { API_BASE } from "@/lib/api";
import { useMemo, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  Check,
  Eye,
  FileText,
  Globe,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/shared/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/shared/ui/input-group";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/ui/table";
import {
  displayName, // 👈 IMPORT THIS
  formatAddress,
  frequencyLabel,
  frequencyOptions,
  type PickupFrequency,
  type Supplier,
  windowLabel,
} from "../data/suppliers-data";
import { useCan } from "@/features/auth/access";
import { useAuth } from "@/features/auth/context/auth-context";
import { useSuppliers } from "../store/suppliers-store";
import { Drawer } from "../components/drawer";
import { SupplierForm } from "../components/supplier-form";
import { SupplierPinMap } from "../components/supplier-map";
import { SupplierLink } from "../components/supplier-link";
import { ActionButton } from "../components/action-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import {
  FilterDropdown,
  SegmentedTabs,
  StatusBadge,
} from "../components/supplier-shared";
import { confirm } from "@/shared/ui/modal";
import { DocumentViewButton } from "@/shared/ui/document-viewer";
import { isDuplicateError, showResult } from "@/shared/ui/result-modal";
import {
  DOCUMENT_RULE,
  formatBytes,
  validateFile,
} from "@/lib/upload-validation";
import { PageSkeleton } from "@/shared/ui/page-skeleton";
import { formatDate } from "@/features/inventory/data/inventory-data";
import {
  approveShop,
  missingInfo,
  rejectShop,
} from "../components/review-panel";

// Consent PDFs are private; the API streams them only to logged-in users.

type FrequencyFilter = "all" | PickupFrequency;
type StatusFilter = "all" | "enrolled" | "candidate" | "rejected" | "archived";
type SourceFilter = "all" | "web" | "admin" | "self";
type View = "list" | "map";
type SupplierPage = "all" | "enrolled" | "candidate" | "rejected" | "archive";

const viewOptions: { value: View; label: string }[] = [
  { value: "list", label: "List" },
  { value: "map", label: "Map" },
];

export function SuppliersContent({ page = "all" }: { page?: SupplierPage }) {
  const {
    suppliers,
    archivedSuppliers,
    allSuppliers,
    addSupplier,
    archiveSupplier,
    restoreSupplier,
    deleteSupplier,
    reviewSupplier,
    refresh,
    loading,
    refreshing,
  } = useSuppliers();
  const { user } = useAuth();
  const canCreate = useCan("suppliers:create");
  const canUpdate = useCan("suppliers:update");
  const canArchive = useCan("suppliers:archive");
  const canRestore = useCan("suppliers:restore");
  const canConsent = useCan("suppliers:consent");
  const canApprove = useCan("suppliers:candidate-approve");
  const canReject = useCan("suppliers:candidate-reject");
  const canDelete = user?.role === "superadmin";
  const [search, setSearch] = useState("");
  const [frequency, setFrequency] = useState<FrequencyFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [view, setView] = useState<View>("list");
  const [registering, setRegistering] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // shop id -> the action running on it ("approve" | "reject" | "archive" | "restore" | "delete"); drives the per-row spinner
  const [pending, setPending] = useState<Record<string, string>>({});
  const track = async <T,>(
    id: string,
    action: string,
    fn: () => Promise<T>,
  ): Promise<T> => {
    setPending((m) => ({ ...m, [id]: action }));
    try {
      return await fn();
    } finally {
      setPending(({ [id]: _done, ...rest }) => rest);
    }
  };

  const matches = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (s: Supplier) =>
      (frequency === "all" || s.frequency === frequency) &&
      (query === "" ||
        s.shopName.toLowerCase().includes(query) ||
        // 👇 Use displayName safely
        displayName(s).toLowerCase().includes(query) ||
        (s.street || "").toLowerCase().includes(query) ||
        Boolean(s.unit && s.unit.toLowerCase().includes(query)));
  }, [search, frequency]);

  const rows = useMemo(() => suppliers.filter(matches), [suppliers, matches]);
  const allRows = allSuppliers.filter(matches).filter((s) => {
    const status = s.archivedAt
      ? "archived"
      : s.status === "enrolled"
        ? "enrolled"
        : s.review === "rejected"
          ? "rejected"
          : "candidate";
    const source = s.registrationSource ?? "self";
    return (
      (statusFilter === "all" || status === statusFilter) &&
      (sourceFilter === "all" || source === sourceFilter)
    );
  });
  const archivedRows = archivedSuppliers.filter(matches);

  // Three lists: enrolled partners, candidates waiting for review, and rejected shops.
  const enrolled = rows.filter((s) => s.status === "enrolled");
  const candidates = rows.filter(
    (s) => s.status !== "enrolled" && s.review !== "rejected",
  );
  const rejected = rows.filter(
    (s) => s.status !== "enrolled" && s.review === "rejected",
  );
  const filtered =
    search.trim() !== "" ||
    frequency !== "all" ||
    (page === "all" && (statusFilter !== "all" || sourceFilter !== "all"));
  const visibleCount = {
    all: allRows.length,
    enrolled: enrolled.length,
    candidate: candidates.length,
    rejected: rejected.length,
    archive: archivedRows.length,
  }[page];
  const pageTitle = {
    all: "All",
    enrolled: "Enrolled",
    candidate: "Candidate",
    rejected: "Rejected",
    archive: "Archive",
  }[page];
  const review =
    (s: Supplier) => (status: "approved" | "rejected", remarks?: string) =>
      track(s.id, status === "approved" ? "approve" : "reject", () =>
        reviewSupplier(s.id, status, remarks),
      );

  const handleRefresh = async () => {
    try {
      await refresh();
    } catch (error: any) {
      showResult({
        type: "error",
        title: "Couldn't refresh shops",
        message: error?.message || "Please try again.",
      });
    }
  };

  const handleRegister = async (formData: FormData) => {
    const shopName = String(formData.get("shopName") ?? "").trim();
    const street = String(formData.get("street") ?? "").trim();
    const owner = [formData.get("firstName"), formData.get("lastName")]
      .map((v) => String(v ?? "").trim())
      .filter(Boolean)
      .join(" ");
    const phone = String(formData.get("phone") ?? "").trim();

    const details = [
      { label: "Shop", value: shopName || "—" },
      ...(owner ? [{ label: "Owner", value: owner }] : []),
      ...(street ? [{ label: "Street", value: street }] : []),
      ...(phone ? [{ label: "Phone", value: phone }] : []),
    ];

    // Validate every uploaded file (consent document etc.) before sending.
    for (const [field, value] of formData.entries()) {
      if (!(value instanceof File) || (value.size === 0 && !value.name))
        continue;
      const problem = validateFile(value, DOCUMENT_RULE);
      if (problem) {
        showResult({
          type: "warning",
          title: "Check the uploaded file",
          message: `${value.name || field}: ${problem}`,
          details: [
            { label: "Allowed", value: "PDF, JPG, PNG" },
            { label: "Max size", value: formatBytes(DOCUMENT_RULE.maxBytes) },
          ],
        });
        return;
      }
    }

    // Same shop name on the same street is treated as already registered.
    const duplicate = allSuppliers.find(
      (s) =>
        s.shopName.trim().toLowerCase() === shopName.toLowerCase() &&
        (s.street || "").trim().toLowerCase() === street.toLowerCase(),
    );
    if (duplicate) {
      showResult({
        type: "exists",
        title: "Shop already registered",
        message: duplicate.archivedAt
          ? `${duplicate.shopName} is in the Archived table. Restore it instead of registering it again.`
          : `${duplicate.shopName} is already registered at this address.`,
        details,
      });
      return;
    }

    setSubmitting(true);
    try {
      await addSupplier(formData);
      setRegistering(false);
      showResult({
        type: "created",
        title: "Shop registered",
        message: `${shopName} was added as a partner shop.`,
        details,
      });
    } catch (error: any) {
      if (isDuplicateError(error)) {
        showResult({
          type: "exists",
          title: "Shop already registered",
          message:
            error?.message && !/E11000/i.test(error.message)
              ? error.message
              : "A shop with these details already exists.",
          details,
        });
      } else {
        showResult({
          type: "error",
          title: "Couldn't register shop",
          message: error?.message || "Please try again.",
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleArchive = (id: string, name: string) => {
    confirm({
      title: `Archive "${name}"?`,
      description:
        "It moves to the Archived table and can be restored. Its scheduled pickups are archived too.",
      confirmLabel: "Archive",
      onConfirm: () =>
        track(id, "archive", async () => {
          try {
            const count = await archiveSupplier(id);
            showResult({
              type: "archived",
              title: count
                ? `Shop archived with ${count} scheduled pickup${count === 1 ? "" : "s"}`
                : "Shop archived",
            });
          } catch (error: any) {
            showResult({
              type: "error",
              title: "Couldn't archive shop",
              message: error?.message || "Please try again.",
            });
          }
        }),
    });
  };

  const handleRestore = (id: string, name: string) =>
    track(id, "restore", async () => {
      try {
        await restoreSupplier(id);
        showResult({ type: "restored", title: `${name} restored` });
      } catch (error: any) {
        showResult({
          type: "error",
          title: "Couldn't restore shop",
          message: error?.message || "Please try again.",
        });
      }
    });

  const handleDelete = (id: string, name: string) => {
    confirm({
      title: `Delete "${name}" permanently?`,
      description:
        "This will permanently remove the supplier and their consent document. It can't be undone.",
      confirmLabel: "Delete",
      variant: "destructive",
      onConfirm: () =>
        track(id, "delete", async () => {
          try {
            await deleteSupplier(id);
            showResult({
              type: "deleted",
              title: "Shop removed",
              message: `${name} and its consent document were permanently removed.`,
            });
          } catch (error: any) {
            showResult({
              type: "error",
              title: "Couldn't remove shop",
              message: error?.message || "Please try again.",
            });
          }
        }),
    });
  };

  if (loading) return <PageSkeleton variant="table" />;

  return (
    <div className="flex w-full flex-col gap-4 p-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">
            {page === "all" ? "Contributor" : pageTitle}
          </h1>
          <p className="text-lg text-muted-foreground">
            Partner shops in Barangay Novaliches Proper.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-10 gap-2 px-3.5"
            disabled={refreshing}
            onClick={() => void handleRefresh()}
          >
            <RefreshCw
              className={`size-4 ${refreshing ? "animate-spin" : ""}`}
            />
            {refreshing ? "Refreshing..." : "Refresh"}
          </Button>
          {page === "all" && canCreate && (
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
      </div>

      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <InputGroup className="h-11 w-full border-none bg-secondary px-3 py-1 xl:max-w-sm">
            <InputGroupAddon className="pl-0">
              <Search className="size-3.5 text-input-addon-foreground" />
            </InputGroupAddon>
            <InputGroupInput
              className="h-full p-0 px-1.5!"
              aria-label="Search shops"
              placeholder="Search by shop, owner, or street..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </InputGroup>
          <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center">
            <FilterDropdown<FrequencyFilter>
              value={frequency}
              onChange={setFrequency}
              options={[
                { value: "all", label: "All frequencies" },
                ...frequencyOptions,
              ]}
            />
            {page === "all" ? (
              <>
                <FilterDropdown<StatusFilter>
                  value={statusFilter}
                  onChange={setStatusFilter}
                  options={[
                    { value: "all", label: "All statuses" },
                    { value: "enrolled", label: "Enrolled" },
                    { value: "candidate", label: "Candidate" },
                    { value: "rejected", label: "Rejected" },
                    { value: "archived", label: "Archived" },
                  ]}
                />
                <FilterDropdown<SourceFilter>
                  value={sourceFilter}
                  onChange={setSourceFilter}
                  options={[
                    { value: "all", label: "All sources" },
                    { value: "web", label: "Website" },
                    { value: "admin", label: "Admin" },
                    { value: "self", label: "Self sign-up" },
                  ]}
                />
              </>
            ) : null}
            {page === "all" ? (
              <SegmentedTabs
                value={view}
                onChange={setView}
                options={viewOptions}
              />
            ) : null}
          </div>
        </div>

        {page === "all" && view === "map" ? (
          <SupplierPinMap suppliers={allRows} />
        ) : page === "all" ? (
          <AllSuppliersTable
            shops={allRows}
            canApprove={canApprove}
            canUpdate={canUpdate}
            canArchive={canArchive}
            canRestore={canRestore}
            canReject={canReject}
            canConsent={canConsent}
            pending={pending}
            onApprove={(s) => approveShop(s, review(s))}
            onReject={(s) => rejectShop(s, review(s))}
            onArchive={(s) => handleArchive(s.id, s.shopName)}
            onRestore={(s) => void handleRestore(s.id, s.shopName)}
            onDelete={(s) => handleDelete(s.id, s.shopName)}
            canDelete={canDelete}
            empty={
              filtered
                ? "No shops match your search, filters, or status."
                : "No shops registered yet."
            }
          />
        ) : (
          <>
            {page === "enrolled" ? (
              <>
                <SectionHeading
                  title="Enrolled shops"
                  count={enrolled.length}
                  note="Approved partners. Pickups can be scheduled for these shops."
                />
                <Table className="min-w-215">
                  <colgroup>
                    <col className="w-[16%]" />
                    <col className="w-[12%]" />
                    <col className="w-[20%]" />
                    <col className="w-[14%]" />
                    <col className="w-[10%]" />
                    <col className="w-[10%]" />
                    <col className="w-[8%]" />
                    <col className="w-[10%]" />
                  </colgroup>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Shop</TableHead>
                      <TableHead>Owner</TableHead>
                      <TableHead>Address</TableHead>
                      <TableHead>Pickup schedule</TableHead>
                      <TableHead>Contact</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>File</TableHead>
                      <TableHead>Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {enrolled.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={8}
                          className="py-10 text-center text-muted-foreground"
                        >
                          {filtered
                            ? "No enrolled shops match your search or filters."
                            : "No enrolled shops yet."}
                        </TableCell>
                      </TableRow>
                    ) : (
                      enrolled.map((s) => (
                        <TableRow key={s.id}>
                          <TableCell className="whitespace-normal">
                            <SupplierLink
                              href={`/suppliers/${s.id}`}
                              className="block truncate font-medium hover:underline"
                            >
                              {s.shopName}
                            </SupplierLink>
                            <p className="truncate text-xs text-muted-foreground">
                              {s.id}
                            </p>
                          </TableCell>
                          {/* 👇 Safely display name */}
                          <TableCell>{displayName(s)}</TableCell>
                          <TableCell className="whitespace-normal">
                            <span className="line-clamp-2">
                              {formatAddress(s) || "—"}
                            </span>
                          </TableCell>
                          <TableCell className="whitespace-normal">
                            <p>{frequencyLabel(s.frequency)}</p>
                            <p className="text-xs text-muted-foreground">
                              {windowLabel(s)}
                            </p>
                          </TableCell>
                          <TableCell className="tabular-nums text-muted-foreground">
                            {s.phone}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={s.status} review={s.review} />
                          </TableCell>
                          <TableCell>
                            {s.consentDocument && canConsent ? (
                              <DocumentViewButton
                                title={`Consent form: ${s.shopName}`}
                                src={`${API_BASE}/suppliers/${encodeURIComponent(s.id)}/consent`}
                                fileName={`consent-${s.id}`}
                                className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"
                              >
                                <FileText className="size-5" />
                              </DocumentViewButton>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                None
                              </span>
                            )}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-nowrap items-center gap-1">
                              <SupplierIconLink
                                supplierId={s.id}
                                icon={Eye}
                                title="See details"
                              />
                              {canUpdate ? (
                                <SupplierIconLink
                                  supplierId={s.id}
                                  icon={Pencil}
                                  title="Update"
                                  edit
                                />
                              ) : null}
                              {canArchive ? (
                                <ActionButton
                                  icon={Archive}
                                  label="Archive"
                                  title="Archive"
                                  tone="muted"
                                  iconOnly
                                  className="text-orange-600 hover:bg-orange-50 hover:text-orange-700 dark:text-orange-400 dark:hover:bg-orange-950/40"
                                  loading={pending[s.id] === "archive"}
                                  disabled={Boolean(pending[s.id])}
                                  onClick={() =>
                                    handleArchive(s.id, s.shopName)
                                  }
                                />
                              ) : null}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </>
            ) : null}

            {page === "candidate" ? (
              <>
                <SectionHeading
                  icon={<ShieldCheck className="size-5 text-primary" />}
                  title="Candidates"
                  count={candidates.length}
                  note="Waiting for an admin to check and approve before they are enrolled."
                />
                <ReviewTable
                  shops={candidates}
                  kind="candidate"
                  canApprove={canApprove}
                  canUpdate={canUpdate}
                  canArchive={canArchive}
                  canReject={canReject}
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
              </>
            ) : null}

            {page === "rejected" ? (
              <>
                <SectionHeading
                  icon={<X className="size-5 text-destructive" />}
                  title="Rejected"
                  count={rejected.length}
                  note="Turned down during review. They can still be approved later."
                />
                <ReviewTable
                  shops={rejected}
                  kind="rejected"
                  canApprove={canApprove}
                  canUpdate={canUpdate}
                  canArchive={canArchive}
                  canReject={canReject}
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
              </>
            ) : null}

            {page === "archive" ? (
              <>
                <SectionHeading
                  icon={<Archive className="size-5 text-muted-foreground" />}
                  title="Archived"
                  count={archivedRows.length}
                  note="Removed from the lists above. Restore them or delete them for good."
                />
                <Table className="min-w-215">
                  <colgroup>
                    <col className="w-[22%]" />
                    <col className="w-[15%]" />
                    <col className="w-[24%]" />
                    <col className="w-[13%]" />
                    <col className="w-[12%]" />
                    <col className="w-[14%]" />
                  </colgroup>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Shop</TableHead>
                      <TableHead>Owner</TableHead>
                      <TableHead>Address</TableHead>
                      <TableHead>Contact</TableHead>
                      <TableHead>Archived on</TableHead>
                      <TableHead>Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {archivedRows.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={6}
                          className="py-10 text-center text-muted-foreground"
                        >
                          {filtered
                            ? "No archived shops match your search or filters."
                            : "No archived shops."}
                        </TableCell>
                      </TableRow>
                    ) : (
                      archivedRows.map((s) => (
                        <TableRow key={s.id}>
                          <TableCell className="whitespace-normal">
                            <SupplierLink
                              href={`/suppliers/${s.id}`}
                              className="block truncate font-medium hover:underline"
                            >
                              {s.shopName}
                            </SupplierLink>
                            <p className="truncate text-xs text-muted-foreground">
                              {s.id}
                            </p>
                          </TableCell>
                          <TableCell>{displayName(s)}</TableCell>
                          <TableCell className="whitespace-normal">
                            <span className="line-clamp-2">
                              {formatAddress(s) || "—"}
                            </span>
                          </TableCell>
                          <TableCell className="tabular-nums text-muted-foreground">
                            {s.phone || "—"}
                          </TableCell>
                          <TableCell>
                            {formatDate(s.archivedAt!.slice(0, 10))}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-nowrap items-center gap-1">
                              <SupplierIconLink
                                supplierId={s.id}
                                icon={Eye}
                                title="See details"
                              />
                              {canRestore || canDelete ? (
                                <MoreOptionsMenu>
                                  {canRestore ? (
                                    <DropdownMenuItem
                                      disabled={Boolean(pending[s.id])}
                                      onClick={() => {
                                        void handleRestore(s.id, s.shopName);
                                      }}
                                    >
                                      <ArchiveRestore className="text-emerald-600 dark:text-emerald-400" />
                                      Restore
                                    </DropdownMenuItem>
                                  ) : null}
                                  {canDelete ? (
                                    <DropdownMenuItem
                                      variant="destructive"
                                      disabled={Boolean(pending[s.id])}
                                      onClick={() =>
                                        handleDelete(s.id, s.shopName)
                                      }
                                    >
                                      <Trash2 className="text-rose-600 dark:text-rose-400" />
                                      Delete
                                    </DropdownMenuItem>
                                  ) : null}
                                </MoreOptionsMenu>
                              ) : null}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </>
            ) : null}
          </>
        )}
        <p className="text-sm text-muted-foreground">
          Showing {visibleCount} {page === "archive" ? "archived " : ""}shop
          {visibleCount === 1 ? "" : "s"}
        </p>
      </div>

      <Drawer
        open={registering}
        title="Register new shop"
        description="Admin registration — verified on submit."
        onClose={() => setRegistering(false)}
      >
        <SupplierForm
          onSubmit={handleRegister}
          onCancel={() => setRegistering(false)}
          busy={submitting}
        />
      </Drawer>
    </div>
  );
}

function AllSuppliersTable({
  shops,
  canApprove,
  canReject,
  canUpdate,
  canArchive,
  canRestore,
  canConsent,
  pending,
  onApprove,
  onReject,
  onArchive,
  onRestore,
  onDelete,
  canDelete,
  empty,
}: {
  shops: Supplier[];
  canApprove: boolean;
  canReject: boolean;
  canUpdate: boolean;
  canArchive: boolean;
  canRestore: boolean;
  canConsent: boolean;
  pending: Record<string, string>;
  onApprove: (supplier: Supplier) => void;
  onReject: (supplier: Supplier) => void;
  onArchive: (supplier: Supplier) => void;
  onRestore: (supplier: Supplier) => void;
  onDelete: (supplier: Supplier) => void;
  canDelete: boolean;
  empty: string;
}) {
  return (
    <Table className="min-w-[1100px]">
      <TableHeader>
        <TableRow>
          <TableHead>Shop</TableHead>
          <TableHead>Owner</TableHead>
          <TableHead>Address</TableHead>
          <TableHead>Pickup schedule</TableHead>
          <TableHead>Contact</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Registered</TableHead>
          <TableHead>Review details</TableHead>
          <TableHead>File</TableHead>
          <TableHead>Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {shops.length === 0 ? (
          <TableRow>
            <TableCell
              colSpan={10}
              className="py-10 text-center text-muted-foreground"
            >
              {empty}
            </TableCell>
          </TableRow>
        ) : (
          shops.map((supplier) => {
            const archived = Boolean(supplier.archivedAt);
            const status = archived
              ? "archived"
              : supplier.status === "enrolled"
                ? "enrolled"
                : supplier.review === "rejected"
                  ? "rejected"
                  : "candidate";
            const missing = missingInfo(supplier);
            const reviewable = supplier.registrationSource !== "admin";
            const details = archived
              ? `Archived on ${formatDate(supplier.archivedAt!.slice(0, 10))}`
              : status === "enrolled"
                ? "Approved partner"
                : status === "rejected"
                  ? supplier.remarks || "No reason provided"
                  : !reviewable
                    ? "Needs consent"
                    : missing.length
                      ? `No ${missing.join(", ")}`
                      : "Complete";

            return (
              <TableRow key={supplier.id}>
                <TableCell className="whitespace-normal">
                  <SupplierLink
                    href={`/suppliers/${supplier.id}`}
                    className="block truncate font-medium hover:underline"
                  >
                    {supplier.shopName}
                  </SupplierLink>
                  <p className="truncate text-xs text-muted-foreground">
                    {supplier.id}
                  </p>
                </TableCell>
                <TableCell>{displayName(supplier)}</TableCell>
                <TableCell className="whitespace-normal">
                  <span className="line-clamp-2">
                    {formatAddress(supplier) || "—"}
                  </span>
                </TableCell>
                <TableCell className="whitespace-normal">
                  <p>{frequencyLabel(supplier.frequency)}</p>
                  <p className="text-xs text-muted-foreground">
                    {windowLabel(supplier)}
                  </p>
                </TableCell>
                <TableCell className="tabular-nums text-muted-foreground">
                  {supplier.phone || "—"}
                </TableCell>
                <TableCell>
                  <StatusBadge
                    status={supplier.status}
                    review={supplier.review}
                    archived={archived}
                  />
                </TableCell>
                <TableCell className="whitespace-normal">
                  <p>
                    {supplier.registeredAt
                      ? formatDate(supplier.registeredAt.slice(0, 10))
                      : "—"}
                  </p>
                  <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    {supplier.registrationSource === "web" ? (
                      <Globe className="size-3" />
                    ) : null}
                    {sourceLabel(supplier)}
                  </p>
                </TableCell>
                <TableCell className="max-w-48 whitespace-normal text-sm">
                  <span
                    className={
                      status === "rejected"
                        ? "text-muted-foreground"
                        : status === "candidate" && missing.length
                          ? "text-amber-700 dark:text-amber-400"
                          : "text-muted-foreground"
                    }
                  >
                    {details}
                  </span>
                </TableCell>
                <TableCell>
                  {supplier.consentDocument && canConsent ? (
                    <DocumentViewButton
                      title={`Consent form: ${supplier.shopName}`}
                      src={`${API_BASE}/suppliers/${encodeURIComponent(supplier.id)}/consent`}
                      fileName={`consent-${supplier.id}`}
                      className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"
                    >
                      <FileText className="size-5" />
                    </DocumentViewButton>
                  ) : (
                    <span className="text-xs text-muted-foreground">None</span>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex flex-nowrap items-center gap-1">
                    <SupplierIconLink
                      supplierId={supplier.id}
                      icon={Eye}
                      title="See details"
                    />
                    {!archived && canUpdate ? (
                      <SupplierIconLink
                        supplierId={supplier.id}
                        icon={Pencil}
                        title="Update"
                        edit
                      />
                    ) : null}
                    {!archived && canArchive ? (
                      <ActionButton
                        icon={Archive}
                        label="Archive"
                        title="Archive"
                        tone="muted"
                        iconOnly
                        className="text-orange-600 hover:bg-orange-50 hover:text-orange-700 dark:text-orange-400 dark:hover:bg-orange-950/40"
                        loading={pending[supplier.id] === "archive"}
                        disabled={Boolean(pending[supplier.id])}
                        onClick={() => onArchive(supplier)}
                      />
                    ) : null}
                    {archived && (canRestore || canDelete) ? (
                      <MoreOptionsMenu>
                        {canRestore ? (
                          <DropdownMenuItem
                            disabled={Boolean(pending[supplier.id])}
                            onClick={() => onRestore(supplier)}
                          >
                            <ArchiveRestore className="text-emerald-600 dark:text-emerald-400" />
                            Restore
                          </DropdownMenuItem>
                        ) : null}
                        {canDelete ? (
                          <DropdownMenuItem
                            variant="destructive"
                            disabled={Boolean(pending[supplier.id])}
                            onClick={() => onDelete(supplier)}
                          >
                            <Trash2 className="text-rose-600 dark:text-rose-400" />
                            Delete
                          </DropdownMenuItem>
                        ) : null}
                      </MoreOptionsMenu>
                    ) : null}
                    {!archived &&
                    status !== "enrolled" &&
                    (canApprove || canReject) &&
                    reviewable ? (
                      <MoreOptionsMenu>
                        {canApprove ? (
                          <DropdownMenuItem
                            disabled={Boolean(pending[supplier.id])}
                            onClick={() => onApprove(supplier)}
                          >
                            <Check className="text-emerald-600 dark:text-emerald-400" />
                            Approve
                          </DropdownMenuItem>
                        ) : null}
                        {canReject && status === "candidate" ? (
                          <DropdownMenuItem
                            disabled={Boolean(pending[supplier.id])}
                            onClick={() => onReject(supplier)}
                          >
                            <X className="text-rose-600 dark:text-rose-400" />
                            Reject
                          </DropdownMenuItem>
                        ) : null}
                      </MoreOptionsMenu>
                    ) : null}
                  </div>
                </TableCell>
              </TableRow>
            );
          })
        )}
      </TableBody>
    </Table>
  );
}

function SupplierIconLink({
  supplierId,
  icon: Icon,
  title,
  edit = false,
}: {
  supplierId: string;
  icon: LucideIcon;
  title: string;
  edit?: boolean;
}) {
  const iconColor = edit
    ? "text-amber-600 dark:text-amber-400"
    : "text-sky-600 dark:text-sky-400";
  return (
    <SupplierLink
      href={`/suppliers/${supplierId}${edit ? "/edit" : ""}`}
      title={title}
      aria-label={title}
      className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none"
    >
      <Icon className={`size-4 ${iconColor}`} />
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
        className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none"
      >
        <MoreHorizontal className="size-4 text-slate-500 dark:text-slate-400" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="astrix-dashboard min-w-44">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SectionHeading({
  title,
  count,
  note,
  icon,
}: {
  title: string;
  count: number;
  note: string;
  icon?: React.ReactNode;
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

const sourceLabel = (s: Supplier) =>
  s.registrationSource === "web"
    ? "Website"
    : s.registrationSource === "admin"
      ? "Admin"
      : "Self sign-up";

function ReviewTable({
  shops,
  kind,
  canApprove,
  canReject,
  canUpdate,
  canArchive,
  pending,
  onApprove,
  onReject,
  onArchive,
  empty,
}: {
  shops: Supplier[];
  kind: "candidate" | "rejected";
  canApprove: boolean;
  canReject: boolean;
  canUpdate: boolean;
  canArchive: boolean;
  pending: Record<string, string>;
  onApprove: (s: Supplier) => void;
  onReject: (s: Supplier) => void;
  onArchive: (s: Supplier) => void;
  empty: string;
}) {
  return (
    <Table className="min-w-215">
      <colgroup>
        <col className="w-[18%]" />
        <col className="w-[13%]" />
        <col className="w-[19%]" />
        <col className="w-[12%]" />
        <col className="w-[12%]" />
        <col className="w-[13%]" />
        <col className="w-[13%]" />
      </colgroup>
      <TableHeader>
        <TableRow>
          <TableHead>Shop</TableHead>
          <TableHead>Owner</TableHead>
          <TableHead>Address</TableHead>
          <TableHead>Contact</TableHead>
          <TableHead>Registered</TableHead>
          <TableHead>{kind === "rejected" ? "Reason" : "To check"}</TableHead>
          <TableHead>Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {shops.length === 0 ? (
          <TableRow>
            <TableCell
              colSpan={7}
              className="py-10 text-center text-muted-foreground"
            >
              {empty}
            </TableCell>
          </TableRow>
        ) : (
          shops.map((s) => {
            const missing = missingInfo(s);
            // Admin-registered shops are verified on entry; they enroll by recording consent.
            const reviewable = s.registrationSource !== "admin";
            return (
              <TableRow key={s.id}>
                <TableCell className="whitespace-normal">
                  <SupplierLink
                    href={`/suppliers/${s.id}`}
                    className="block truncate font-medium hover:underline"
                  >
                    {s.shopName}
                  </SupplierLink>
                  <p className="truncate text-xs text-muted-foreground">
                    {s.id}
                  </p>
                </TableCell>
                <TableCell>{displayName(s)}</TableCell>
                <TableCell className="whitespace-normal">
                  <span className="line-clamp-2">
                    {formatAddress(s) || "—"}
                  </span>
                </TableCell>
                <TableCell className="tabular-nums text-muted-foreground">
                  {s.phone || "—"}
                </TableCell>
                <TableCell className="whitespace-normal">
                  <p>
                    {s.registeredAt
                      ? formatDate(s.registeredAt.slice(0, 10))
                      : "—"}
                  </p>
                  <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    {s.registrationSource === "web" ? (
                      <Globe className="size-3" />
                    ) : null}
                    {sourceLabel(s)}
                  </p>
                </TableCell>
                <TableCell className="whitespace-normal text-sm">
                  {kind === "rejected" ? (
                    <span className="line-clamp-2 text-muted-foreground">
                      {s.remarks || "—"}
                    </span>
                  ) : !reviewable ? (
                    <span className="text-muted-foreground">Needs consent</span>
                  ) : missing.length ? (
                    <span className="text-amber-700 dark:text-amber-400">
                      No {missing.join(", ")}
                    </span>
                  ) : (
                    <span className="text-success">Complete</span>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex flex-nowrap items-center gap-1">
                    <SupplierIconLink
                      supplierId={s.id}
                      icon={Eye}
                      title="See details"
                    />
                    {canUpdate ? (
                      <SupplierIconLink
                        supplierId={s.id}
                        icon={Pencil}
                        title="Update"
                        edit
                      />
                    ) : null}
                    {canArchive ? (
                      <ActionButton
                        icon={Archive}
                        label="Archive"
                        title="Archive"
                        tone="muted"
                        iconOnly
                        className="text-orange-600 hover:bg-orange-50 hover:text-orange-700 dark:text-orange-400 dark:hover:bg-orange-950/40"
                        loading={pending[s.id] === "archive"}
                        disabled={Boolean(pending[s.id])}
                        onClick={() => onArchive(s)}
                      />
                    ) : null}
                    {(canApprove || canReject) && reviewable ? (
                      <MoreOptionsMenu>
                        {canApprove ? (
                          <DropdownMenuItem
                            disabled={Boolean(pending[s.id])}
                            onClick={() => onApprove(s)}
                          >
                            <Check className="text-emerald-600 dark:text-emerald-400" />
                            Approve
                          </DropdownMenuItem>
                        ) : null}
                        {canReject && kind === "candidate" ? (
                          <DropdownMenuItem
                            disabled={Boolean(pending[s.id])}
                            onClick={() => onReject(s)}
                          >
                            <X className="text-rose-600 dark:text-rose-400" />
                            Reject
                          </DropdownMenuItem>
                        ) : null}
                      </MoreOptionsMenu>
                    ) : null}
                  </div>
                </TableCell>
              </TableRow>
            );
          })
        )}
      </TableBody>
    </Table>
  );
}
