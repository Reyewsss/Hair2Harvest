// frontend/src/features/suppliers/data/supplier-tabs.ts

export const SUPPLIER_HREF = "/suppliers";

/** The four Contributor sections that now have dedicated pages. */
export type SupplierSection = "enrolled" | "candidates" | "rejected" | "archived";

export const supplierSectionMeta: Record<
  SupplierSection,
  { title: string; href: string; note: string }
> = {
  enrolled: {
    title: "Enrolled shops",
    href: "/suppliers/enrolled",
    note: "Approved partners. Pickups can be scheduled for these shops.",
  },
  candidates: {
    title: "Candidates",
    href: "/suppliers/candidates",
    note: "Waiting for an admin to check and approve before they are enrolled.",
  },
  rejected: {
    title: "Rejected",
    href: "/suppliers/rejected",
    note: "Turned down during review. They can still be approved later.",
  },
  archived: {
    title: "Archived",
    href: "/suppliers/archived",
    note: "Removed from the lists above. Restore them or delete them for good.",
  },
};

export const supplierTabs = [
  { value: "overview", label: "Overview", href: "/suppliers" },
  { value: "enrolled", label: "Enrolled shops", href: "/suppliers/enrolled" },
  { value: "candidates", label: "Candidates", href: "/suppliers/candidates" },
  { value: "rejected", label: "Rejected", href: "/suppliers/rejected" },
  { value: "archived", label: "Archived", href: "/suppliers/archived" },
  { value: "schedule", label: "Schedule", href: "/suppliers/schedule" },
  { value: "tracking", label: "Track", href: "/suppliers/tracking" },
];

export const isSupplierSectionKey = (value: string): value is SupplierSection =>
  Object.prototype.hasOwnProperty.call(supplierSectionMeta, value);

export const getActiveSupplierTab = (pathname: string) => {
  // Match the specific sub-routes
  const tab = supplierTabs.find((t) => t.href === pathname);
  return tab ? tab.value : null;
};

export const isSupplierSection = (pathname: string) =>
  pathname.startsWith(SUPPLIER_HREF);
