import { API_BASE } from "@/lib/api";
import { Archive, FileText } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/ui/table";
import { DocumentViewButton } from "@/shared/ui/document-viewer";
import {
  displayName,
  formatAddress,
  frequencyLabel,
  windowLabel,
  type Supplier,
} from "../data/suppliers-data";
import { ActionButton } from "./action-button";
import { SectionHeading } from "./section-heading";
import { StatusBadge } from "./supplier-shared";
import { SupplierLink } from "./supplier-link";

export function EnrolledSuppliersTable({
  shops,
  total,
  filtered,
  canEdit,
  pending,
  onArchive,
}: {
  shops: Supplier[];
  total: number;
  filtered: boolean;
  canEdit: boolean;
  pending: Record<string, string>;
  onArchive: (id: string, name: string) => void;
}) {
  return (
    <>
      <SectionHeading
        title="Enrolled shops"
        count={total}
        note="Approved partners. Pickups can be scheduled for these shops."
      />
      <div className="max-h-[58vh] min-h-0 overflow-auto rounded-lg border border-border">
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
        <TableHeader className="sticky top-0 z-10 bg-background">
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
          {shops.length === 0 ? (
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
            shops.map((s) => (
              <TableRow key={s.id}>
                <TableCell className="whitespace-normal">
                  <SupplierLink
                    href={`/suppliers/${s.id}`}
                    className="block truncate font-medium hover:underline"
                  >
                    {s.shopName}
                  </SupplierLink>
                  <p className="truncate text-xs text-muted-foreground">{s.id}</p>
                </TableCell>
                <TableCell>{displayName(s)}</TableCell>
                <TableCell className="whitespace-normal">
                  <span className="line-clamp-2">{formatAddress(s) || "—"}</span>
                </TableCell>
                <TableCell className="whitespace-normal">
                  <p>{frequencyLabel(s.frequency)}</p>
                  <p className="text-xs text-muted-foreground">{windowLabel(s)}</p>
                </TableCell>
                <TableCell className="tabular-nums text-muted-foreground">
                  {s.phone}
                </TableCell>
                <TableCell>
                  <StatusBadge status={s.status} review={s.review} />
                </TableCell>
                <TableCell>
                  {s.consentDocument && canEdit ? (
                    <DocumentViewButton
                      title={`Consent form: ${s.shopName}`}
                      src={`${API_BASE}/suppliers/${encodeURIComponent(s.id)}/consent`}
                      fileName={`consent-${s.id}`}
                      className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"
                    >
                      <FileText className="size-5" /> View
                    </DocumentViewButton>
                  ) : (
                    <span className="text-xs text-muted-foreground">None</span>
                  )}
                </TableCell>
                <TableCell>
                  {canEdit && (
                    <ActionButton
                      icon={Archive}
                      label="Archive"
                      tone="muted"
                      loading={pending[s.id] === "archive"}
                      disabled={Boolean(pending[s.id])}
                      onClick={() => onArchive(s.id, s.shopName)}
                    />
                  )}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
      </div>
    </>
  );
}
