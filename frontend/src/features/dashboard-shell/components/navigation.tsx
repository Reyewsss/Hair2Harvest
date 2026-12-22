import {
  createContext,
  useContext,
  useMemo,
  type AnchorHTMLAttributes,
  type ReactNode,
} from "react";
import { Link, useLocation, useNavigate } from "react-router";

type DashboardNavigation = {
  pathname: string;
  navigate: (pathname: string) => void;
};

const DashboardNavigationContext = createContext<DashboardNavigation | null>(
  null,
);

export function DashboardNavigationProvider({
  children,
}: {
  children: ReactNode;
}) {
  const location = useLocation();
  const routerNavigate = useNavigate();
  const pathname =
    location.pathname.slice("/dashboard".length).replace(/\/+$/, "") || "/";
  const value = useMemo(
    () => ({
      pathname,
      navigate: (href: string) => routerNavigate(toDashboardPath(href)),
    }),
    [pathname, routerNavigate],
  );

  return (
    <DashboardNavigationContext.Provider value={value}>
      {children}
    </DashboardNavigationContext.Provider>
  );
}

function toDashboardPath(href: string) {
  if (href === "" || href === "/") return "/dashboard/overview";
  if (href === "/dashboard" || href.startsWith("/dashboard/")) return href;
  return `/dashboard${href.startsWith("/") ? href : `/${href}`}`;
}

export function useDashboardNavigation() {
  const context = useContext(DashboardNavigationContext);

  if (!context) {
    throw new Error(
      "useDashboardNavigation must be used within DashboardNavigationProvider",
    );
  }

  return context;
}

export function DashboardLink({
  href,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return <Link to={toDashboardPath(href)} {...props} />;
}
