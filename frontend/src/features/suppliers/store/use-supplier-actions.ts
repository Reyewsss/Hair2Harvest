import { useState } from "react";
import { useCan } from "@/features/auth/access";
import { useAuth } from "@/features/auth/context/auth-context";
import { confirm } from "@/shared/ui/modal";
import { isDuplicateError, showResult } from "@/shared/ui/result-modal";
import {
  DOCUMENT_RULE,
  formatBytes,
  validateFile,
} from "@/lib/upload-validation";
import type { Supplier } from "../data/suppliers-data";
import { useSuppliers } from "./suppliers-store";

/**
 * Shared write actions for every Contributor screen. Extracted from the
 * original all-in-one SuppliersContent so each section page behaves identically.
 */
export function useSupplierActions() {
  const {
    allSuppliers,
    addSupplier,
    archiveSupplier,
    restoreSupplier,
    deleteSupplier,
    reviewSupplier,
  } = useSuppliers();
  const { user } = useAuth();
  const canEdit = useCan("suppliers:edit");
  const canApprove = useCan("suppliers:approve");
  const canDelete = user?.role === "superadmin";

  // Paged tables and sidebar badges listen for this so they refresh after writes.
  const notifyChanged = () =>
    window.dispatchEvent(new Event("suppliers:changed"));

  const [registering, setRegistering] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // shop id -> the action running on it; drives the per-row spinner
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

  const review =
    (s: Supplier) => (status: "approved" | "rejected", remarks?: string) =>
      track(s.id, status === "approved" ? "approve" : "reject", async () => {
        const updated = await reviewSupplier(s.id, status, remarks);
        notifyChanged();
        return updated;
      });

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
      notifyChanged();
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
            notifyChanged();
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
        notifyChanged();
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
            notifyChanged();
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

  return {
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
  };
}
