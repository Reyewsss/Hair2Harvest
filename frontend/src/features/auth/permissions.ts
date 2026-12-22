// Keep this in sync with backend/src/modules/auth/utils/permissions.js.
export type Role = "superadmin" | "admin" | "operator" | "staff";
export type Permission =
  | "accounts:manage"
  | "accounts:view"
  | "accounts:create"
  | "accounts:update"
  | "accounts:permissions"
  | "accounts:status"
  | "accounts:delete"
  | "accounts:restore"
  | "accounts:documents"
  | "audit:view"
  | "audit:read"
  | "audit:export"
  | "suppliers:edit"
  | "suppliers:view"
  | "suppliers:create"
  | "suppliers:update"
  | "suppliers:archive"
  | "suppliers:restore"
  | "suppliers:pickups"
  | "suppliers:reminder"
  | "suppliers:consent"
  | "suppliers:approve"
  | "suppliers:candidate-approve"
  | "suppliers:candidate-reject"
  | "inventory:edit"
  | "inventory:view"
  | "inventory:process"
  | "security:manage"
  | "security:view"
  | "security:update"
  | "monitoring:view"
  | "monitoring:machine-view"
  | "monitoring:compost-view"
  | "monitoring:control"
  | "monitoring:machine-control"
  | "monitoring:compost-control"
  | "monitoring:compost-batch-delete";

export type PermissionSubject = Role | { role: Role; permissions?: Permission[] };

export const permissionGroups: {
  value: Permission;
  label: string;
  description: string;
  children: { value: Permission; label: string; description: string }[];
}[] = [
  {
    value: "accounts:manage",
    label: "Manage accounts",
    description: "Manage user accounts and their access.",
    children: [
      { value: "accounts:view", label: "View accounts", description: "View account profiles and the account list." },
      { value: "accounts:create", label: "Create accounts", description: "Add new user accounts." },
      { value: "accounts:update", label: "Update profiles", description: "Edit names and contact details." },
      { value: "accounts:permissions", label: "Manage permissions", description: "Change an account's permissions." },
      { value: "accounts:status", label: "Change account status", description: "Activate or deactivate accounts." },
      { value: "accounts:delete", label: "Delete accounts", description: "Schedule account deletion." },
      { value: "accounts:restore", label: "Restore accounts", description: "Restore deleted accounts." },
      { value: "accounts:documents", label: "Manage ID documents", description: "View, upload, or remove account ID documents." },
    ],
  },
  {
    value: "audit:view",
    label: "View audit log",
    description: "Review account, security, and system activity.",
    children: [
      { value: "audit:read", label: "View audit entries", description: "Browse account, security, and system activity." },
      { value: "audit:export", label: "Export audit entries", description: "Download audit records." },
    ],
  },
  {
    value: "suppliers:edit",
    label: "Manage contributors",
    description: "Manage contributor records and pickup operations.",
    children: [
      { value: "suppliers:view", label: "View contributors", description: "Browse contributor profiles and pickup schedules." },
      { value: "suppliers:create", label: "Add contributors", description: "Register contributor shops." },
      { value: "suppliers:update", label: "Update contributor details", description: "Edit shop information and records." },
      { value: "suppliers:archive", label: "Archive contributors", description: "Archive active contributor shops." },
      { value: "suppliers:restore", label: "Restore contributors", description: "Restore archived contributor shops." },
      { value: "suppliers:pickups", label: "Manage pickups", description: "Schedule and update pickup assignments." },
      { value: "suppliers:reminder", label: "Send pickup reminders", description: "Send pickup reminders to contributors." },
      { value: "suppliers:consent", label: "View consent documents", description: "Open contributor consent documents." },
    ],
  },
  {
    value: "suppliers:approve",
    label: "Review contributors",
    description: "Review candidate contributor shops.",
    children: [
      { value: "suppliers:candidate-approve", label: "Approve candidates", description: "Approve candidate shops." },
      { value: "suppliers:candidate-reject", label: "Reject candidates", description: "Reject candidate shops." },
    ],
  },
  {
    value: "inventory:edit",
    label: "Manage inventory",
    description: "View inventory records and process material.",
    children: [
      { value: "inventory:view", label: "View inventory", description: "View stock and inventory logs." },
      { value: "inventory:process", label: "Process inventory", description: "Record material processed into compost." },
    ],
  },
  {
    value: "security:manage",
    label: "Manage security",
    description: "Review and change security settings.",
    children: [
      { value: "security:view", label: "View security settings", description: "Read security configuration." },
      { value: "security:update", label: "Update security settings", description: "Change security configuration." },
    ],
  },
  {
    value: "monitoring:view",
    label: "View monitoring",
    description: "View live machine and composting dashboards.",
    children: [
      { value: "monitoring:machine-view", label: "View machine monitoring", description: "View machine sensors, status, and history." },
      { value: "monitoring:compost-view", label: "View compost monitoring", description: "View compost batches and sensor data." },
    ],
  },
  {
    value: "monitoring:control",
    label: "Control monitoring",
    description: "Operate machine and compost monitoring features.",
    children: [
      { value: "monitoring:machine-control", label: "Control machine", description: "Start, stop, and simulate machine operation." },
      { value: "monitoring:compost-control", label: "Control composting", description: "Create, update, and complete compost batches." },
      { value: "monitoring:compost-batch-delete", label: "Delete live compost batches", description: "Delete shared live monitoring batch records." },
    ],
  },
];

