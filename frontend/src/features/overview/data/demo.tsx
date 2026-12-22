import { lazy, Suspense } from "react";
import { Navigate, Route, Routes, useParams } from "react-router";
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

  return (
    <DashboardLayout>
      <ChunkErrorBoundary>
        <Suspense fallback={<PageSkeleton variant="cards" />}>
          {user && !canAccessPath(user, pathname) ? (
            <AccessDenied />
          ) : (
            <Routes>
              <Route
                index
                element={<Navigate to="/dashboard/overview" replace />}
              />
              <Route path="overview" element={<DashboardContent />} />
              <Route path="profile" element={<ProfilePage />} />
              <Route
                path="accounts"
                element={
                  <AccountManagementContent key={pathname} roleFilter="all" />
                }
              />
              <Route
                path="accounts/superadmin"
                element={
                  <AccountManagementContent
                    key={pathname}
                    roleFilter="superadmin"
                  />
                }
              />
              <Route
                path="accounts/admin"
                element={
                  <AccountManagementContent key={pathname} roleFilter="admin" />
                }
              />
              <Route
                path="accounts/operator"
                element={
                  <AccountManagementContent
                    key={pathname}
                    roleFilter="operator"
                  />
                }
              />
              <Route
                path="accounts/staff"
                element={
                  <AccountManagementContent key={pathname} roleFilter="staff" />
                }
              />
              <Route
                path="accounts/permissions"
                element={
                  <AccountManagementContent key={pathname} roleFilter="all" />
                }
              />
              <Route path="accounts/deleted" element={<DeletedAccountsPage />} />
              <Route
                path="accounts/:accountRef"
                element={<AccountDetailsRoute />}
              />
              <Route path="security" element={<SecurityContent />} />
              <Route path="security/document" element={<SecurityDocument />} />
              <Route path="inventory" element={<InventoryContent />} />
              <Route path="inventory/overview" element={<InventoryContent />} />
              <Route
                path="inventory/:tab/*"
                element={<InventoryTabRoute />}
              />
              <Route
                path="suppliers"
                element={<SuppliersContent page="all" />}
              />
              <Route
                path="suppliers/enrolled"
                element={<SuppliersContent page="enrolled" />}
              />
              <Route
                path="suppliers/candidate"
                element={<SuppliersContent page="candidate" />}
              />
              <Route
                path="suppliers/rejected"
                element={<SuppliersContent page="rejected" />}
              />
              <Route
                path="suppliers/archive"
                element={<SuppliersContent page="archive" />}
              />
              <Route
                path="suppliers/schedule"
                element={<PickupScheduleView tab="overview" />}
              />
              <Route
                path="suppliers/schedule/overview"
                element={<PickupScheduleView tab="overview" />}
              />
              <Route
                path="suppliers/schedule/upcoming"
                element={<PickupScheduleView tab="upcoming" />}
              />
              <Route
                path="suppliers/schedule/overdue"
                element={<PickupScheduleView tab="overdue" />}
              />
              <Route
                path="suppliers/schedule/archive"
                element={<PickupScheduleView tab="archive" />}
              />
              <Route
                path="suppliers/tracking"
                element={<PickupTrackingView />}
              />
              <Route
                path="suppliers/:supplierId/edit"
                element={<SupplierProfileRoute edit />}
              />
              <Route
                path="suppliers/:supplierId"
                element={<SupplierProfileRoute />}
              />
              <Route path="reports" element={<ReportsRoute />} />
              <Route path="reports/*" element={<ReportsRoute />} />
              <Route path="machine" element={<MachineContent />} />
              <Route path="composting" element={<CompostingContent />} />
              <Route
                path="*"
                element={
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
                }
              />
            </Routes>
          )}
        </Suspense>
      </ChunkErrorBoundary>
    </DashboardLayout>
  );
}

function AccountDetailsRoute() {
  const { accountRef = "" } = useParams();
  return <AccountDetailsPage key={accountRef} accountRef={accountRef} />;
}

function InventoryTabRoute() {
  const { tab = "" } = useParams();
  return <InventoryViewPage tab={tab} />;
}

function SupplierProfileRoute({ edit = false }: { edit?: boolean }) {
  const { supplierId = "" } = useParams();
  return <SupplierProfilePage supplierId={supplierId} openEdit={edit} />;
}

function ReportsRoute() {
  const { pathname } = useDashboardNavigation();
  return <ReportsContent category={pathname.split("/")[2]} />;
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
