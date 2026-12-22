// Keep this in sync with frontend/src/features/auth/permissions.ts.
export const ROLES = ["superadmin", "admin", "operator", "staff"];
export const OTP_ROLES = ["superadmin", "admin", "operator"];
export const ADMIN_ROLES = ["superadmin", "admin"];

export const PERMISSIONS = [
  "accounts:manage",
  "accounts:view",
  "accounts:create",
  "accounts:update",
  "accounts:permissions",
  "accounts:status",
  "accounts:delete",
  "accounts:restore",
  "accounts:documents",
  "audit:view",
  "audit:read",
  "audit:export",
  "suppliers:edit",
  "suppliers:view",
  "suppliers:create",
  "suppliers:update",
  "suppliers:archive",
  "suppliers:restore",
  "suppliers:pickups",
  "suppliers:reminder",
  "suppliers:consent",
  "suppliers:approve",
  "suppliers:candidate-approve",
  "suppliers:candidate-reject",
  "inventory:edit",
  "inventory:view",
  "inventory:process",
  "security:manage",
  "security:view",
  "security:update",
  "monitoring:view",
  "monitoring:machine-view",
  "monitoring:compost-view",
  "monitoring:control",
  "monitoring:machine-control",
  "monitoring:compost-control",
  "monitoring:compost-batch-delete",
];

export const PERMISSION_GROUPS = {
  "accounts:manage": [
    "accounts:view",
    "accounts:create",
    "accounts:update",
    "accounts:permissions",
    "accounts:status",
    "accounts:delete",
    "accounts:restore",
    "accounts:documents",
  ],
  "audit:view": ["audit:read", "audit:export"],
  "suppliers:edit": [
    "suppliers:view",
    "suppliers:create",
    "suppliers:update",
    "suppliers:archive",
    "suppliers:restore",
    "suppliers:pickups",
    "suppliers:reminder",
    "suppliers:consent",
  ],
  "suppliers:approve": [
    "suppliers:candidate-approve",
    "suppliers:candidate-reject",
  ],
  "inventory:edit": ["inventory:view", "inventory:process"],
  "security:manage": ["security:view", "security:update"],
  "monitoring:view": ["monitoring:machine-view", "monitoring:compost-view"],
  "monitoring:control": [
    "monitoring:machine-control",
    "monitoring:compost-control",
    "monitoring:compost-batch-delete",
  ],
};

const parentByChild = new Map(
  Object.entries(PERMISSION_GROUPS).flatMap(([parent, children]) =>
    children.map((child) => [child, parent]),
  ),
);

const matrix = {
  superadmin: Object.keys(PERMISSION_GROUPS),
  admin: Object.keys(PERMISSION_GROUPS).filter(
    (permission) => permission !== "security:manage",
  ),
  operator: [
    "suppliers:edit",
    "inventory:edit",
    "monitoring:view",
    "monitoring:control",
  ],
  staff: ["monitoring:view"],
};

export const permissionsForRole = (role) => matrix[role] ?? [];

export const can = (subject, permission) => {
  const permissions =
    subject && typeof subject === "object" && Array.isArray(subject.permissions)
      ? subject.permissions
      : matrix[typeof subject === "string" ? subject : subject?.role] ?? [];
  if (permissions.includes(permission)) return true;

  const children = PERMISSION_GROUPS[permission];
  if (children) return children.every((child) => permissions.includes(child));

  const parent = parentByChild.get(permission);
  return parent ? permissions.includes(parent) : false;
};
