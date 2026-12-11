import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import {
  ChevronLeft,
  ChevronRight,
  IdCard,
  Loader2,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
} from "lucide-react";
import { Button } from "@/shared/ui/button";
import { ActionButton } from "@/shared/ui/action-button";
import {
  DocumentPreview,
  DocumentViewButton,
} from "@/shared/ui/document-viewer";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/shared/ui/input-group";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/ui/table";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/lib/api";
import { closeModal, openModal } from "@/shared/ui/modal";
import { isDuplicateError, showResult } from "@/shared/ui/result-modal";
import { notifyAccountsChanged } from "@/features/dashboard-shell/components/sidebar";
import { useAuth } from "@/features/auth/context/auth-context";
import { ROLE_LABELS, type Role } from "@/features/auth/permissions";
import { Drawer } from "@/features/suppliers/components/drawer"; // shared side drawer
import {
  accountsApi,
  type Account,
  type SuperAdminDeactivationRequest,
} from "./accounts-api";
import { AccountForm } from "./components/account-form";
import { IdUpload } from "./components/id-upload";
import {
  PH_MOBILE,
  PHONE_ERROR,
  PhoneInput,
  phoneLocalPart,
  toFullPhone,
} from "./components/phone-input";
import { ListSkeleton, TableRowsSkeleton } from "@/shared/ui/page-skeleton";