const childrenByParent = new Map(
  permissionGroups.map((group) => [group.value, group.children.map((child) => child.value)]),
);
const parentByChild = new Map(
  permissionGroups.flatMap((group) =>
    group.children.map((child) => [child.value, group.value] as const),
  ),
);

export function expandPermissions(permissions: Permission[]): Permission[] {
  const expanded = new Set<Permission>();
  for (const permission of permissions) {
    const children = childrenByParent.get(permission);
    if (children) children.forEach((child) => expanded.add(child));
    else expanded.add(permission);
  }
  return [...expanded];
}

const matrix: Record<Role, Permission[]> = {
  superadmin: permissionGroups.map((group) => group.value),
  admin: permissionGroups
    .filter((group) => group.value !== "security:manage")
    .map((group) => group.value),
  operator: ["suppliers:edit", "inventory:edit", "monitoring:view", "monitoring:control"],
  staff: ["monitoring:view"],
};

export const permissionsForRole = (role: Role): Permission[] => matrix[role];

export const can = (subject: PermissionSubject, permission: Permission) => {
  const permissions =
    typeof subject === "string" ? matrix[subject] : subject.permissions;
  if (!permissions) return false;
  if (permissions.includes(permission)) return true;

  const children = childrenByParent.get(permission);
  if (children) return children.every((child) => permissions.includes(child));

  const parent = parentByChild.get(permission);
  return parent ? permissions.includes(parent) : false;
};

export const ROLE_LABELS: Record<Role, string> = {
  superadmin: "Super Admin",
  admin: "Admin",
  operator: "Operator",
  staff: "Staff",
};

export const isAdminRole = (role?: Role) => role === "admin" || role === "superadmin";

const pageRules: { prefix: string; permission: Permission }[] = [
  { prefix: "/accounts", permission: "accounts:view" },
  { prefix: "/suppliers", permission: "suppliers:view" },
  { prefix: "/audit", permission: "audit:read" },
  { prefix: "/security", permission: "security:view" },
  { prefix: "/machine", permission: "monitoring:machine-view" },
  { prefix: "/composting", permission: "monitoring:compost-view" },
  { prefix: "/inventory", permission: "inventory:view" },
];

export const canAccessPath = (subject: PermissionSubject, pathname: string) =>
  pageRules.every(
    (rule) => !pathname.startsWith(rule.prefix) || can(subject, rule.permission),
  );
