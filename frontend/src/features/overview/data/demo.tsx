import { lazy, Suspense, type ReactNode } from "react";
import DashboardLayout from "../../dashboard-shell/dashboard-layout";
import {
  DashboardNavigationProvider,
  useDashboardNavigation,
} from "../../dashboard-shell/components/navigation";
import { DashboardLink } from "../../dashboard-shell/components/navigation";
import { NotFound } from "@/shared/ui/not-found";
import { Button } from "@/shared/ui/button";
import { ThemeProvider } from "../../dashboard-shell/components/theme-provider";
import { useAuth } from "@/features/auth/context/auth-context";

// 👇 These two imports fix the error
import { canAccessPath } from "@/features/auth/permissions";
import { AccessDenied } from "@/features/auth/access-denied";
import { PageSkeleton } from "@/shared/ui/page-skeleton";
import { ChunkErrorBoundary } from "@/shared/ui/chunk-error-boundary";

// Each page is fetched when it is first opened, so the first load stays small.
const AccountManagementContent = lazy(() =>
  import("../../accounts/accounts-content").then((m) => ({
    default: m.AccountManagementContent,
  })),
);
const AccountDetailsPage = lazy(() =>
  import("../../accounts/accounts-content").then((m) => ({
    default: m.AccountDetailsPage,
  })),
);
const DeletedAccountsPage = lazy(() =>
  import("@/features/accounts/deleted-accounts-page").then((m) => ({
    default: m.DeletedAccountsPage,
  })),
);
const SecurityContent = lazy(() =>
  import("../../security/security-content").then((m) => ({
    default: m.SecurityContent,
  })),
);
const SecurityDocument = lazy(() =>
  import("../../security/security-document").then((m) => ({
    default: m.SecurityDocument,
  })),
);
const ReportsContent = lazy(() =>
  import("../../reports/reports-content").then((m) => ({
    default: m.ReportsContent,
  })),
);
const DashboardContent = lazy(() =>
  import("../dashboard-content").then((m) => ({ default: m.DashboardContent })),
);
const ProfilePage = lazy(() =>
  import("@/features/profile/profile-page").then((m) => ({
    default: m.ProfilePage,
  })),
);
const InventoryContent = lazy(() =>
  import("@/features/inventory/pages/inventory-content").then((m) => ({
    default: m.InventoryContent,
  })),
);
const InventoryViewPage = lazy(() =>
  import("@/features/inventory/pages/inventory-view-page").then((m) => ({
    default: m.InventoryViewPage,
  })),
);
const MachineContent = lazy(() =>
  import("@/features/machine/pages/machine-content.tsx").then((m) => ({
    default: m.MachineContent,
  })),
);
const CompostingContent = lazy(() =>
  import("@/features/composting/pages/composting-content").then((m) => ({
    default: m.CompostingContent,
  })),
);
const SuppliersContent = lazy(() =>
  import("@/features/suppliers/pages/suppliers-content.tsx").then((m) => ({
    default: m.SuppliersContent,
  })),
);
const SupplierProfilePage = lazy(() =>
  import("@/features/suppliers/pages/supplier-profile-page.tsx").then((m) => ({
    default: m.SupplierProfilePage,
  })),
);
const PickupScheduleView = lazy(() =>
  import("@/features/suppliers/pages/pickup-schedule-view").then((m) => ({
    default: m.PickupScheduleView,
  })),
);
const PickupTrackingView = lazy(() =>
  import("@/features/suppliers/pages/pickup-tracking-view").then((m) => ({
    default: m.PickupTrackingView,
  })),
);

