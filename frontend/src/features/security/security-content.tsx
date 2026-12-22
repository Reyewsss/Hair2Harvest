import { FileText } from "lucide-react";
import { DashboardLink } from "@/features/dashboard-shell/components/navigation";
import { useEffect, useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { confirm } from "@/shared/ui/modal";
import { PageSkeleton } from "@/shared/ui/page-skeleton";
import { useCan } from "@/features/auth/access";
import { errorMessage } from "@/lib/api";
import {
  securityApi,
  type FieldInfo,
  type SecuritySettings,
} from "./security-api";

type Key = keyof SecuritySettings;
type Fields = Record<Key, FieldInfo>;

const fieldClass =
  "h-10 w-28 rounded-lg border-none bg-secondary px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/30";

type Row = { key: Key; label: string; hint: string; unit?: string };

const sections: { title: string; description: string; rows: Row[] }[] = [
  {
    title: "Login protection",
    description:
      "After too many wrong passwords, Super Admins and Admins are permanently locked until they verify their password and authenticator app. Other roles have a timed lockout. The account owner is emailed.",
    rows: [
      {
        key: "loginMaxAttempts",
        label: "Failed attempts allowed",
        hint: "Wrong passwords before the account locks.",
        unit: "attempts",
      },
      {
        key: "loginLockoutSeconds",
        label: "Temporary lock for other roles",
        hint: "How long non-admin accounts stay locked after too many wrong passwords. Super Admins and Admins require authenticator verification to unlock.",
        unit: "seconds",
      },
      {
        key: "forgotPasswordPerMinute",
        label: "Forgot password requests",
        hint: "Allowed per minute from one IP address. Slows down guessing which emails have accounts.",
        unit: "per minute",
      },
    ],
  },
  {
    title: "Password policy",
    description:
      "Applies to new passwords, resets and password changes. Existing passwords keep working.",
    rows: [
      {
        key: "passwordMinLength",
        label: "Minimum length",
        hint: "Never lower than 8.",
        unit: "characters",
      },
      {
        key: "passwordRequireMixedCase",
        label: "Require upper and lower case",
        hint: "",
      },
      { key: "passwordRequireNumber", label: "Require a number", hint: "" },
      {
        key: "passwordRequireSymbol",
        label: "Require a symbol",
        hint: "For example ! @ # $.",
      },
    ],
  },
  {
    title: "Email verification codes",
    description:
      "Super Admins and Admins use an authenticator app at sign-in. Email codes remain for password reset, initial authenticator setup, and other roles that require OTP.",
    rows: [
      {
        key: "otpTtlMinutes",
        label: "Code lifetime",
        hint: "How long an emailed code works.",
        unit: "minutes",
      },
      {
        key: "otpMaxAttempts",
        label: "Wrong guesses per code",
        hint: "After this the code is dead.",
        unit: "guesses",
      },
      {
        key: "otpResendSeconds",
        label: "Minimum gap between emails",
        hint: "Stops code spamming.",
        unit: "seconds",
      },
      {
        key: "staffRequiresOtp",
        label: "Require a code for Staff too",
        hint: "Staff currently sign in with password only.",
      },
    ],
  },
  {
    title: "Sessions",
    description: "Changes apply to people who sign in after you save.",
    rows: [
      {
        key: "sessionHours",
        label: "Normal session length",
        hint: "Signed out after this, or when the browser closes. Minutes is fixed at 5; hours can be set from 1 to 8.",
      },
    ],
  },
  {
    title: "Account protection",
    description:
      "Require independent approval before a Super Admin account is deactivated.",
    rows: [
      {
        key: "superAdminDeactivationApprovals",
        label: "Required Super Admin confirmations",
        hint: "Confirmations must come from distinct active Super Admins other than the requester and target.",
        unit: "confirmations",
      },
      {
        key: "minimumSuperAdminCount",
        label: "Minimum active Super Admins",
        hint: "Deletion, role downgrade, and deactivation are blocked when the active count is at or below this value.",
        unit: "accounts",
      },
      {
        key: "maximumSuperAdminCount",
        label: "Maximum Super Admin accounts",
        hint: "Includes inactive Super Admin accounts and blocks new accounts or promotions at the limit.",
        unit: "accounts",
      },
    ],
  },
];

export function SecurityContent() {
  const canUpdate = useCan("security:update");
  const [saved, setSaved] = useState<SecuritySettings | null>(null);
  const [draft, setDraft] = useState<SecuritySettings | null>(null);
  const [fields, setFields] = useState<Fields | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    securityApi
      .get()
      .then(({ settings, fields }) => {
        setSaved(settings);
        setDraft(settings);
        setFields(fields);
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);

  const changed = useMemo(
    () =>
      saved && draft
        ? (Object.keys(draft) as Key[]).filter((k) => draft[k] !== saved[k])
        : [],
    [saved, draft],
  );

  if (!draft || !saved || !fields) {
    return error ? (
      <p className="p-4 text-destructive">{error}</p>
    ) : (
      <PageSkeleton variant="form" />
    );
  }

  // The server sends each field's default, so the values aren't repeated here.
  const defaults = Object.fromEntries(
    Object.entries(fields).map(([key, info]) => [key, info.default]),
  ) as unknown as SecuritySettings;
  const keys = Object.keys(defaults) as Key[];
  const atDefaults = keys.every(
    (k) => saved[k] === defaults[k] && draft[k] === defaults[k],
  );

  const set = (key: Key, value: number | boolean) => {
    setDraft({ ...draft, [key]: value });
    setNotice("");
    setError("");
  };

  const setSessionUnit = (minutes: boolean) => {
    setDraft({
      ...draft,
      sessionInMinutes: minutes,
      sessionHours: minutes ? 5 : draft.sessionHours,
    });
    setNotice("");
    setError("");
  };

  const save = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const patch = Object.fromEntries(
        changed.map((k) => [k, draft[k]]),
      ) as Partial<SecuritySettings>;
      const next = await securityApi.save(patch);
      setSaved(next);
      setDraft(next);
      setNotice("Security settings saved. They are enforced now.");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const restoreDefaults = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const next = await securityApi.save(defaults);
      setSaved(next);
      setDraft(next);
      setNotice(
        "Security settings are back to their defaults. They are enforced now.",
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const askRestoreDefaults = () =>
    confirm({
      title: "Back to default settings?",
      description:
        "Every security setting returns to its original value and takes effect right away. Unsaved changes are lost.",
      confirmLabel: "Back to default",
      onConfirm: restoreDefaults,
    });

  return (
    <div className="flex w-full flex-col gap-4 p-4">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold">Security Control</h1>
        <p className="text-lg text-muted-foreground">
          Security rules for the whole system. Changes require the security
          update permission and are logged.
        </p>
        <DashboardLink
          href="/security/document"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
        >
          <FileText className="size-4" />
          Security document: threats, controls and testing
        </DashboardLink>
      </div>

      {sections.map((section) => (
        <section
          key={section.title}
          className="flex flex-col gap-2 rounded-xl border p-4"
        >
          <div>
            <h2 className="text-lg font-semibold">{section.title}</h2>
            <p className="text-sm text-muted-foreground">
              {section.description}
            </p>
          </div>
          <div className="flex flex-col divide-y">
            {section.rows.map((row) => {
              const info = fields[row.key];
              const value = draft[row.key];
              // The session row has its own unit checkboxes, and a label can't wrap several controls.
              const hasUnitChoice = row.key === "sessionHours";
              const Wrapper = hasUnitChoice ? "div" : "label";
              return (
                <Wrapper
                  key={row.key}
                  className="flex flex-wrap items-center justify-between gap-4 py-2.5"
                >
                  <span className="flex flex-col">
                    <span className="text-sm font-medium">{row.label}</span>
                    {row.hint ? (
                      <span className="text-xs text-muted-foreground">
                        {row.hint}
                      </span>
                    ) : null}
                  </span>
                  {info.type === "bool" ? (
                    <input
                      type="checkbox"
                      className="size-5 accent-[var(--primary)]"
                      checked={Boolean(value)}
                      disabled={!canUpdate || busy}
                      onChange={(e) => set(row.key, e.target.checked)}
                    />
                  ) : (
                    <span
                      className={`flex items-center text-sm text-muted-foreground ${
                        row.key === "superAdminDeactivationApprovals"
                          ? "gap-3"
                          : "gap-2"
                      }`}
                    >
                      <input
                        type="number"
                        className={
                          row.key === "superAdminDeactivationApprovals"
                            ? "h-10 w-20 rounded-lg border-none bg-secondary px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                            : fieldClass
                        }
                        min={
                          hasUnitChoice && draft.sessionInMinutes ? 5 : info.min
                        }
                        max={
                          hasUnitChoice && draft.sessionInMinutes ? 5 : info.max
                        }
                        step={1}
                        disabled={!canUpdate || busy}
                        aria-label={row.label}
                        readOnly={hasUnitChoice && draft.sessionInMinutes}
                        value={
                          Number.isNaN(value)
                            ? ""
                            : String(
                                hasUnitChoice && draft.sessionInMinutes
                                  ? 5
                                  : value,
                              )
                        }
                        onChange={(e) =>
                          set(
                            row.key,
                            e.target.value === ""
                              ? NaN
                              : Number(e.target.value),
                          )
                        }
                      />
                      {hasUnitChoice ? (
                        <span
                          role="group"
                          aria-label="Session length unit"
                          className="flex gap-3"
                        >
                          {[
                            { label: "Minutes", minutes: true },
                            { label: "Hours", minutes: false },
                          ].map((unit) => (
                            <label
                              key={unit.label}
                              className="flex cursor-pointer items-center gap-1.5"
                            >
                              <input
                                type="checkbox"
                                className="size-4 accent-[var(--primary)]"
                                disabled={!canUpdate || busy}
                                checked={
                                  draft.sessionInMinutes === unit.minutes
                                }
                                onChange={() => setSessionUnit(unit.minutes)}
                              />
                              {unit.label}
                            </label>
                          ))}
                        </span>
                      ) : row.unit ? (
                        <span
                          className={
                            row.key === "superAdminDeactivationApprovals"
                              ? "whitespace-nowrap"
                              : "w-20"
                          }
                        >
                          {row.unit}
                        </span>
                      ) : null}
                      <span className="hidden w-24 text-xs sm:inline">
                        {hasUnitChoice && draft.sessionInMinutes
                          ? "5 minutes"
                          : `${info.min}–${info.max}`}
                      </span>
                    </span>
                  )}
                </Wrapper>
              );
            })}
          </div>
        </section>
      ))}

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {notice ? <p className="text-sm text-success">{notice}</p> : null}

      {canUpdate ? <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          className="h-10 px-5"
          disabled={
            busy ||
            changed.length === 0 ||
            changed.some((k) => Number.isNaN(draft[k]))
          }
          onClick={save}
        >
          {busy ? "Saving..." : "Save changes"}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-10 px-5"
          disabled={busy || changed.length === 0}
          onClick={() => {
            setDraft(saved);
            setError("");
          }}
        >
          Discard
        </Button>
        {changed.length > 0 ? (
          <span className="text-sm text-muted-foreground">
            {changed.length} unsaved change{changed.length === 1 ? "" : "s"}
          </span>
        ) : null}
        <Button
          type="button"
          variant="outline"
          className="ml-auto h-10 gap-2 px-5"
          disabled={busy || atDefaults}
          title={atDefaults ? "Already using the default settings" : undefined}
          onClick={askRestoreDefaults}
        >
          <RotateCcw className="size-4" />
          Back to default
        </Button>
      </div> : null}
    </div>
  );
}
