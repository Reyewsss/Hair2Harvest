import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/ui/table";
import { formatDate } from "@/features/inventory/data/inventory-data";
import {
  displayName,
  formatAddress,
  type Supplier,
} from "../data/suppliers-data";
import { ActionButton } from "./action-button";
import { SectionHeading } from "./section-heading";
import { SupplierLink } from "./supplier-link";

export function ArchivedSuppliersTable({
  shops,
  total,
  filtered,
  canEdit,
  canDelete,
  pending,
  onRestore,
  onDelete,
}: {
  shops: Supplier[];
  total: number;
  filtered: boolean;
  canEdit: boolean;
  canDelete: boolean;
  pending: Record<string, string>;
  onRestore: (id: string, name: string) => void;
  onDelete: (id: string, name: string) => void;
}) {
  return (
    <>
      <SectionHeading
        icon={<Archive className="size-5 text-muted-foreground" />}
        title="Archived"
        count={total}
        note="Removed from the lists above. Restore them or delete them for good."
      />
      <div className="max-h-[58vh] min-h-0 overflow-auto rounded-lg border border-border">
      <Table className="min-w-215">
        <colgroup>
          <col className="w-[22%]" />
          <col className="w-[15%]" />
          <col className="w-[24%]" />
          <col className="w-[13%]" />
          <col className="w-[12%]" />
          <col className="w-[14%]" />
        </colgroup>
        <TableHeader className="sticky top-0 z-10 bg-background">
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
          {shops.length === 0 ? (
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
                <TableCell className="tabular-nums text-muted-foreground">
                  {s.phone || "—"}
                </TableCell>
                <TableCell>{formatDate(s.archivedAt!.slice(0, 10))}</TableCell>
                <TableCell>
                  {canEdit && (
                    <div className="flex flex-nowrap items-center gap-1">
                      <ActionButton
                        icon={ArchiveRestore}
                        label="Restore"
                        tone="success"
                        loading={pending[s.id] === "restore"}
                        disabled={Boolean(pending[s.id])}
                        onClick={() => {
                          void onRestore(s.id, s.shopName);
                        }}
                      />
                      {canDelete && (
                        <ActionButton
                          icon={Trash2}
                          label="Delete"
                          tone="danger"
                          loading={pending[s.id] === "delete"}
                          disabled={Boolean(pending[s.id])}
                          onClick={() => onDelete(s.id, s.shopName)}
                        />
                      )}
                    </div>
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
