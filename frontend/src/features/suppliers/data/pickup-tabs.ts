// Sidebar structure for the top-level Schedule section.
// Each entry is a dedicated page; "today" is the overview/landing page.

export const SCHEDULE_HREF = "/schedule";
export const TRACK_HREF = "/track";

export type PickupSection =
  | "today"
  | "upcoming"
  | "old-records"
  | "archived";

export const pickupSectionMeta: Record<
  PickupSection,
  { title: string; href: string; note: string }
> = {
  today: {
    title: "Today's Route",
    href: "/schedule",
    note: "Pickups for the selected date, with staff assignment.",
  },
  upcoming: {
    title: "Upcoming Schedule",
    href: "/schedule/upcoming",
    note: "Active pickups scheduled on other dates.",
  },
  "old-records": {
    title: "Old Records",
    href: "/schedule/old-records",
    note: "Completed and past pickups across all dates.",
  },
  archived: {
    title: "Archived",
    href: "/schedule/archived",
    note: "Cancelled pickups. Restore or delete them for good.",
  },
};

export const pickupTabs = [
  { value: "today", label: "Today's Route", href: "/schedule" },
  { value: "upcoming", label: "Upcoming Schedule", href: "/schedule/upcoming" },
  { value: "old-records", label: "Old Records", href: "/schedule/old-records" },
  { value: "archived", label: "Archived", href: "/schedule/archived" },
];

export const getActivePickupTab = (pathname: string) =>
  pickupTabs.find((tab) => tab.href === pathname)?.value ?? null;

export const isPickupSection = (pathname: string) =>
  pathname.startsWith(SCHEDULE_HREF);