function DashboardRoute() {
  const { pathname } = useDashboardNavigation();
  const { user } = useAuth();

  let content: ReactNode;

  if (pathname === "/") {
    content = <DashboardContent />;
  } else if (pathname === "/profile") {
    content = <ProfilePage />;
  } else if (pathname === "/accounts") {
    content = <AccountManagementContent key={pathname} roleFilter="all" />;
  } else if (pathname === "/accounts/superadmin") {
    content = (
      <AccountManagementContent key={pathname} roleFilter="superadmin" />
    );
  } else if (pathname === "/accounts/admin") {
    content = <AccountManagementContent key={pathname} roleFilter="admin" />;
  } else if (pathname === "/accounts/operator") {
    content = <AccountManagementContent key={pathname} roleFilter="operator" />;
  } else if (pathname === "/accounts/staff") {
    content = <AccountManagementContent key={pathname} roleFilter="staff" />;
  } else if (pathname === "/security") {
    content = <SecurityContent />;
  } else if (pathname === "/security/document") {
    content = <SecurityDocument />;
  } else if (pathname === "/accounts/permissions") {
    content = <AccountManagementContent key={pathname} roleFilter="all" />;
  } else if (pathname === "/accounts/deleted") {
    content = <DeletedAccountsPage />;
  } else if (pathname.startsWith("/accounts/")) {
    content = (
      <AccountDetailsPage
        key={pathname}
        accountId={decodeURIComponent(pathname.slice("/accounts/".length))}
      />
    );
  } else if (pathname === "/inventory") {
    content = <InventoryContent />;
  } else if (pathname === "/inventory/overview") {
    content = <InventoryContent />;
  } else if (pathname.startsWith("/inventory/")) {
    content = <InventoryViewPage tab={pathname.split("/")[2]} />;
  } else if (pathname === "/suppliers") {
    content = <SuppliersContent page="all" />;
  } else if (
    [
      "/suppliers/enrolled",
      "/suppliers/candidate",
      "/suppliers/rejected",
      "/suppliers/archive",
    ].includes(pathname)
  ) {
    content = (
      <SuppliersContent
        page={
          pathname.split("/")[2] as
            | "enrolled"
            | "candidate"
            | "rejected"
            | "archive"
        }
      />
    );
  } else if (pathname === "/suppliers/schedule") {
    content = <PickupScheduleView tab="overview" />;
  } else if (pathname === "/suppliers/schedule/overview") {
    content = <PickupScheduleView tab="overview" />;
  } else if (pathname === "/suppliers/schedule/upcoming") {
    content = <PickupScheduleView tab="upcoming" />;
  } else if (pathname === "/suppliers/schedule/overdue") {
    content = <PickupScheduleView tab="overdue" />;
  } else if (pathname === "/suppliers/schedule/archive") {
    content = <PickupScheduleView tab="archive" />;
  } else if (pathname === "/suppliers/tracking") {
    content = <PickupTrackingView />;
  } else if (pathname.startsWith("/suppliers/") && pathname.endsWith("/edit")) {
    content = (
      <SupplierProfilePage supplierId={pathname.split("/")[2]} openEdit />
    );
  } else if (pathname.startsWith("/suppliers/")) {
    content = <SupplierProfilePage supplierId={pathname.split("/")[2]} />;
  } else if (pathname === "/reports" || pathname.startsWith("/reports/")) {
    content = <ReportsContent category={pathname.split("/")[2]} />;
  } else if (pathname === "/machine") {
    content = <MachineContent />;
  } else if (pathname === "/composting") {
    content = <CompostingContent />;
  } else {
    // Unknown sections get the 404 page.
    content = (
      <NotFound
        path={pathname}
        action={
          <Button
            render={<DashboardLink href="/" />}
            nativeButton={false}
            className="h-10 px-5"
          >
            Back to dashboard
          </Button>
        }
      />
    );
  }

  // Role check. The server enforces the same rules on every API call.
  if (user && !canAccessPath(user, pathname)) content = <AccessDenied />;

  return (
    <DashboardLayout>
      <ChunkErrorBoundary>
        <Suspense fallback={<PageSkeleton variant="cards" />}>
          {content}
        </Suspense>
      </ChunkErrorBoundary>
    </DashboardLayout>
  );
}

export default function AstrixDashboardDemo() {
  return (
    <ThemeProvider>
      <DashboardNavigationProvider>
        <DashboardRoute />
      </DashboardNavigationProvider>
    </ThemeProvider>
  );
}