/** Delete stays disabled until the account's email is typed, so the wrong row can't be removed. */
function DeleteAccountDialog({
  account,
  onRequestOtp,
  onConfirm,
}: {
  account: Account;
  onRequestOtp: () => Promise<unknown>;
  onConfirm: (otp: string) => Promise<unknown>;
}) {
  const [typed, setTyped] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const matches = typed.trim().toLowerCase() === account.email.toLowerCase();

  const requestOtp = async () => {
    if (!matches || busy) return;
    setBusy(true);
    setError("");
    try {
      await onRequestOtp();
      setOtp("");
      setOtpSent(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!matches || !otpSent || !/^\d{6}$/.test(otp) || busy) return;
    setBusy(true);
    setError("");
    try {
      await onConfirm(otp);
      closeModal();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="space-y-4" onSubmit={submit}>
      <p className="text-sm text-muted-foreground">
        <strong className="text-foreground">{account.name}</strong> will lose
        access
        {account.hasIdDocument ? " and the uploaded ID will be deleted" : ""}.
        This can't be undone.
      </p>
      {otpSent ? (
        <p className="text-sm text-muted-foreground">
          Enter the 6-digit code sent to {account.email} to continue.
        </p>
      ) : null}
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        <span>
          Type <span className="break-all select-all">{account.email}</span> to
          confirm
        </span>
        <input
          type="text"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          disabled={busy}
          className="h-10 rounded-lg border-none bg-secondary px-3 text-sm font-normal outline-none focus-visible:ring-2 focus-visible:ring-destructive/40"
        />
      </label>
      {otpSent ? (
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Verification code
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
            disabled={busy}
            className="h-10 rounded-lg border-none bg-secondary px-3 text-sm font-normal tracking-[0.3em] outline-none focus-visible:ring-2 focus-visible:ring-destructive/40"
          />
        </label>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => closeModal()}
        >
          Cancel
        </Button>
        {otpSent ? (
          <>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={requestOtp}
            >
              Resend code
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={!matches || !/^\d{6}$/.test(otp) || busy}
              className="gap-2"
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Delete account
            </Button>
          </>
        ) : (
          <Button
            type="button"
            disabled={!matches || busy}
            className="gap-2"
            onClick={() => void requestOtp()}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Send verification code
          </Button>
        )}
      </div>
    </form>
  );
}

type RoleFilter = "all" | Role;
type Status = "active" | "pending" | "deactivated";

const PAGE_SIZE = 8;

function SuperAdminDeactivationDialog({
  accountName,
  onRequest,
}: {
  accountName: string;
  onRequest: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      await onRequest();
      closeModal();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {accountName} will stay active for now. This sends a deactivation
        request to another active Super Admin, who must confirm before access is
        disabled.
      </p>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => closeModal()}
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="destructive"
          className="gap-2"
          disabled={busy}
          onClick={() => void submit()}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Send request
        </Button>
      </div>
    </div>
  );
}

/** Dialog for the optional contact details and ID: mobile (pickup SMS) and ID file. */
function DetailsEditor({
  account,
  onSaved,
}: {
  account: Account;
  onSaved: (a: Account) => void;
}) {
  const [current, setCurrent] = useState(account);
  const [phone, setPhone] = useState(phoneLocalPart(account.phone));
  const [phoneError, setPhoneError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  // Asked inside this dialog: confirm() would replace it and lose unsaved changes.
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [error, setError] = useState("");
  const busy = saving || removing;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (phone && !PH_MOBILE.test(phone)) return setPhoneError(PHONE_ERROR);
    setSaving(true);
    setError("");
    try {
      let next = current;
      if (phone !== phoneLocalPart(current.phone)) {
        next = await accountsApi.update(current.id, {
          phone: toFullPhone(phone),
        });
      }
      if (file) next = await accountsApi.uploadId(current.id, file);
      onSaved(next);
      closeModal();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  };

  const removeId = async () => {
    setRemoving(true);
    setError("");
    try {
      const next = await accountsApi.removeId(current.id);
      setCurrent(next);
      onSaved(next);
      setConfirmingRemove(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setRemoving(false);
    }
  };

  return (
    <form className="space-y-4" onSubmit={save}>
      <p className="text-sm text-muted-foreground">
        Optional details for {current.name}. Leave a field blank to clear it.
      </p>
      <div className="flex flex-col gap-1.5 text-sm font-medium">
        Mobile number
        <PhoneInput
          value={phone}
          onChange={(v) => {
            setPhone(v);
            setPhoneError("");
          }}
          invalid={Boolean(phoneError)}
        />
        {phoneError ? (
          <span role="alert" className="text-xs font-normal text-destructive">
            {phoneError}
          </span>
        ) : (
          <span className="text-xs font-normal text-muted-foreground">
            10 digits starting with 9. Pickup assignments are texted here.
          </span>
        )}
      </div>
      <div className="flex flex-col gap-1.5 text-sm font-medium">
        ID document
        {current.hasIdDocument ? (
          <div className="flex flex-col gap-2 font-normal">
            <DocumentPreview
              title={`ID of ${current.name}`}
              src={accountsApi.idUrl(current.id)}
            />
            <div className="flex items-center justify-between gap-2">
              <DocumentViewButton
                title={`ID of ${current.name}`}
                src={accountsApi.idUrl(current.id)}
                fileName={`id-${current.id}`}
                className="text-primary hover:underline"
              >
                View larger
              </DocumentViewButton>
              <ActionButton
                icon={Trash2}
                label="Remove"
                tone="danger"
                disabled={busy || confirmingRemove}
                onClick={() => setConfirmingRemove(true)}
              />
            </div>
            {confirmingRemove ? (
              <div
                role="alertdialog"
                aria-label="Confirm ID deletion"
                className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3"
              >
                <p className="text-sm">
                  Delete the ID of <strong>{current.name}</strong> permanently?
                  This can't be undone.
                </p>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    autoFocus
                    disabled={removing}
                    onClick={() => setConfirmingRemove(false)}
                  >
                    Keep ID
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    className="gap-2"
                    disabled={busy}
                    onClick={removeId}
                  >
                    {removing ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : null}
                    Delete ID
                  </Button>
                </div>
              </div>
            ) : (
              <span className="text-xs text-muted-foreground">
                To replace this ID, remove it first.
              </span>
            )}
          </div>
        ) : (
          <>
            <span className="text-xs font-normal text-muted-foreground">
              No ID on file.
            </span>
            <IdUpload
              file={file}
              onChange={setFile}
              hint="PDF, JPG or PNG, up to 5 MB."
            />
          </>
        )}
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => closeModal()}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={busy} className="gap-2">
          {saving ? <Loader2 className="size-4 animate-spin" /> : null}
          {saving ? "Saving..." : "Save"}
        </Button>
      </div>
    </form>
  );
}
const filters: { value: RoleFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "superadmin", label: "Super Admin" },
  { value: "admin", label: "Admin" },
  { value: "operator", label: "Operator" },
  { value: "staff", label: "Staff" },
];

const statusOf = (a: Account): Status =>
  !a.isActive ? "deactivated" : a.lastLoginAt ? "active" : "pending";
const statusTone: Record<Status, string> = {
  active: "bg-success/10 text-success",
  pending: "bg-secondary text-secondary-foreground",
  deactivated: "bg-destructive/10 text-destructive",
};
const roleTone: Record<Role, string> = {
  superadmin: "bg-primary text-primary-foreground",
  admin: "bg-primary text-primary-foreground",
  operator: "bg-primary/10 text-primary",
  staff: "bg-secondary text-secondary-foreground",
};
const dateText = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "Never";
const initials = (name: string) =>
  name
    .split(" ")
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

// Administrators only (the route guard and the server both enforce this).
export function AccountManagementContent() {
  const { user: me } = useAuth();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [deactivationRequests, setDeactivationRequests] = useState<
    Record<string, SuperAdminDeactivationRequest>
  >({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const [nextAccounts, requests] = await Promise.all([
        accountsApi.list(),
        accountsApi.listDeactivationRequests(),
      ]);
      setAccounts(nextAccounts);
      setDeactivationRequests(
        Object.fromEntries(
          requests.map((request) => [request.targetId, request]),
        ),
      );
    } catch (err) {
      showResult({
        type: "error",
        title: "Couldn't load accounts",
        message: errorMessage(err),
      });
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const replace = (updated: Account) =>
    setAccounts((list) =>
      list.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)),
    );

  type Outcome = {
    type: "updated" | "deleted";
    title: string;
    message: string;
  };

  // account id -> the action running on it; drives the per-row spinner
  const [pending, setPending] = useState<Record<string, string>>({});
  const track = async (id: string, name: string, fn: () => Promise<void>) => {
    setPending((m) => ({ ...m, [id]: name }));
    try {
      await fn();
    } finally {
      setPending(({ [id]: _done, ...rest }) => rest);
    }
  };

  const run = async (action: () => Promise<void>, outcome: Outcome) => {
    try {
      await action();
      showResult(outcome);
    } catch (err) {
      showResult({
        type: isDuplicateError(err) ? "exists" : "error",
        title: isDuplicateError(err)
          ? "Already exists"
          : "Something went wrong",
        message: errorMessage(err),
      });
    }
  };

  const changeRole = (a: Account, role: Role) =>
    track(a.id, "role", () =>
      run(async () => replace(await accountsApi.update(a.id, { role })), {
        type: "updated",
        title: "Role updated",
        message: `${a.name} is now ${ROLE_LABELS[role]}. They were signed out.`,
      }),
    );

  const editDetails = (a: Account) =>
    openModal({
      title: "Contact details and ID",
      size: "md",
      content: <DetailsEditor account={a} onSaved={replace} />,
    });

  const toggleActive = (a: Account) =>
    track(a.id, "toggle", () =>
      run(
        async () =>
          replace(await accountsApi.update(a.id, { isActive: !a.isActive })),
        {
          type: "updated",
          title: a.isActive ? "Account deactivated" : "Account reactivated",
          message: a.isActive
            ? `${a.name} can no longer sign in.`
            : `${a.name} can sign in again.`,
        },
      ),
    );

  const requestDeactivation = (a: Account) =>
    openModal({
      title: `Deactivate ${a.name}?`,
      size: "sm",
      content: (
        <SuperAdminDeactivationDialog
          accountName={a.name}
          onRequest={() =>
            track(a.id, "deactivation", async () => {
              const request = await accountsApi.requestSuperAdminDeactivation(
                a.id,
              );
              setDeactivationRequests((current) => ({
                ...current,
                [a.id]: request,
              }));
            })
          }
        />
      ),
    });

  const confirmDeactivation = (a: Account) =>
    track(a.id, "deactivation", async () => {
      try {
        const result = await accountsApi.confirmSuperAdminDeactivation(a.id);
        if (result.deactivated && result.account) {
          replace(result.account);
          setDeactivationRequests((current) => {
            const { [a.id]: _done, ...rest } = current;
            return rest;
          });
          showResult({
            type: "updated",
            title: "Account deactivated",
            message: `${a.name} was deactivated after the required Super Admin confirmations.`,
          });
        } else if (result.request) {
          setDeactivationRequests((current) => ({
            ...current,
            [a.id]: result.request!,
          }));
          showResult({
            type: "updated",
            title: "Confirmation recorded",
            message: `Your confirmation for ${a.name} was recorded.`,
          });
        }
      } catch (err) {
        showResult({
          type: "error",
          title: "Couldn't confirm deactivation",
          message: errorMessage(err),
        });
      }
    });

  const remove = (a: Account) => {
    openModal({
      title: `Delete ${a.name}?`,
      size: "sm",
      content: (
        <DeleteAccountDialog
          // Keyed so text typed for one account never carries over to another.
          key={a.id}
          account={a}
          onRequestOtp={() => accountsApi.requestDeleteOtp(a.id)}
          onConfirm={(otp) =>
            track(a.id, "delete", async () => {
              await accountsApi.remove(a.id, otp);
              setAccounts((list) => list.filter((x) => x.id !== a.id));
              notifyAccountsChanged();
              showResult({
                type: "deleted",
                title: "Account deleted",
                message: `${a.name} (${a.email}) was permanently removed.`,
              });
            })
          }
        />
      ),
    });
  };

  const counts = useMemo(
    () => ({
      all: accounts.length,
      superadmin: accounts.filter((a) => a.role === "superadmin").length,
      admin: accounts.filter((a) => a.role === "admin").length,
      operator: accounts.filter((a) => a.role === "operator").length,
      staff: accounts.filter((a) => a.role === "staff").length,
    }),
    [accounts],
  );

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter(
      (a) =>
        (roleFilter === "all" || a.role === roleFilter) &&
        (q === "" ||
          a.name.toLowerCase().includes(q) ||
          a.email.toLowerCase().includes(q)),
    );
  }, [accounts, search, roleFilter]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const pageRows = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  // The parts of an account row, shared by the table (wide screens) and the cards (phones and tablets).
  const identity = (a: Account) => (
    <div className="flex items-center gap-3">
      <span className="overflow-hidden flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold">
        {a.avatar ? (
          <img src={a.avatar} alt="" className="size-full object-cover" />
        ) : (
          initials(a.name)
        )}
      </span>
      <div className="min-w-0 space-y-1">
        <p className="truncate font-medium">
          {a.name}
          {a.id === me?.id ? (
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              (you)
            </span>
          ) : null}
        </p>
        <p className="truncate text-xs text-muted-foreground">{a.email}</p>
        {a.phone ? (
          <p className="truncate text-xs text-muted-foreground">{a.phone}</p>
        ) : null}
      </div>
    </div>
  );

  const roleControl = (a: Account) =>
    a.id === me?.id || a.role === "superadmin" ? (
      <span
        className={cn(
          "inline-flex rounded-xl px-2 py-0.5 text-xs font-medium",
          roleTone[a.role],
        )}
      >
        {ROLE_LABELS[a.role]}
      </span>
    ) : (
      <select
        aria-label={`Role for ${a.name}`}
        value={a.role}
        onChange={(e) => void changeRole(a, e.target.value as Role)}
        disabled={Boolean(pending[a.id])}
        className="h-8 rounded-md bg-secondary px-2 text-sm outline-none disabled:opacity-50"
      >
        {(Object.keys(ROLE_LABELS) as Role[])
          .filter((r) => r !== "superadmin" || me?.role === "superadmin")
          .map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
      </select>
    );

  const statusBadge = (a: Account) => {
    const status = statusOf(a);
    return (
      <span
        className={cn(
          "inline-flex rounded-xl px-2 py-0.5 text-xs font-medium capitalize",
          statusTone[status],
        )}
      >
        {status}
      </span>
    );
  };

  const actions = (a: Account, wrap = false) =>
    a.id === me?.id ? (
      <span className="text-xs text-muted-foreground">-</span>
    ) : a.role === "superadmin" && me?.role !== "superadmin" ? (
      <span className="text-xs text-muted-foreground">Restricted</span>
    ) : (
      <div
        className={cn(
          "flex items-center gap-1",
          wrap ? "flex-wrap" : "flex-nowrap",
        )}
      >
        <ActionButton
          icon={IdCard}
          label="Details"
          tone="default"
          disabled={Boolean(pending[a.id])}
          onClick={() => editDetails(a)}
        />
        <ActionButton
          icon={
            a.role === "superadmin" && a.isActive
              ? ShieldCheck
              : a.isActive
                ? UserX
                : UserCheck
          }
          label={(() => {
            if (a.role !== "superadmin" || !a.isActive) {
              return a.isActive ? "Deactivate" : "Activate";
            }
            const request = deactivationRequests[a.id];
            if (!request) return "Deactivate";
            const count = request.confirmationIds.length;
            const progress = `${count}/${request.requiredConfirmations}`;
            if (me?.role === "superadmin" && me.id !== request.requestedById) {
              return request.confirmationIds.includes(me.id)
                ? `Confirmed ${progress}`
                : `Confirm ${progress}`;
            }
            return `Pending ${progress}`;
          })()}
          tone={a.isActive ? "muted" : "success"}
          loading={
            pending[a.id] ===
            (a.role === "superadmin" && a.isActive ? "deactivation" : "toggle")
          }
          disabled={
            Boolean(pending[a.id]) ||
            (a.role === "superadmin" &&
              a.isActive &&
              Boolean(deactivationRequests[a.id]) &&
              (me?.role !== "superadmin" ||
                me.id === deactivationRequests[a.id].requestedById ||
                deactivationRequests[a.id].confirmationIds.includes(me.id)))
          }
          onClick={() => {
            if (a.role !== "superadmin" || !a.isActive) {
              void toggleActive(a);
              return;
            }
            if (deactivationRequests[a.id]) void confirmDeactivation(a);
            else void requestDeactivation(a);
          }}
        />
        <ActionButton
          icon={Trash2}
          label="Delete"
          tone="danger"
          loading={pending[a.id] === "delete"}
          disabled={Boolean(pending[a.id])}
          onClick={() => remove(a)}
        />
      </div>
    );

  return (
    <div className="flex w-full flex-col gap-4 p-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">Account Management</h1>
          <p className="text-lg text-muted-foreground">
            Create accounts and control who can do what
          </p>
        </div>
        <Button
          type="button"
          className="h-10 gap-2 px-3.5"
          onClick={() => setCreating(true)}
        >
          <Plus className="size-4" />
          Add account
        </Button>
      </div>

      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <InputGroup className="h-11 w-full border-none bg-secondary px-3 py-1 md:max-w-sm">
            <InputGroupAddon className="pl-0">
              <Search className="size-3.5 text-input-addon-foreground" />
            </InputGroupAddon>
            <InputGroupInput
              className="h-full p-0 px-1.5!"
              aria-label="Search accounts"
              placeholder="Search by name or email..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </InputGroup>
          <div className="flex items-center gap-1 overflow-x-auto rounded-lg border bg-secondary p-0.5">
            {filters.map((f) => (
              <button
                key={f.value}
                type="button"
                onClick={() => {
                  setRoleFilter(f.value);
                  setPage(1);
                }}
                className={cn(
                  "inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors",
                  roleFilter === f.value
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {f.label}
                <span className="rounded-sm bg-background px-1.5 text-xs text-foreground">
                  {counts[f.value]}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="hidden lg:block">
          <Table className="min-w-240">
            <colgroup>
              <col className="w-[24%]" />
              <col className="w-[13%]" />
              <col className="w-[10%]" />
              <col className="w-[12%]" />
              <col className="w-[12%]" />
              <col className="w-[29%]" />
            </colgroup>
            <TableHeader>
              <TableRow>
                <TableHead>Account</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last active</TableHead>
                <TableHead>Date added</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRowsSkeleton colSpan={6} rows={6} />
              ) : pageRows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="py-10 text-center text-muted-foreground"
                  >
                    No accounts match your search.
                  </TableCell>
                </TableRow>
              ) : (
                pageRows.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="whitespace-normal">
                      {identity(a)}
                    </TableCell>
                    <TableCell>{roleControl(a)}</TableCell>
                    <TableCell>{statusBadge(a)}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {dateText(a.lastLoginAt)}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {dateText(a.createdAt)}
                    </TableCell>
                    <TableCell>{actions(a)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        {/* Phones and tablets: one card per account instead of a table that scrolls sideways. */}
        <ul className="flex flex-col gap-2 lg:hidden">
          {loading ? (
            <ListSkeleton rows={4} />
          ) : pageRows.length === 0 ? (
            <li className="py-10 text-center text-muted-foreground">
              No accounts match your search.
            </li>
          ) : (
            pageRows.map((a) => (
              <li key={a.id} className="rounded-lg border p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">{identity(a)}</div>
                  {statusBadge(a)}
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
                  <div className="col-span-2 min-w-0">
                    <dt className="text-[0.7rem] text-muted-foreground">
                      Role
                    </dt>
                    <dd className="mt-0.5">{roleControl(a)}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[0.7rem] text-muted-foreground">
                      Last active
                    </dt>
                    <dd className="text-sm font-medium">
                      {dateText(a.lastLoginAt)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[0.7rem] text-muted-foreground">
                      Date added
                    </dt>
                    <dd className="text-sm font-medium">
                      {dateText(a.createdAt)}
                    </dd>
                  </div>
                </dl>
                {a.id === me?.id ? null : (
                  <div className="mt-2 flex justify-end">
                    {actions(a, true)}
                  </div>
                )}
              </li>
            ))
          )}
        </ul>

        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            Showing {pageRows.length} of {rows.length} account
            {rows.length === 1 ? "" : "s"}
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon-lg"
              className="size-10"
              aria-label="Previous page"
              disabled={current <= 1}
              onClick={() => setPage(current - 1)}
            >
              <ChevronLeft className="size-5" />
            </Button>
            <span className="text-sm text-muted-foreground">
              {current} / {totalPages}
            </span>
            <Button
              type="button"
              variant="outline"
              size="icon-lg"
              className="size-10"
              aria-label="Next page"
              disabled={current >= totalPages}
              onClick={() => setPage(current + 1)}
            >
              <ChevronRight className="size-5" />
            </Button>
          </div>
        </div>
      </div>

      <Drawer
        open={creating}
        title="Add account"
        description="They sign in with the email and password you set."
        onClose={() => setCreating(false)}
      >
        <AccountForm
          onCancel={() => setCreating(false)}
          onCreated={(account) => {
            setAccounts((list) => [account, ...list]);
            setCreating(false);
            notifyAccountsChanged();
            showResult({
              type: "created",
              title: "Account created",
              message: `${account.name} was added as ${ROLE_LABELS[account.role]}.`,
              details: [
                { label: "Name", value: account.name },
                { label: "Email", value: account.email },
                { label: "Role", value: ROLE_LABELS[account.role] },
              ],
            });
          }}
        />
      </Drawer>
    </div>
  );
}
