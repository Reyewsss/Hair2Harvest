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
  ArrowLeft,
  Check,
  Eye,
  LockKeyhole,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
} from "lucide-react";
import { Button } from "@/shared/ui/button";
import { ActionButton } from "@/shared/ui/action-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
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
import { useDashboardNavigation } from "@/features/dashboard-shell/components/navigation";
import { isDuplicateError, showResult } from "@/shared/ui/result-modal";
import { notifyAccountsChanged } from "@/features/dashboard-shell/components/sidebar";
import { useAuth } from "@/features/auth/context/auth-context";
import {
  expandPermissions,
  permissionGroups,
  ROLE_LABELS,
  can,
  type Permission,
  type Role,
} from "@/features/auth/permissions";
import { Drawer } from "@/features/suppliers/components/drawer"; // shared side drawer
import {
  accountsApi,
  type Account,
  type SuperAdminDeactivationRequest,
} from "./accounts-api";
import { AccountForm } from "./components/account-form";
import { DeletedAccountsPage } from "./deleted-accounts-page";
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
        access immediately. The account can be restored for 30 days; after that,
        it and its ID document will be permanently deleted.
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
              Schedule deletion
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
            Send code to schedule deletion
          </Button>
        )}
      </div>
    </form>
  );
}

type RoleFilter = "all" | Role;
type Status = "active" | "pending" | "deactivated";

