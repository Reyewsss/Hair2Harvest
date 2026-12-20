import { useEffect, useMemo, useState } from "react";
import { Check, LockKeyhole, Save } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { PageSkeleton } from "@/shared/ui/page-skeleton";
import { showResult } from "@/shared/ui/result-modal";
import { errorMessage } from "@/lib/api";
import { useAuth } from "@/features/auth/context/auth-context";
import {
  ROLE_LABELS,
  permissionOptions,
  type Permission,
} from "@/features/auth/permissions";
import { accountsApi, type Account } from "./accounts-api";

export function PermissionsControlPage() {
  const { user, updateUser } = useAuth();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [selectedPermissions, setSelectedPermissions] = useState<Permission[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    accountsApi
      .list()
      .then((data) => {
        if (!active) return;
        setAccounts(data);
        const firstAccount = data[0];
        setSelectedId((current) => current || firstAccount?.id || "");
        setSelectedPermissions(firstAccount?.permissions ?? []);
      })
      .catch((error) => {
        showResult({
          type: "error",
          title: "Couldn't load accounts",
          message: errorMessage(error),
        });
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const account = accounts.find((item) => item.id === selectedId);
  const effective = account?.permissions ?? [];
  const unchanged = useMemo(
    () =>
      effective.length === selectedPermissions.length &&
      effective.every((permission) => selectedPermissions.includes(permission)),
    [effective, selectedPermissions],
  );

  const chooseAccount = (id: string) => {
    setSelectedId(id);
    setSelectedPermissions(
      accounts.find((item) => item.id === id)?.permissions ?? [],
    );
  };

  const togglePermission = (permission: Permission) => {
    setSelectedPermissions((current) =>
      current.includes(permission)
        ? current.filter((value) => value !== permission)
        : [...current, permission],
    );
  };

  const save = async () => {
    if (!account || saving || account.role === "superadmin") return;
    setSaving(true);
    try {
      const updated = await accountsApi.update(account.id, {
        permissions: selectedPermissions,
      });
      setAccounts((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      if (updated.id === user?.id)
        updateUser({ ...user, permissions: updated.permissions });
      showResult({
        type: "updated",
        title: "Permissions updated",
        message: `Access for ${updated.name} has been updated.`,
      });
    } catch (error) {
      showResult({
        type: "error",
        title: "Couldn't update permissions",
        message: errorMessage(error),
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageSkeleton variant="table" />;

  return (
    <div className="flex w-full flex-col gap-5 p-4">
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">Permission Control</h1>
          <p className="text-lg text-muted-foreground">
            Set access individually for each account.
          </p>
        </div>
        <Button
          type="button"
          className="h-10 gap-2 px-4"
          disabled={
            !account || unchanged || saving || account.role === "superadmin"
          }
          onClick={() => void save()}
        >
          <Save className="size-4" />
          {saving ? "Saving..." : "Save permissions"}
        </Button>
      </header>

      <section className="flex flex-col gap-5">
        {accounts.length === 0 ? (
          <p className="py-10 text-center text-muted-foreground">
            No active accounts.
          </p>
        ) : (
          <>
            <label className="flex max-w-xl flex-col gap-2 text-sm font-medium">
              Account
              <select
                className="h-11 rounded-lg bg-secondary px-3 outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                value={selectedId}
                onChange={(event) => chooseAccount(event.target.value)}
              >
                {accounts.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.email}
                  </option>
                ))}
              </select>
            </label>

            {account?.role === "superadmin" ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <LockKeyhole className="size-4" />
                Super Admin access is system-managed and cannot be changed here.
              </p>
            ) : null}

            <div className="grid gap-x-8 gap-y-5 border-y py-5 sm:grid-cols-2 xl:grid-cols-3">
              {permissionOptions.map((option) => {
                const enabled = selectedPermissions.includes(option.value);
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={enabled}
                    disabled={account?.role === "superadmin"}
                    onClick={() => togglePermission(option.value)}
                    className={`flex min-h-20 items-start gap-3 border-b border-border/70 pb-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60 ${enabled ? "text-foreground" : "text-muted-foreground"}`}
                  >
                    <span
                      className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded border ${enabled ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background"}`}
                    >
                      {enabled ? <Check className="size-3.5" /> : null}
                    </span>
                    <span className="space-y-1">
                      <span className="block text-sm font-medium">
                        {option.label}
                      </span>
                      <span className="block text-xs leading-5 text-muted-foreground">
                        {option.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {account ? (
              <p className="text-xs text-muted-foreground">
                System role: {ROLE_LABELS[account.role]}. Changes take effect
                immediately and end the account’s other active sessions.
              </p>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
