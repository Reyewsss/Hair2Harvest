import { lazy, Suspense, type ReactNode } from "react";
import DashboardLayout from "../../dashboard-shell/dashboard-layout";
import {
  DashboardNavigationProvider,
  useDashboardNavigation,
} from "../../dashboard-shell/components/navigation";
import {
  DashboardLink,
} from "../../dashboard-shell/components/navigation";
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
const AccountManagementContent = lazy(() => import("../../accounts/accounts-content").then((m) => ({ default: m.AccountManagementContent })));
const SecurityContent = lazy(() => import("../../security/security-content").then((m) => ({ default: m.SecurityContent })));
const SecurityDocument = lazy(() => import("../../security/security-document").then((m) => ({ default: m.SecurityDocument })));
const ReportsContent = lazy(() => import("../../reports/reports-content").then((m) => ({ default: m.ReportsContent })));
const DashboardContent = lazy(() => import("../dashboard-content").then((m) => ({ default: m.DashboardContent })));
const ProfilePage = lazy(() => import("@/features/profile/profile-page").then((m) => ({ default: m.ProfilePage })));
const InventoryContent = lazy(() => import("@/features/inventory/pages/inventory-content").then((m) => ({ default: m.InventoryContent })));
const InventoryViewPage = lazy(() => import("@/features/inventory/pages/inventory-view-page").then((m) => ({ default: m.InventoryViewPage })));
const MachineContent = lazy(() => import("@/features/machine/pages/machine-content.tsx").then((m) => ({ default: m.MachineContent })));
const CompostingContent = lazy(() => import("@/features/composting/pages/composting-content").then((m) => ({ default: m.CompostingContent })));
const SuppliersLandingPage = lazy(() => import("@/features/suppliers/pages/suppliers-landing-page").then((m) => ({ default: m.SuppliersLandingPage })));
const EnrolledSuppliersPage = lazy(() => import("@/features/suppliers/pages/enrolled-suppliers-page").then((m) => ({ default: m.EnrolledSuppliersPage })));
const CandidateSuppliersPage = lazy(() => import("@/features/suppliers/pages/candidate-suppliers-page").then((m) => ({ default: m.CandidateSuppliersPage })));
const RejectedSuppliersPage = lazy(() => import("@/features/suppliers/pages/rejected-suppliers-page").then((m) => ({ default: m.RejectedSuppliersPage })));
const ArchivedSuppliersPage = lazy(() => import("@/features/suppliers/pages/archived-suppliers-page").then((m) => ({ default: m.ArchivedSuppliersPage })));
const SupplierProfilePage = lazy(() => import("@/features/suppliers/pages/supplier-profile-page.tsx").then((m) => ({ default: m.SupplierProfilePage })));
const ScheduleTodayPage = lazy(() => import("@/features/suppliers/pages/schedule-today-page").then((m) => ({ default: m.ScheduleTodayPage })));
const ScheduleUpcomingPage = lazy(() => import("@/features/suppliers/pages/schedule-upcoming-page").then((m) => ({ default: m.ScheduleUpcomingPage })));
const ScheduleOldRecordsPage = lazy(() => import("@/features/suppliers/pages/schedule-old-records-page").then((m) => ({ default: m.ScheduleOldRecordsPage })));
const ScheduleArchivedPage = lazy(() => import("@/features/suppliers/pages/schedule-archived-page").then((m) => ({ default: m.ScheduleArchivedPage })));
const PickupTrackingView = lazy(() => import("@/features/suppliers/pages/pickup-tracking-view").then((m) => ({ default: m.PickupTrackingView })));

function DashboardRoute() {
  const { pathname } = useDashboardNavigation();
  const { user } = useAuth();

  let content: ReactNode;

  if (pathname === "/") {
    content = <DashboardContent />;
  } else if (pathname === "/profile") {
    content = <ProfilePage />;
  } else if (pathname === "/accounts") {
    content = <AccountManagementContent />;
  } else if (pathname === "/security") {
    content = <SecurityContent />;
  } else if (pathname === "/security/document") {
    content = <SecurityDocument />;
  } else if (pathname === "/inventory") {
    content = <InventoryContent />;
  } else if (pathname.startsWith("/inventory/")) {
    content = <InventoryViewPage tab={pathname.split("/")[2]} />;
  } else if (pathname === "/suppliers") {
    content = <SuppliersLandingPage />;
  } else if (pathname === "/suppliers/enrolled") {
    content = <EnrolledSuppliersPage />;
  } else if (pathname === "/suppliers/candidates") {
    content = <CandidateSuppliersPage />;
  } else if (pathname === "/suppliers/rejected") {
    content = <RejectedSuppliersPage />;
  } else if (pathname === "/suppliers/archived") {
    content = <ArchivedSuppliersPage />;
  } else if (pathname === "/schedule" || pathname === "/suppliers/schedule") {
    content = <ScheduleTodayPage />;
  } else if (pathname === "/schedule/upcoming") {
    content = <ScheduleUpcomingPage />;
  } else if (pathname === "/schedule/old-records") {
    content = <ScheduleOldRecordsPage />;
  } else if (pathname === "/schedule/archived") {
    content = <ScheduleArchivedPage />;
  } else if (pathname === "/track" || pathname === "/suppliers/tracking") {
    content = <PickupTrackingView />;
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
          <Button render={<DashboardLink href="/" />} nativeButton={false} className="h-10 px-5">
            Back to dashboard
          </Button>
        }
      />
    );
  }

  // Role check. The server enforces the same rules on every API call.
  if (user && !canAccessPath(user.role, pathname)) content = <AccessDenied />;

  return (
    <DashboardLayout>
      <ChunkErrorBoundary>
        <Suspense fallback={<PageSkeleton variant="cards" />}>{content}</Suspense>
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