const roleOptions: { value: RoleFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "superadmin", label: ROLE_LABELS.superadmin },
  { value: "admin", label: ROLE_LABELS.admin },
  { value: "operator", label: ROLE_LABELS.operator },
  { value: "staff", label: ROLE_LABELS.staff },
];
const statusOptions: { value: "all" | Status; label: string }[] = [
  { value: "all", label: "All statuses" },
  { value: "active", label: "Active" },
  { value: "pending", label: "Pending" },
  { value: "deactivated", label: "Deactivated" },
];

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
  onCancel,
}: {
  account: Account;
  onSaved: (a: Account) => void;
  onCancel?: () => void;
}) {
  const { user: editor } = useAuth();
  const canEditProfile = Boolean(editor && can(editor, "accounts:update"));
  const canManageDocuments = Boolean(
    editor && can(editor, "accounts:documents"),
  );
  const canManagePermissions = Boolean(
    editor && can(editor, "accounts:permissions"),
  );
  const [activeTab, setActiveTab] = useState<"details" | "permissions">(
    "details",
  );
  const [current, setCurrent] = useState(account);
  const [firstName, setFirstName] = useState(account.firstName);
  const [lastName, setLastName] = useState(account.lastName);
  const [phone, setPhone] = useState(phoneLocalPart(account.phone));
  const [phoneError, setPhoneError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [error, setError] = useState("");
  const busy = saving || removing;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (canEditProfile && phone && !PH_MOBILE.test(phone))
      return setPhoneError(PHONE_ERROR);
    if (canEditProfile && (!firstName.trim() || !lastName.trim())) {
      setError("Enter both a first name and a last name.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      let next = current;
      if (canEditProfile) {
        next = await accountsApi.update(current.id, {
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          phone: toFullPhone(phone),
        });
      }
      if (file && canManageDocuments) {
        next = await accountsApi.uploadId(current.id, file);
      }
      setCurrent(next);
      onSaved(next);
      showResult({
        type: "updated",
        title: "Account details updated",
        message: `Profile details for ${next.name} were saved.`,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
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
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label={`${current.name} account details`}
        className="flex border-b"
      >
        {(["details", "permissions"] as const)
          .filter((tab) => tab === "details" || canManagePermissions)
          .map((tab) => (
          <button
            key={tab}
            id={`account-details-tab-${tab}`}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            aria-controls={`account-details-panel-${tab}`}
            tabIndex={activeTab === tab ? 0 : -1}
            onClick={() => setActiveTab(tab)}
            className={cn(
              "border-b-2 px-3 py-2 text-sm font-medium capitalize transition-colors",
              activeTab === tab
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab}
          </button>
        ))}
      </div>
      {activeTab === "details" ? (
        <form
          id="account-details-panel-details"
          role="tabpanel"
          aria-labelledby="account-details-tab-details"
          className="space-y-4"
          onSubmit={save}
        >
          <p className="text-sm text-muted-foreground">
            Update this account’s profile details. Email and system role are
            managed separately and cannot be changed here.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              First name
              <input
                autoComplete="given-name"
                required
                className="h-10 w-full rounded-lg bg-secondary px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                disabled={!canEditProfile}
                value={firstName}
                onChange={(event) => setFirstName(event.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Last name
              <input
                autoComplete="family-name"
                required
                className="h-10 w-full rounded-lg bg-secondary px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                disabled={!canEditProfile}
                value={lastName}
                onChange={(event) => setLastName(event.target.value)}
              />
            </label>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Email
              <input
                type="email"
                readOnly
                className="h-10 w-full cursor-not-allowed rounded-lg bg-secondary px-3 text-sm text-muted-foreground outline-none"
                value={current.email}
              />
            </label>
            <div className="flex flex-col gap-1.5 text-sm font-medium">
              System role
              <div className="flex h-10 items-center">
                <span
                  className={cn(
                    "inline-flex rounded-xl px-2.5 py-1 text-xs font-medium",
                    roleTone[current.role],
                  )}
                >
                  {ROLE_LABELS[current.role]}
                </span>
              </div>
            </div>
          </div>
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
              <span
                role="alert"
                className="text-xs font-normal text-destructive"
              >
                {phoneError}
              </span>
            ) : (
              <span className="text-xs font-normal text-muted-foreground">
                10 digits starting with 9. Pickup assignments are texted here.
              </span>
            )}
          </div>
          <dl className="grid gap-4 rounded-lg bg-secondary/60 p-4 sm:grid-cols-3">
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Account ID</dt>
              <dd className="mt-1 break-all font-mono text-xs">{current.id}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Date added</dt>
              <dd className="mt-1 text-sm">{dateText(current.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Last active</dt>
              <dd className="mt-1 text-sm">{dateText(current.lastLoginAt)}</dd>
            </div>
          </dl>
          <div className="flex flex-col gap-1.5 text-sm font-medium">
            ID document
            {canManageDocuments && current.hasIdDocument ? (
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
                    iconOnly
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
                      Delete the ID of <strong>{current.name}</strong>{" "}
                      permanently? This can't be undone.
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
            ) : canManageDocuments ? (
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
            ) : (
              <span className="text-xs font-normal text-muted-foreground">
                You don't have permission to view or manage ID documents.
              </span>
            )}
          </div>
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
              onClick={() => (onCancel ? onCancel() : closeModal())}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                busy || (!canEditProfile && !canManageDocuments)
              }
              className="gap-2"
            >
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {saving ? "Saving..." : "Save"}
            </Button>
          </div>
        </form>
      ) : canManagePermissions ? (
        <AccountPermissionsEditor
          account={current}
          onSaved={(updated) => {
            setCurrent(updated);
            onSaved(updated);
          }}
        />
      ) : null}
    </div>
  );
}

function AccountPermissionsEditor({
  account,
  onSaved,
}: {
  account: Account;
  onSaved: (account: Account) => void;
}) {
  const { user, updateUser } = useAuth();
  const [selectedPermissions, setSelectedPermissions] = useState<Permission[]>(
    () => expandPermissions(account.permissions),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const unchanged =
    expandPermissions(account.permissions).length === selectedPermissions.length &&
    expandPermissions(account.permissions).every((permission) =>
      selectedPermissions.includes(permission),
    );

  const save = async () => {
    if (saving || unchanged || account.role === "superadmin") return;
    setSaving(true);
    setError("");
    try {
      const updated = await accountsApi.update(account.id, {
        permissions: selectedPermissions,
      });
      onSaved(updated);
      if (updated.id === user?.id) {
        updateUser({ ...user, permissions: updated.permissions });
      }
      showResult({
        type: "updated",
        title: "Permissions updated",
        message: `Access for ${updated.name} has been updated.`,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      id="account-details-panel-permissions"
      role="tabpanel"
      aria-labelledby="account-details-tab-permissions"
      className="space-y-4"
    >
      {account.role === "superadmin" ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <LockKeyhole className="size-4" />
          Super Admin access is system-managed and cannot be changed here.
        </p>
      ) : null}
      <div className="space-y-4 border-y py-4">
        {permissionGroups.map((group) => {
          const children = group.children.map((child) => child.value);
          const selectedCount = children.filter((child) =>
            selectedPermissions.includes(child),
          ).length;
          const checked = selectedCount === children.length;
          const mixed = selectedCount > 0 && !checked;
          const toggleGroup = () =>
            setSelectedPermissions((current) =>
              checked
                ? current.filter((permission) => !children.includes(permission))
                : [...new Set([...current, ...children])],
            );
          return (
            <section key={group.value} className="rounded-lg border p-4">
              <button
                type="button"
                role="checkbox"
                aria-checked={mixed ? "mixed" : checked}
                disabled={account.role === "superadmin" || saving}
                onClick={toggleGroup}
                className="flex w-full items-start gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span
                  className={cn(
                    "mt-0.5 grid size-5 shrink-0 place-items-center rounded border",
                    checked || mixed
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background",
                  )}
                >
                  {checked ? (
                    <Check className="size-3.5" />
                  ) : mixed ? (
                    <span className="h-0.5 w-2.5 bg-current" />
                  ) : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">
                    {group.label}
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      {selectedCount}/{children.length}
                    </span>
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {group.description}
                  </span>
                </span>
              </button>
              <div className="mt-3 grid gap-2 border-t pt-3 sm:grid-cols-2">
                {group.children.map((child) => {
                  const enabled = selectedPermissions.includes(child.value);
                  return (
                    <button
                      key={child.value}
                      type="button"
                      role="checkbox"
                      aria-checked={enabled}
                      disabled={account.role === "superadmin" || saving}
                      onClick={() =>
                        setSelectedPermissions((current) =>
                          enabled
                            ? current.filter(
                                (permission) => permission !== child.value,
                              )
                            : [...current, child.value],
                        )
                      }
                      className="flex items-start gap-2.5 rounded-md p-2 text-left hover:bg-secondary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span
                        className={cn(
                          "mt-0.5 grid size-4 shrink-0 place-items-center rounded border",
                          enabled
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background",
                        )}
                      >
                        {enabled ? <Check className="size-3" /> : null}
                      </span>
                      <span>
                        <span className="block text-xs font-medium">
                          {child.label}
                        </span>
                        <span className="mt-0.5 block text-xs leading-4 text-muted-foreground">
                          {child.description}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button
          type="button"
          className="gap-2"
          disabled={unchanged || saving || account.role === "superadmin"}
          onClick={() => void save()}
        >
          {saving ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Save className="size-4" />
          )}
          {saving ? "Saving..." : "Save permissions"}
        </Button>
      </div>
    </section>
  );
}

function AccountStatusControl({
  account,
  onSaved,
}: {
  account: Account;
  onSaved: (account: Account) => void;
}) {
  const { user } = useAuth();
  const [request, setRequest] =
    useState<SuperAdminDeactivationRequest | null>(null);
  const [pending, setPending] = useState(false);
  const canManageStatus = Boolean(user && can(user, "accounts:status"));

  useEffect(() => {
    if (
      !canManageStatus ||
      account.role !== "superadmin" ||
      !account.isActive
    ) {
      setRequest(null);
      return;
    }

    let active = true;
    accountsApi
      .listDeactivationRequests()
      .then((requests) => {
        if (active) {
          setRequest(
            requests.find((item) => item.targetId === account.id) ?? null,
          );
        }
      })
      .catch((error) => {
        showResult({
          type: "error",
          title: "Couldn't load deactivation request",
          message: errorMessage(error),
        });
      });

    return () => {
      active = false;
    };
  }, [account.id, account.isActive, account.role, canManageStatus]);

  const toggle = async () => {
    if (pending || user?.id === account.id) return;
    setPending(true);
    try {
      const updated = await accountsApi.update(account.id, {
        isActive: !account.isActive,
      });
      onSaved(updated);
      showResult({
        type: "updated",
        title: updated.isActive ? "Account reactivated" : "Account deactivated",
        message: updated.isActive
          ? `${updated.name} can sign in again.`
          : `${updated.name} can no longer sign in.`,
      });
    } catch (error) {
      showResult({
        type: "error",
        title: "Couldn't update account status",
        message: errorMessage(error),
      });
    } finally {
      setPending(false);
    }
  };

  const handleClick = () => {
    if (account.role !== "superadmin" || !account.isActive) {
      void toggle();
      return;
    }
    if (!request) {
      openModal({
        title: `Deactivate ${account.name}?`,
        size: "sm",
        content: (
          <SuperAdminDeactivationDialog
            accountName={account.name}
            onRequest={async () => {
              const next = await accountsApi.requestSuperAdminDeactivation(
                account.id,
              );
              setRequest(next);
            }}
          />
        ),
      });
      return;
    }
    if (user?.role !== "superadmin") return;
    void (async () => {
      setPending(true);
      try {
        const result = await accountsApi.confirmSuperAdminDeactivation(
          account.id,
        );
        if (result.deactivated && result.account) {
          onSaved(result.account);
          setRequest(null);
          showResult({
            type: "updated",
            title: "Account deactivated",
            message: `${account.name} was deactivated after the required Super Admin confirmations.`,
          });
        } else if (result.request) {
          setRequest(result.request);
          showResult({
            type: "updated",
            title: "Confirmation recorded",
            message: `Your confirmation for ${account.name} was recorded.`,
          });
        }
      } catch (error) {
        showResult({
          type: "error",
          title: "Couldn't confirm deactivation",
          message: errorMessage(error),
        });
      } finally {
        setPending(false);
      }
    })();
  };

  const alreadyConfirmed = Boolean(
    user && request?.confirmationIds.includes(user.id),
  );
  const isRequester = user?.id === request?.requestedById;
  const disabled =
    pending ||
    user?.id === account.id ||
    (account.role === "superadmin" &&
      account.isActive &&
      Boolean(request) &&
      (user?.role !== "superadmin" || isRequester || alreadyConfirmed));
  const label =
    account.role === "superadmin" && account.isActive
      ? request
        ? alreadyConfirmed
          ? "Confirmed"
          : isRequester
            ? "Pending confirmation"
            : "Confirm deactivation"
        : "Request deactivation"
      : account.isActive
        ? "Deactivate account"
        : "Activate account";

  if (!user || !can(user, "accounts:status")) return null;

  return (
    <ActionButton
      icon={
        account.role === "superadmin" && account.isActive
          ? ShieldCheck
          : account.isActive
            ? UserX
            : UserCheck
      }
      label={label}
      title={label}
      tone={account.isActive ? "muted" : "success"}
      loading={pending}
      disabled={disabled}
      onClick={handleClick}
    />
  );
}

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
export function AccountManagementContent({
  roleFilter = "all",
}: {
  roleFilter?: RoleFilter;
}) {
  const { user: me } = useAuth();
  const { navigate } = useDashboardNavigation();
  const canManageStatus = Boolean(me && can(me, "accounts:status"));
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [deactivationRequests, setDeactivationRequests] = useState<
    Record<string, SuperAdminDeactivationRequest>
  >({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedRole, setSelectedRole] = useState<RoleFilter>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | Status>("all");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const [nextAccounts, requests] = await Promise.all([
        accountsApi.list(),
        canManageStatus
          ? accountsApi.listDeactivationRequests()
          : Promise.resolve([]),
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
  }, [canManageStatus]);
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

  const editDetails = (a: Account) => navigate(`/accounts/${encodeURIComponent(a.id)}`);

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
                title: "Deletion scheduled",
                message: `${a.name} can be restored for 30 days before permanent deletion.`,
              });
            })
          }
        />
      ),
    });
  };

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter(
      (a) =>
        (roleFilter === "all" || a.role === roleFilter) &&
        (roleFilter !== "all" ||
          selectedRole === "all" ||
          a.role === selectedRole) &&
        (statusFilter === "all" || statusOf(a) === statusFilter) &&
        (q === "" ||
          a.name.toLowerCase().includes(q) ||
          a.email.toLowerCase().includes(q) ||
          (a.phone ?? "").toLowerCase().includes(q)),
    );
  }, [accounts, search, roleFilter, selectedRole, statusFilter]);

  const roleCounts = useMemo(
    () => ({
      all: accounts.length,
      superadmin: accounts.filter((account) => account.role === "superadmin")
        .length,
      admin: accounts.filter((account) => account.role === "admin").length,
      operator: accounts.filter((account) => account.role === "operator")
        .length,
      staff: accounts.filter((account) => account.role === "staff").length,
    }),
    [accounts],
  );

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

  const roleBadge = (a: Account) => (
    <span
      className={cn(
        "inline-flex rounded-xl px-2 py-0.5 text-xs font-medium",
        roleTone[a.role],
      )}
    >
      {ROLE_LABELS[a.role]}
    </span>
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
    a.role === "superadmin" && me?.role !== "superadmin" && a.id !== me?.id ? (
      <span className="text-xs text-muted-foreground">Restricted</span>
    ) : (
      <div
        className={cn(
          "flex flex-nowrap items-center gap-1",
          wrap && "justify-end",
        )}
      >
        {me && can(me, "accounts:view") ? (
          <button
            type="button"
            title="See details"
            aria-label={`See details for ${a.name}`}
            disabled={Boolean(pending[a.id])}
            onClick={() => editDetails(a)}
            className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
          >
            <Eye className="size-4 text-sky-600 dark:text-sky-400" />
          </button>
        ) : null}
        {me && can(me, "accounts:update") ? (
          <button
            type="button"
            title="Update"
            aria-label={`Update ${a.name}`}
            disabled={Boolean(pending[a.id])}
            onClick={() => editDetails(a)}
            className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
          >
            <Pencil className="size-4 text-amber-600 dark:text-amber-400" />
          </button>
        ) : null}
        {a.id !== me?.id &&
        me &&
        can(me, "accounts:status") ? (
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
              if (
                me.role === "superadmin" &&
                me.id !== request.requestedById
              ) {
                return request.confirmationIds.includes(me.id)
                  ? `Confirmed ${progress}`
                  : `Confirm ${progress}`;
              }
              return `Pending ${progress}`;
            })()}
            tone={a.isActive ? "muted" : "success"}
            iconOnly
            loading={
              pending[a.id] ===
              (a.role === "superadmin" && a.isActive
                ? "deactivation"
                : "toggle")
            }
            disabled={
              Boolean(pending[a.id]) ||
              (a.role === "superadmin" &&
                a.isActive &&
                Boolean(deactivationRequests[a.id]) &&
                (me.role !== "superadmin" ||
                  me.id === deactivationRequests[a.id].requestedById ||
                  deactivationRequests[a.id].confirmationIds.includes(
                    me.id,
                  )))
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
        ) : null}
        {a.id !== me?.id && me && can(me, "accounts:delete") ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              type="button"
              title="More options"
              aria-label={`More options for ${a.name}`}
              className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none"
            >
              <MoreHorizontal className="size-4 text-slate-500 dark:text-slate-400" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="astrix-dashboard min-w-44">
              <DropdownMenuItem
                variant="destructive"
                disabled={Boolean(pending[a.id])}
                onClick={() => remove(a)}
              >
                <Trash2 />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    );

  return (
    <div className="flex w-full flex-col gap-4 p-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">
            {roleFilter === "all"
              ? "Account Management"
              : `${ROLE_LABELS[roleFilter]} Accounts`}
          </h1>
          <p className="text-lg text-muted-foreground">
            Create accounts and control who can do what
          </p>
        </div>
        {me && can(me, "accounts:create") ? <Button
          type="button"
          className="h-10 gap-2 px-3.5"
          onClick={() => setCreating(true)}
        >
          <Plus className="size-4" />
          Add account
        </Button> : null}
      </div>

      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
            <div className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground xl:w-80">
            Search
            <InputGroup className="h-11 w-full border-none bg-secondary px-3 py-1">
              <InputGroupAddon className="pl-0">
                <Search className="size-3.5 text-input-addon-foreground" />
              </InputGroupAddon>
              <InputGroupInput
                className="h-full p-0 px-1.5!"
                aria-label="Search accounts by name, email, or phone number"
                placeholder="Search name, email, or phone..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </InputGroup>
            </div>
            <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-end">
            {roleFilter === "all" ? (
              <div
                role="tablist"
                aria-label="Filter accounts by role"
                className="flex max-w-full items-center gap-1 overflow-x-auto border-b"
              >
                {roleOptions.map((option, index) => (
                  <button
                    key={option.value}
                    id={`accounts-role-tab-${option.value}`}
                    type="button"
                    role="tab"
                    aria-selected={selectedRole === option.value}
                    aria-controls="accounts-list-panel"
                    tabIndex={selectedRole === option.value ? 0 : -1}
                    onClick={() => {
                      setSelectedRole(option.value);
                      setPage(1);
                    }}
                    onKeyDown={(event) => {
                      const nextIndex =
                        event.key === "ArrowRight"
                          ? (index + 1) % roleOptions.length
                          : event.key === "ArrowLeft"
                            ? (index - 1 + roleOptions.length) %
                              roleOptions.length
                            : event.key === "Home"
                              ? 0
                              : event.key === "End"
                                ? roleOptions.length - 1
                                : -1;
                      if (nextIndex < 0) return;
                      event.preventDefault();
                      const nextRole = roleOptions[nextIndex].value;
                      setSelectedRole(nextRole);
                      setPage(1);
                      event.currentTarget.parentElement
                        ?.querySelectorAll<HTMLButtonElement>(
                          '[role="tab"]',
                        )
                        [nextIndex]?.focus();
                    }}
                    className={cn(
                      "inline-flex items-center gap-2 border-b-2 border-transparent px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors",
                      selectedRole === option.value
                        ? "border-primary text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {option.label}
                    <span className="rounded-sm bg-secondary px-1.5 text-xs text-foreground">
                      {roleCounts[option.value]}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
            <label className="flex shrink-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
              Status
              <select
                aria-label="Filter accounts by status"
                className="h-11 min-w-40 rounded-lg border-none bg-secondary px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(
                    statusOptions.find(
                      (option) => option.value === event.target.value,
                    )?.value ?? "all",
                  );
                  setPage(1);
                }}
              >
                {statusOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            </div>
          </div>
        </div>

        <div
          id="accounts-list-panel"
          role={roleFilter === "all" ? "tabpanel" : undefined}
          tabIndex={roleFilter === "all" ? 0 : undefined}
          aria-labelledby={
            roleFilter === "all"
              ? `accounts-role-tab-${selectedRole}`
              : undefined
          }
          className="space-y-5 outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
        >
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
                <TableHead>System role</TableHead>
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
                    <TableCell>{roleBadge(a)}</TableCell>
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
                      System role
                    </dt>
                    <dd className="mt-0.5">{roleBadge(a)}</dd>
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
                <div className="mt-2 flex justify-end">{actions(a, true)}</div>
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
      </div>

      {roleFilter === "all" ? <DeletedAccountsPage embedded /> : null}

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

export function AccountDetailsPage({ accountId }: { accountId: string }) {
  const { navigate } = useDashboardNavigation();
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const accounts = await accountsApi.list();
      setAccount(accounts.find((item) => item.id === accountId) ?? null);
    } catch (error) {
      showResult({
        type: "error",
        title: "Couldn't load account",
        message: errorMessage(error),
      });
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <ListSkeleton rows={4} />;

  if (!account) {
    return (
      <div className="flex w-full flex-col gap-5 p-4">
        <Button
          type="button"
          variant="ghost"
          className="w-fit gap-2"
          onClick={() => navigate("/accounts")}
        >
          <ArrowLeft className="size-4" />
          Back to accounts
        </Button>
        <p className="text-muted-foreground">Account not found.</p>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-5 p-4">
      <Button
        type="button"
        variant="ghost"
        className="w-fit gap-2"
        onClick={() => navigate("/accounts")}
      >
        <ArrowLeft className="size-4" />
        Back to accounts
      </Button>
      <header className="flex flex-col gap-4 rounded-xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <span className="overflow-hidden flex size-16 shrink-0 items-center justify-center rounded-full bg-secondary text-lg font-semibold">
            {account.avatar ? (
              <img
                src={account.avatar}
                alt={`${account.name} profile`}
                className="size-full object-cover"
              />
            ) : (
              initials(account.name)
            )}
          </span>
          <div className="min-w-0 space-y-1">
            <h1 className="truncate text-2xl font-semibold">{account.name}</h1>
            <p className="truncate text-sm text-muted-foreground">
              {account.email}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span
                className={cn(
                  "inline-flex rounded-xl px-2.5 py-1 text-xs font-medium",
                  roleTone[account.role],
                )}
              >
                {ROLE_LABELS[account.role]}
              </span>
              <span
                className={cn(
                  "inline-flex rounded-xl px-2.5 py-1 text-xs font-medium capitalize",
                  statusTone[statusOf(account)],
                )}
              >
                {statusOf(account)}
              </span>
            </div>
          </div>
        </div>
        <AccountStatusControl account={account} onSaved={setAccount} />
      </header>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">Account ID</p>
          <p className="mt-2 break-all font-mono text-xs">{account.id}</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">Date added</p>
          <p className="mt-2 text-sm font-medium">{dateText(account.createdAt)}</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">Last active</p>
          <p className="mt-2 text-sm font-medium">
            {dateText(account.lastLoginAt)}
          </p>
        </div>
      </div>
      <section className="w-full rounded-xl border bg-card p-4 sm:p-6">
        <DetailsEditor
          key={account.id}
          account={account}
          onSaved={setAccount}
          onCancel={() => navigate("/accounts")}
        />
      </section>
    </div>
  );
}
