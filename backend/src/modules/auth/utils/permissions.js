// Keep this in sync with frontend/src/features/auth/permissions.ts.
export const ROLES = ["superadmin", "admin", "operator", "staff"];

// Admin and operator sign in with an emailed code (2-step).
// Staff signs in with email + password only.
export const OTP_ROLES = ["superadmin", "admin", "operator"];

// Roles with administrator-level access (everything an admin can do).
export const ADMIN_ROLES = ["superadmin", "admin"];

export const PERMISSIONS = [
  "accounts:manage",
  "audit:view",
  "suppliers:edit",
  "suppliers:approve",
  "inventory:edit",
  "security:manage",
  "monitoring:view",
  "monitoring:control",
];

const matrix = {
  // Super Admin = Admin + control of security settings.
  superadmin: ["accounts:manage", "audit:view", "suppliers:edit", "suppliers:approve", "inventory:edit", "security:manage", "monitoring:view", "monitoring:control"],
  admin: ["accounts:manage", "audit:view", "suppliers:edit", "suppliers:approve", "inventory:edit", "monitoring:view", "monitoring:control"],
  operator: ["suppliers:edit", "inventory:edit", "monitoring:view", "monitoring:control"],
  staff: ["monitoring:view"],
};

export const permissionsForRole = (role) => matrix[role] ?? [];

export const can = (subject, permission) => {
  if (subject && typeof subject === "object" && Array.isArray(subject.permissions)) {
    return subject.permissions.includes(permission);
  }
  const role = typeof subject === "string" ? subject : subject?.role;
  return matrix[role]?.includes(permission) ?? false;
};