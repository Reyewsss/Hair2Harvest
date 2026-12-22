// App.tsx
import { lazy, Suspense } from "react";
import { Routes, Route, Navigate, Link, useLocation } from "react-router";
import LoginPage from "../features/auth/pages/login-page.tsx";
import { AuthProvider } from "@/features/auth/context/auth-context.tsx";
import {
  ProtectedRoute,
  PublicOnlyRoute,
} from "@/features/auth/routes/route-guards";
import { ModalHost } from "@/shared/ui/modal.tsx";
import { Toaster } from "@/shared/ui/toaster.tsx";
import { NotFound } from "@/shared/ui/not-found.tsx";
import { Button } from "@/shared/ui/button";
import { ChunkErrorBoundary } from "@/shared/ui/chunk-error-boundary";
import { PageSkeleton } from "@/shared/ui/page-skeleton";

// Everything except the sign-in page loads when it is needed.
const AstrixDashboardDemo = lazy(() => import("../features/overview/data/demo.tsx"));
const VerifyOtpPage = lazy(() => import("@/features/auth/pages/verify-otp-page.tsx"));
const UnlockAccountPage = lazy(() => import("@/features/auth/pages/unlock-account-page.tsx"));
const ForgotPasswordPage = lazy(() => import("@/features/auth/pages/forgot-password-page.tsx"));
const ResetPasswordPage = lazy(() => import("@/features/auth/pages/reset-password-page.tsx"));
const ChangePasswordPage = lazy(() => import("@/features/auth/pages/change-password-page.tsx"));
const PrivacyPage = lazy(() => import("@/features/privacy/privacy-page.tsx"));

const Loading = () => (
  <div className="astrix-dashboard min-h-screen bg-background">
    <PageSkeleton variant="cards" />
  </div>
);

// Unknown top-level URL. .astrix-dashboard gives it the dashboard palette outside the layout;
// "/" sends signed-in users to the dashboard and everyone else to the login page.
function NotFoundScreen() {
  const { pathname } = useLocation();
  return (
    <main className="astrix-dashboard min-h-screen">
      <NotFound
        path={pathname}
        action={
          <Button render={<Link to="/" />} nativeButton={false} className="h-10 px-5">
            Go to home
          </Button>
        }
      />
    </main>
  );
}

const App = () => {
  return (
    <AuthProvider>
      <ModalHost />
      <Toaster />
      <ChunkErrorBoundary>
      <Suspense fallback={<Loading />}>
      <Routes>
        {/* Readable by anyone, signed in or not. */}
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route element={<PublicOnlyRoute />}>
          <Route path="/" element={<Navigate to="/login" replace />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/verify-otp" element={<VerifyOtpPage />} />
          <Route path="/unlock-account" element={<UnlockAccountPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
        </Route>
        <Route element={<ProtectedRoute />}>
          <Route path="/change-password" element={<ChangePasswordPage />} />
          <Route path="/dashboard/*" element={<AstrixDashboardDemo />} />
        </Route>
        <Route path="*" element={<NotFoundScreen />} />
      </Routes>
      </Suspense>
      </ChunkErrorBoundary>
    </AuthProvider>
  );
};

export default App;
