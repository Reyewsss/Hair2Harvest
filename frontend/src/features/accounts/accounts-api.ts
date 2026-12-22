import { API_BASE, api } from "@/lib/api";
import type { Permission, Role } from "@/features/auth/permissions";

export interface Account {
  accountRef: string;
  isCurrentUser: boolean;
  firstName: string;
  lastName: string;
  name: string;
  email: string;
  phone?: string;
  /** Profile photo as a data URL. Only the account list sends it. */
  avatar?: string | null;
  /** True when a staff ID file is on record (the file itself is only served to account managers). */
  hasIdDocument?: boolean;
  role: Role;
  permissions: Permission[];
  isActive: boolean;
  deletedAt?: string | null;
  deletedWasActive?: boolean | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface NewAccount {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  password: string;
}

export interface SuperAdminDeactivationRequest {
  targetRef: string | null;
  targetName: string | null;
  requestedByCurrentUser: boolean;
  currentUserConfirmed: boolean;
  confirmationCount: number;
  requiredConfirmations: number;
}

const accountPath = (accountRef: string) => encodeURIComponent(accountRef);

// All of these are administrator-only on the server.
export const accountsApi = {
  list: () => api<{ accounts: Account[] }>("/accounts").then((r) => r.accounts),
  listDeleted: () => api<{ accounts: Account[] }>("/accounts/deleted").then((r) => r.accounts),
  restore: (accountRef: string) =>
    api<{ account: Account }>(`/accounts/${accountPath(accountRef)}/restore`, { method: "POST", body: {} }).then((r) => r.account),
  listDeactivationRequests: () =>
    api<{ requests: SuperAdminDeactivationRequest[] }>("/accounts/deactivation-requests").then((r) => r.requests),
  requestSuperAdminDeactivation: (accountRef: string) =>
    api<{ request: SuperAdminDeactivationRequest }>(`/accounts/${accountPath(accountRef)}/deactivation-request`, { method: "POST" }).then((r) => r.request),
  confirmSuperAdminDeactivation: (accountRef: string) =>
    api<{ request?: SuperAdminDeactivationRequest; account?: Account; deactivated: boolean }>(
      `/accounts/${accountPath(accountRef)}/deactivation-confirmation`,
      { method: "POST" },
    ),
  create: (input: NewAccount) =>
    api<{ account: Account }>("/accounts", { body: input }).then((r) => r.account),
  update: (
    accountRef: string,
    patch: Partial<Pick<Account, "firstName" | "lastName" | "name" | "isActive" | "phone" | "permissions">> & {
      password?: string;
    },
  ) =>
    api<{ account: Account }>(`/accounts/${accountPath(accountRef)}`, { method: "PATCH", body: patch }).then(
      (r) => r.account,
    ),
  /** Uploads (or replaces) the optional staff ID: PDF, JPG or PNG, 5 MB max. */
  uploadId: async (accountRef: string, file: File) => {
    const body = new FormData();
    body.append("idDocument", file);
    const data = await api<{ account: Account }>(`/accounts/${accountPath(accountRef)}/id-document`, { method: "POST", body });
    return data.account;
  },
  removeId: (accountRef: string) =>
    api<{ account: Account }>(`/accounts/${accountPath(accountRef)}/id-document`, { method: "DELETE" }).then((r) => r.account),
  idUrl: (accountRef: string) => `${API_BASE}/accounts/${accountPath(accountRef)}/id-document`,
  requestDeleteOtp: (accountRef: string) =>
    api<{ message: string }>(`/accounts/${accountPath(accountRef)}/delete-otp`, { method: "POST" }),
  remove: (accountRef: string, otp: string) =>
    api<{ message: string; account: Account }>(`/accounts/${accountPath(accountRef)}`, { method: "DELETE", body: { otp } }),
};