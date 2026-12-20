// Keep this in sync with backend/src/modules/auth/utils/permissions.js.
// The backend is the real gatekeeper; this file only decides what the UI shows.
export type Role = "superadmin" | "admin" | "operator" | "staff";
export type Permission =
  | "accounts:manage"
  | "audit:view"
  | "suppliers:edit"
  | "suppliers:approve"
  | "inventory:edit"
  | "security:manage"
  | "monitoring:view" // see the Machine and Compost pages (every role)
  | "monitoring:control"; // start/stop, simulate, change batches (not Staff)

export type PermissionSubject = Role | { role: Role; permissions?: Permission[] };

export const permissionOptions: {
  value: Permission;
  label: string;
  description: string;
}[] = [
  { value: "accounts:manage", label: "Manage accounts", description: "Create accounts, manage access and restore deleted accounts." },
  { value: "audit:view", label: "View audit log", description: "Read account, security and system activity history." },
  { value: "suppliers:edit", label: "Manage contributors", description: "Edit, archive and restore contributor shops." },
  { value: "suppliers:approve", label: "Review contributors", description: "Approve or reject candidate shops." },
  { value: "inventory:edit", label: "Manage inventory", description: "Record and manage inventory operations." },
  { value: "security:manage", label: "Manage security", description: "View and update security settings." },
  { value: "monitoring:view", label: "View monitoring", description: "View machine and composting dashboards." },
  { value: "monitoring:control", label: "Control monitoring", description: "Start, stop and control machine simulations." },
];

export const ROLE_LABELS: Record<Role, string> = {
  superadmin: "Super Admin",
  admin: "Admin",
  operator: "Operator",
  staff: "Staff",
};

const matrix: Record<Role, Permission[]> = {
  superadmin: ["accounts:manage", "audit:view", "suppliers:edit", "suppliers:approve", "inventory:edit", "security:manage", "monitoring:view", "monitoring:control"],
  admin: ["accounts:manage", "audit:view", "suppliers:edit", "suppliers:approve", "inventory:edit", "monitoring:view", "monitoring:control"],
  operator: ["suppliers:edit", "inventory:edit", "monitoring:view", "monitoring:control"],
  // Staff can watch Machine and Compost but not control or simulate anything.
  staff: ["monitoring:view"], // otherwise read-only
};

export const permissionsForRole = (role: Role): Permission[] => matrix[role];

export const can = (subject: PermissionSubject, permission: Permission) => {
  if (typeof subject !== "string" && Array.isArray(subject.permissions)) {
    return subject.permissions.includes(permission);
  }
  const role = typeof subject === "string" ? subject : subject.role;
  return matrix[role].includes(permission);
};

// Administrator-level roles (Super Admin has everything Admin has).
export const isAdminRole = (role?: Role) => role === "admin" || role === "superadmin";

// Pages that need a permission. Everything not listed is open to every signed-in role.
const pageRules: { prefix: string; permission: Permission }[] = [
  { prefix: "/accounts", permission: "accounts:manage" },
  { prefix: "/security", permission: "security:manage" },
  { prefix: "/machine", permission: "monitoring:view" },
  { prefix: "/composting", permission: "monitoring:view" },
  { prefix: "/inventory/schedule", permission: "inventory:edit" },
  { prefix: "/inventory/tracking", permission: "inventory:edit" },
  { prefix: "/inventory/rejected", permission: "inventory:edit" },
];

export const canAccessPath = (subject: PermissionSubject, pathname: string) =>
  pageRules.every(
    (rule) => !pathname.startsWith(rule.prefix) || can(subject, rule.permission),
  );