export const ACCOUNTS_HREF = "/accounts";

export const accountsTabs = [
  { value: "permissions", label: "Permissions", href: `${ACCOUNTS_HREF}/permissions` },
  { value: "deleted", label: "Recently Deleted", href: `${ACCOUNTS_HREF}/deleted` },
];

export const getActiveAccountTab = (pathname: string) =>
  accountsTabs.find((tab) => tab.href === pathname)?.value ?? null;

export const isAccountSection = (pathname: string) =>
  pathname === ACCOUNTS_HREF || pathname.startsWith(`${ACCOUNTS_HREF}/`);