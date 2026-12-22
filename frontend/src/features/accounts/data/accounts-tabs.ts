export const ACCOUNTS_HREF = "/accounts";

export const accountsTabs = [
  { value: "all", label: "All", href: ACCOUNTS_HREF },
  { value: "superadmin", label: "Super Admin", href: `${ACCOUNTS_HREF}/superadmin` },
  { value: "admin", label: "Admin", href: `${ACCOUNTS_HREF}/admin` },
  { value: "operator", label: "Operator", href: `${ACCOUNTS_HREF}/operator` },
  { value: "staff", label: "Staff", href: `${ACCOUNTS_HREF}/staff` },
];

export const getActiveAccountTab = (pathname: string) =>
  accountsTabs.find((tab) => tab.href === pathname)?.value ?? null;

export const isAccountSection = (pathname: string) =>
  pathname === ACCOUNTS_HREF || pathname.startsWith(`${ACCOUNTS_HREF}/`);