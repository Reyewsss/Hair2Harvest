// Header notifications for changes to the security settings, kept apart from everyday activity.
import { ShieldAlert } from "lucide-react";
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
import { useCan } from "@/features/auth/access";
import { DashboardLink } from "./navigation";
import { formatRelativeTime, useAuditNotifications } from "./notification-modal";

// The audit log records setting names as stored; these are the labels people see on the Security page.
const LABELS: Record<string, string> = {
  loginMaxAttempts: "Failed attempts allowed",
  loginLockoutSeconds: "Lockout duration (seconds)",
  forgotPasswordPerMinute: "Forgot password requests per minute",
  passwordMinLength: "Minimum password length",
  passwordRequireMixedCase: "Require upper and lower case",
  passwordRequireNumber: "Require a number",
  passwordRequireSymbol: "Require a symbol",
  otpTtlMinutes: "Code lifetime (minutes)",
  otpMaxAttempts: "Wrong guesses per code",
  otpResendSeconds: "Gap between emails (seconds)",
  staffRequiresOtp: "Require a code for Staff",
  sessionHours: "Session length",
  sessionInMinutes: "Session length in minutes",
};

/** "sessionHours: 8 → 2, staffRequiresOtp: false → true" as one readable line per change. */
const readableChanges = (remarks = "") =>
  remarks.split(", ").map((change) => {
    const [key, ...rest] = change.split(": ");
    const value = rest.join(": ").replace(/\btrue\b/g, "On").replace(/\bfalse\b/g, "Off");
    return value ? `${LABELS[key] ?? key}: ${value}` : change;
  });

export function SecurityNotifications() {
  const canManage = useCan("security:manage");
  const { entries, isLoading, error, unreadCount, lastSeen, markAllSeen, refresh } = useAuditNotifications(8, {
    module: "security",
    storageKey: "security-notifications:last-seen",
  });

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) refresh();
        else if (unreadCount > 0) markAllSeen();
      }}
    >
      <DropdownMenuTrigger
        type="button"
        className={buttonVariants({ variant: "secondary", size: "icon-lg", className: "size-10" })}
        aria-label={unreadCount > 0 ? `Security changes (${unreadCount} new)` : "Security changes"}
        title="Security changes"
      >
        <span className="relative">
          <ShieldAlert className="size-5" />
          {unreadCount > 0 ? <span className="absolute top-0 -right-0.5 size-2 rounded-full bg-destructive" /> : null}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="astrix-dashboard w-78">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center justify-between">
            <span>Security changes</span>
            {unreadCount > 0 ? (
              <span className="rounded-full bg-destructive px-2 py-0.5 text-xs font-medium text-white">
                {unreadCount} new
              </span>
            ) : null}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />

          {isLoading && entries.length === 0 ? (
            <ListSkeleton rows={3} className="px-2 py-3" />
          ) : error && entries.length === 0 ? (
            <p className="px-2 py-4 text-center text-sm text-muted-foreground">{error}</p>
          ) : entries.length === 0 ? (
            <p className="px-2 py-4 text-center text-sm text-muted-foreground">No security changes yet</p>
          ) : (
            <div className="max-h-96 overflow-y-auto">
              {entries.map((entry) => (
                <DropdownMenuItem key={entry._id} className="min-w-0 items-start gap-2 py-2">
                  <span
                    className={`mt-1.5 size-2 shrink-0 rounded-full ${
                      new Date(entry.createdAt).getTime() > lastSeen ? "bg-destructive" : "bg-transparent"
                    }`}
                    aria-hidden
                  />
                  <div className="min-w-0">
                    <p className="font-medium">{entry.user} changed security settings</p>
                    {readableChanges(entry.remarks).map((line) => (
                      <p key={line} className="text-sm break-words text-muted-foreground">
                        {line}
                      </p>
                    ))}
                    <p className="mt-1 text-xs text-muted-foreground/60">{formatRelativeTime(entry.createdAt)}</p>
                  </div>
                </DropdownMenuItem>
              ))}
            </div>
          )}
        </DropdownMenuGroup>
        {canManage ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="justify-center hover:underline focus:bg-transparent"
              render={<DashboardLink href="/security" />}
            >
              Open Security page
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
