// frontend/src/features/suppliers/data/supplier-tabs.ts

export const SUPPLIER_HREF = "/suppliers";
export const SCHEDULE_HREF = "/suppliers/schedule";

export const supplierTabs = [
  { value: "all", label: "All", href: "/suppliers" },
  { value: "enrolled", label: "Enrolled", href: "/suppliers/enrolled" },
  { value: "candidate", label: "Candidate", href: "/suppliers/candidate" },
  { value: "rejected", label: "Rejected", href: "/suppliers/rejected" },
  { value: "archive", label: "Archive", href: "/suppliers/archive" },
];

export const scheduleTabs = [
  { value: "overview", label: "Overview", href: `${SCHEDULE_HREF}/overview` },
  { value: "upcoming", label: "Upcoming", href: `${SCHEDULE_HREF}/upcoming` },
  { value: "overdue", label: "Overdue", href: `${SCHEDULE_HREF}/overdue` },
  { value: "archive", label: "Archive", href: `${SCHEDULE_HREF}/archive` },
];

export const getActiveSupplierTab = (pathname: string) => {
  // Match the specific sub-routes
  const tab = supplierTabs.find((t) => t.href === pathname);
  return tab ? tab.value : null;
};

export const isSupplierSection = (pathname: string) => {
  return (
    pathname.startsWith(SUPPLIER_HREF) &&
    !pathname.startsWith(SCHEDULE_HREF) &&
    pathname !== "/suppliers/tracking"
  );
};

export const getActiveScheduleTab = (pathname: string) => {
  if (pathname === SCHEDULE_HREF) return "overview";
  return scheduleTabs.find((tab) => tab.href === pathname)?.value ?? null;
};

export const isScheduleSection = (pathname: string) =>
  pathname === SCHEDULE_HREF || pathname.startsWith(`${SCHEDULE_HREF}/`);