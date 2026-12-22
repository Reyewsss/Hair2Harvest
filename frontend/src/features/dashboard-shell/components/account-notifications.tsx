import { useCallback, useEffect, useState } from "react";
import { UsersRound } from "lucide-react";
import { toast } from "sonner";
import {
  accountsApi,
  type SuperAdminDeactivationRequest,
} from "@/features/accounts/accounts-api";
import { can } from "@/features/auth/permissions";
import { useAuth } from "@/features/auth/context/auth-context";
import { buttonVariants } from "@/shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { ListSkeleton } from "@/shared/ui/page-skeleton";
import { DashboardLink } from "./navigation";
import {
  formatRelativeTime,
  useAuditNotifications,
} from "./notification-modal";

const POLL_INTERVAL_MS = 30_000;

export function AccountNotifications() {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === "superadmin";
  const {
    entries,
    isLoading,
    error,
    unreadCount,
    lastSeen,
    markAllSeen,
    refresh: refreshAudit,
  } = useAuditNotifications(200, {
    module: "accounts",
    storageKey: "accounts-notifications:last-seen",
    enabled: Boolean(
      user && can(user, "audit:read") && can(user, "accounts:status"),
    ),
  });
  const [requests, setRequests] = useState<SuperAdminDeactivationRequest[]>([]);
  const [requestError, setRequestError] = useState("");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const refreshRequests = useCallback(async () => {
    if (!isSuperAdmin) {
      setRequests([]);
      setRequestError("");
      return;
    }
    try {
      setRequests(await accountsApi.listDeactivationRequests());
      setRequestError("");
    } catch (err) {
      setRequestError(
        err instanceof Error ? err.message : "Couldn't load confirmations.",
      );
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    void refreshRequests();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshRequests();
    }, POLL_INTERVAL_MS);
    const onFocus = () => void refreshRequests();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [isSuperAdmin, refreshRequests]);

  const actionableRequests = isSuperAdmin
    ? requests.filter(
        (request) =>
          Boolean(request.targetRef) &&
          !request.requestedByCurrentUser &&
          !request.currentUserConfirmed,
      )
    : [];
  const alertCount = unreadCount + actionableRequests.length;

  const confirmRequest = async (
    targetRef: string,
    targetName: string | null,
  ) => {
    setConfirmingId(targetRef);
    try {
      const result = await accountsApi.confirmSuperAdminDeactivation(targetRef);
      toast.success(
        result.deactivated
          ? `${targetName ?? "Super Admin account"} deactivated.`
          : `Confirmation recorded for ${targetName ?? "Super Admin account"}.`,
      );
      await Promise.all([refreshRequests(), refreshAudit()]);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Couldn't confirm deactivation.",
      );
    } finally {
      setConfirmingId(null);
    }
  };

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) {
          void refreshAudit();
          void refreshRequests();
        } else if (unreadCount > 0) {
          markAllSeen();
        }
      }}
    >
      <DropdownMenuTrigger
        type="button"
        className={buttonVariants({
          variant: "secondary",
          size: "icon-lg",
          className: "size-10",
        })}
        aria-label={
          alertCount > 0
            ? `Account alerts (${alertCount} new)`
            : "Account alerts"
        }
        title="Account alerts"
      >
        <span className="relative">
          <UsersRound className="size-5" />
          {alertCount > 0 ? (
            <span className="absolute top-0 -right-0.5 size-2 rounded-full bg-destructive" />
          ) : null}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="center"
        className="astrix-dashboard w-84 max-w-[calc(100vw-2rem)]"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center justify-between">
            <span>Account alerts</span>
            {alertCount > 0 ? (
              <span className="rounded-full bg-destructive px-2 py-0.5 text-xs font-medium text-white">
                {alertCount} new
              </span>
            ) : null}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />

          {isSuperAdmin ? (
            <>
              <DropdownMenuLabel>Needs your confirmation</DropdownMenuLabel>
              {requestError ? (
                <p className="px-2 py-2 text-sm text-destructive">
                  {requestError}
                </p>
              ) : actionableRequests.length === 0 ? (
                <p className="px-2 py-2 text-sm text-muted-foreground">
                  No Super Admin deactivation requests need your confirmation.
                </p>
              ) : (
                <div className="max-h-56 overflow-y-auto">
                  {actionableRequests.map((request) => (
                    <div key={request.targetRef} className="space-y-1 px-2 py-2">
                      <p className="text-sm font-medium">
                        Deactivate {request.targetName ?? "Super Admin account"}
                        ?
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {request.confirmationCount} of{" "}
                        {request.requiredConfirmations} confirmations recorded
                      </p>
                      <DropdownMenuItem
                        disabled={confirmingId === request.targetRef}
                        className="justify-center text-primary"
                        onClick={() =>
                          request.targetRef
                            ? void confirmRequest(
                                request.targetRef,
                                request.targetName,
                              )
                            : undefined
                        }
                      >
                        {confirmingId === request.targetRef
                          ? "Confirming..."
                          : "Confirm deactivation"}
                      </DropdownMenuItem>
                    </div>
                  ))}
                </div>
              )}
              <DropdownMenuSeparator />
            </>
          ) : null}

          <DropdownMenuLabel>Recent account changes</DropdownMenuLabel>
          {isLoading && entries.length === 0 ? (
            <ListSkeleton rows={3} className="px-2 py-3" />
          ) : error && entries.length === 0 ? (
            <p className="px-2 py-4 text-center text-sm text-muted-foreground">
              {error}
            </p>
          ) : entries.length === 0 ? (
            <p className="px-2 py-4 text-center text-sm text-muted-foreground">
              No recent account changes
            </p>
          ) : (
            <div className="max-h-72 overflow-y-auto">
              {entries.map((entry) => {
                const isNew = new Date(entry.createdAt).getTime() > lastSeen;
                return (
                  <DropdownMenuItem
                    key={entry._id}
                    className="min-w-0 items-start gap-2 py-2"
                  >
                    <span
                      className={`mt-1.5 size-2 shrink-0 rounded-full ${isNew ? "bg-destructive" : "bg-transparent"}`}
                      aria-hidden
                    />
                    <div className="min-w-0">
                      <p className="font-medium">{entry.action}</p>
                      <p className="wrap-break-word text-sm text-muted-foreground">
                        {entry.user} — {entry.item}
                        {entry.remarks ? ` (${entry.remarks})` : ""}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground/60">
                        {formatRelativeTime(entry.createdAt)}
                      </p>
                    </div>
                  </DropdownMenuItem>
                );
              })}
            </div>
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="justify-center hover:underline focus:bg-transparent"
          render={<DashboardLink href="/accounts" />}
        >
          Open accounts
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
