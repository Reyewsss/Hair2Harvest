import type { ReactNode } from "react";
import { Archive, Check, Globe, X } from "lucide-react";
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
import { missingInfo } from "./review-panel";
import { SectionHeading } from "./section-heading";
import { SupplierLink } from "./supplier-link";

const sourceLabel = (s: Supplier) =>
  s.registrationSource === "web"
    ? "Website"
    : s.registrationSource === "admin"
      ? "Admin"
      : "Self sign-up";

/** Table shared by the Candidates and Rejected section pages. */
export function ReviewSuppliersTable({
  shops,
  total,
  kind,
  title,
  note,
  icon,
  canApprove,
  canEdit,
  pending,
  onApprove,
  onReject,
  onArchive,
  empty,
}: {
  shops: Supplier[];
  total: number;
  kind: "candidate" | "rejected";
  title: string;
  note: string;
  icon: ReactNode;
  canApprove: boolean;
  canEdit: boolean;
  pending: Record<string, string>;
  onApprove: (s: Supplier) => void;
  onReject: (s: Supplier) => void;
  onArchive: (s: Supplier) => void;
  empty: string;
}) {
  return (
    <>
      <SectionHeading title={title} count={total} note={note} icon={icon} />
      <div className="max-h-[58vh] min-h-0 overflow-auto rounded-lg border border-border">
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
        <TableHeader className="sticky top-0 z-10 bg-background">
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
                    <p className="truncate text-xs text-muted-foreground">{s.id}</p>
                  </TableCell>
                  <TableCell>{displayName(s)}</TableCell>
                  <TableCell className="whitespace-normal">
                    <span className="line-clamp-2">{formatAddress(s) || "—"}</span>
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
                      {canApprove && reviewable ? (
                        <>
                          <ActionButton
                            icon={Check}
                            label="Approve"
                            tone="success"
                            loading={pending[s.id] === "approve"}
                            disabled={Boolean(pending[s.id])}
                            onClick={() => onApprove(s)}
                          />
                          {kind === "candidate" ? (
                            <ActionButton
                              icon={X}
                              label="Reject"
                              tone="muted"
                              loading={pending[s.id] === "reject"}
                              disabled={Boolean(pending[s.id])}
                              onClick={() => onReject(s)}
                            />
                          ) : null}
                        </>
                      ) : (
                        <SupplierLink
                          href={`/suppliers/${s.id}`}
                          className="inline-flex h-8 items-center rounded-md px-2.5 text-sm font-medium text-primary transition-colors hover:bg-primary/10"
                        >
                          Open
                        </SupplierLink>
                      )}
                      {canEdit ? (
                        <ActionButton
                          icon={Archive}
                          label="Archive"
                          tone="muted"
                          loading={pending[s.id] === "archive"}
                          disabled={Boolean(pending[s.id])}
                          onClick={() => onArchive(s)}
                        />
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
      </div>
    </>
  );
}
