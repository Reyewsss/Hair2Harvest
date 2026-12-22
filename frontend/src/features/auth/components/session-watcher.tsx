// Warns before the sign-in session ends, and signs the page out when it does.
// The server is asked each time, so a session renewed elsewhere (password change, another tab) is respected.
import { useEffect, useState } from "react";
import { Clock, X } from "lucide-react";
import { ApiError } from "@/lib/api";
import { authApi, type AuthUser } from "../auth-api";

const WARN_SECONDS = 5 * 60; // for very short (test) sessions, the warning comes at the halfway point

export function SessionWatcher({
  userId,
  onExpired,
  onUserRefresh,
}: {
  userId?: string;
  onExpired: (message: string) => void;
  onUserRefresh: (user: AuthUser) => void;
}) {
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    setEndsAt(null);
    setDismissed(false);
    if (!userId) return;
    let timer: ReturnType<typeof setTimeout>;
    let latest = 0; // only the newest check may schedule the next one
    let stopped = false;

    const check = async () => {
      const mine = ++latest;
      clearTimeout(timer);
      try {
        const { user, sessionExpiresIn: left, sessionLength: length } = await authApi.me();
        if (stopped || mine !== latest) return;
        onUserRefresh(user);
        const lead = Math.min(WARN_SECONDS, Math.ceil(length / 2));
        const warn = left <= lead;
        setEndsAt(warn ? Date.now() + left * 1000 : null);
        setNow(Date.now());
        // Refresh permissions regularly; checking on visibility handles suspended background tabs.
        const nextCheck = Math.max(1, warn ? left + 1 : left - lead) * 1000;
        timer = setTimeout(check, Math.min(nextCheck, 30_000));
      } catch (error) {
        if (stopped || mine !== latest) return;
        if (error instanceof ApiError && error.status === 401) onExpired(error.message);
        else timer = setTimeout(check, 15_000); // server unreachable: try again shortly
      }
    };

    // Timers are slowed or paused in background tabs and during sleep, so look again on return.
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId, onExpired, onUserRefresh]);

  useEffect(() => {
    if (!endsAt) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [endsAt]);

  if (!userId || !endsAt || dismissed) return null;
  const left = Math.max(0, Math.round((endsAt - now) / 1000));

  // A banner rather than a dialog, so it never covers or replaces a form being filled in.
  return (
    <div
      role="alert"
      className="fixed top-4 left-1/2 z-[120] flex w-[min(92vw,30rem)] -translate-x-1/2 items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-900 shadow-lg"
    >
      <Clock className="mt-0.5 size-5 shrink-0" />
      <div className="flex-1 text-sm">
        <p className="font-semibold tabular-nums">
          Your session ends in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
        </p>
        <p>Save your work now. You'll need to sign in again.</p>
      </div>
      <button type="button" onClick={() => setDismissed(true)} aria-label="Dismiss warning" className="rounded-md p-1 hover:bg-amber-100">
        <X className="size-4" />
      </button>
    </div>
  );
}
