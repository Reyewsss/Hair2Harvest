import { useCallback, useEffect, useState } from "react";
import { ArchiveRestore, RefreshCw } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { ActionButton } from "@/shared/ui/action-button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/ui/table";
import { PageSkeleton } from "@/shared/ui/page-skeleton";
import { errorMessage } from "@/lib/api";
import { showResult } from "@/shared/ui/result-modal";
import { notifyAccountsChanged } from "@/features/dashboard-shell/components/sidebar";
import { accountsApi, type Account } from "./accounts-api";

const RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

function daysRemaining(deletedAt?: string | null) {
  if (!deletedAt) return 0;
  return Math.max(
    0,
    RETENTION_DAYS -
      Math.floor((Date.now() - new Date(deletedAt).getTime()) / DAY_MS),
  );
}

export function DeletedAccountsPage({
  embedded = false,
}: {
  embedded?: boolean;
}) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setAccounts(await accountsApi.listDeleted());
    } catch (error) {
      showResult({
        type: "error",
        title: "Couldn't load deleted accounts",
        message: errorMessage(error),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    window.addEventListener("accounts:changed", load);
    return () => window.removeEventListener("accounts:changed", load);
  }, [load]);

  const restore = async (account: Account) => {
    setPending((current) => ({ ...current, [account.accountRef]: true }));
    try {
      await accountsApi.restore(account.accountRef);
      setAccounts((current) =>
        current.filter((item) => item.accountRef !== account.accountRef),
      );
      notifyAccountsChanged();
      showResult({
        type: "restored",
        title: "Account restored",
        message: `${account.name} has been restored.`,
      });
    } catch (error) {
      showResult({
        type: "error",
        title: "Couldn't restore account",
        message: errorMessage(error),
      });
    } finally {
      setPending((current) => ({ ...current, [account.accountRef]: false }));
    }
  };

  if (loading) return <PageSkeleton variant="table" />;

  const Heading = embedded ? "h2" : "h1";

  return (
    <div
      className={`flex w-full flex-col gap-5 ${
        embedded ? "border-t pt-5" : "p-4"
      }`}
    >
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <Heading className="text-xl font-semibold">Recently Deleted</Heading>
          <p className="text-lg text-muted-foreground">
            Accounts remain recoverable for 30 days before permanent deletion.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="h-10 gap-2 px-3.5"
          onClick={() => void load()}
        >
          <RefreshCw className="size-4" />
          Refresh
        </Button>
      </header>

      <div className="overflow-x-auto">
        <Table className="min-w-[700px]">
          <TableHeader>
            <TableRow>
              <TableHead>Account</TableHead>
              <TableHead>Deleted on</TableHead>
              <TableHead>Time remaining</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {accounts.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={4}
                  className="py-10 text-center text-muted-foreground"
                >
                  No accounts are awaiting permanent deletion.
                </TableCell>
              </TableRow>
            ) : (
              accounts.map((account) => {
                const remaining = daysRemaining(account.deletedAt);
                return (
                  <TableRow key={account.accountRef}>
                    <TableCell>
                      <p className="font-medium">{account.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {account.email}
                      </p>
                    </TableCell>
                    <TableCell>
                      {account.deletedAt
                        ? new Date(account.deletedAt).toLocaleDateString()
                        : "—"}
                    </TableCell>
                    <TableCell>{remaining} days</TableCell>
                    <TableCell className="text-right">
                      <ActionButton
                        icon={ArchiveRestore}
                        label="Restore"
                        title="Restore account"
                        tone="success"
                        iconOnly
                        loading={pending[account.accountRef]}
                        disabled={pending[account.accountRef] || remaining === 0}
                        onClick={() => restore(account)}
                      />
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
