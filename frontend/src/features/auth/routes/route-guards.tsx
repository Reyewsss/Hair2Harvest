import { Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "../context/auth-context.tsx";
import { PageSkeleton } from "@/shared/ui/page-skeleton";

const Checking = () => (
  // .astrix-dashboard: dashboard palette (olive leaf) before the dashboard has mounted.
  <div className="astrix-dashboard min-h-screen bg-background">
    <PageSkeleton variant="cards" />
  </div>
);

/** Wrap the dashboard routes. Not signed in -> /login. */
export function ProtectedRoute() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Checking />;
  if (!user)
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  // A password an administrator chose has to be replaced first; the server enforces this too.
  if (user.mustChangePassword && location.pathname !== "/change-password") return <Navigate to="/change-password" replace />;
  if (!user.mustChangePassword && location.pathname === "/change-password") return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}

/** Wrap /login, /forgot-password, /verify-otp and /reset-password. Already signed in -> /dashboard. */
export function PublicOnlyRoute() {
  const { user, loading } = useAuth();
  if (loading) return <Checking />;
  if (user) return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}
