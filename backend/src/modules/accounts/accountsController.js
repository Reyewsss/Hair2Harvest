import { User, toAccountApiJSON } from "../auth/authModel.js";
import {
  ADMIN_ROLES,
  PERMISSION_GROUPS,
  PERMISSIONS,
  can,
  permissionsForRole,
} from "../auth/utils/permissions.js";
import { validatePassword } from "../auth/utils/passwordPolicy.js";
import { checkEmail } from "../auth/utils/emailCheck.js";
import { recordAudit } from "../audit/auditController.js";
import { toE164 } from "../suppliers/utils/sms.js";
import { deleteConsentDocument } from "../suppliers/uploadConfig.js";
import { current as securitySettings } from "../security/securitySettings.js";
import { SuperAdminDeactivationRequest } from "./superAdminDeactivationModel.js";
import { canSendOtp, checkOtp, issueOtp } from "../auth/utils/otp.js";
import { sendOtpEmail } from "../auth/mailConfig/email.js";

const clean = (value) => String(value ?? "").trim();
const fullName = (first, last) => [first, last].filter(Boolean).join(" ").trim();
export const ACCOUNT_RETENTION_DAYS = 30;
const ACCOUNT_RETENTION_MS = ACCOUNT_RETENTION_DAYS * 24 * 60 * 60 * 1000;

// Accepts { firstName, lastName } (new) or { name } (legacy).
function splitName(body) {
  const firstName = clean(body?.firstName);
  const lastName = clean(body?.lastName);
  if (firstName || lastName) return { firstName, lastName };

  const full = clean(body?.name);
  if (!full) return { firstName: "", lastName: "" };
  const [first, ...rest] = full.split(/\s+/);
  return { firstName: first ?? "", lastName: rest.join(" ") };
}

// Keeps the system from losing its last administrator. A Super Admin can only be
// replaced by another Super Admin; an Admin by any other administrator-level account.
const anotherAdminExists = async (user) =>
  (await User.countDocuments({
    role: user.role === "superadmin" ? "superadmin" : { $in: ADMIN_ROLES },
    isActive: true,
    _id: { $ne: user._id },
  })) > 0;

const anotherAccountManagerExists = async (user) =>
  (await User.countDocuments({
    _id: { $ne: user._id },
    isActive: true,
    deletedAt: null,
    $or: [
      { permissions: "accounts:manage" },
      {
        $and: PERMISSION_GROUPS["accounts:manage"].map((permission) => ({
          permissions: permission,
        })),
      },
      { permissions: { $exists: false }, role: { $in: ADMIN_ROLES } },
    ],
  })) > 0;

const isAdminLevel = (role) => ADMIN_ROLES.includes(role);
const activeSuperAdminCount = () =>
  User.countDocuments({ role: "superadmin", isActive: true });
const belowMinimumSuperAdmins = async (res) => {
  const count = await activeSuperAdminCount();
  const minimum = securitySettings().minimumSuperAdminCount;
  if (count <= minimum) {
    res.status(409).json({
      message: `This action would leave fewer than ${minimum} active Super Admin accounts.`,
    });
    return true;
  }
  return false;
};

const idString = (id) => String(id?._id ?? id);
const serializeDeactivationRequest = async (request, currentUserId) => {
  const target = request.targetId?.name
    ? request.targetId
    : await User.findById(request.targetId);
  const targetAccount = target
    ? await toAccountApiJSON(target, currentUserId)
    : null;
  return {
    targetRef: targetAccount?.accountRef ?? null,
    targetName: target?.name ?? null,
    requestedByCurrentUser: idString(request.requestedBy) === idString(currentUserId),
    currentUserConfirmed: (request.confirmations ?? []).some(
      (id) => idString(id) === idString(currentUserId),
    ),
    confirmationCount: (request.confirmations ?? []).length,
    requiredConfirmations: securitySettings().superAdminDeactivationApprovals,
  };
};

const findTarget = async (req, res) => {
  if (!req.params.accountRef) {
    res.status(404).json({ message: "Account not found." });
    return null;
  }
  const user = await User.findOne({ accountRef: req.params.accountRef, deletedAt: null }).select("+deletionOtp");
  if (!user) res.status(404).json({ message: "Account not found." });
  return user;
};

export const listAccounts = async (req, res) => {
  const users = await User.find({ deletedAt: null }).select("+avatar").sort({ createdAt: -1 });
  const accounts = await Promise.all(users.map(async (user) => ({
    ...(await toAccountApiJSON(user, req.user._id)),
    avatar: user.avatar ?? null,
  })));
  res.json({ accounts });
};

export const listDeletedAccounts = async (req, res) => {
  const users = await User.find({ deletedAt: { $ne: null } })
    .select("+avatar")
    .sort({ deletedAt: -1 });
  const accounts = await Promise.all(users.map(async (user) => ({
    ...(await toAccountApiJSON(user, req.user._id)),
    avatar: user.avatar ?? null,
  })));
  res.json({ accounts });
};

export const listSuperAdminDeactivationRequests = async (req, res) => {
  const requests = await SuperAdminDeactivationRequest.find()
    .populate("targetId", "name accountRef");
  res.json({
    requests: await Promise.all(
      requests.map((request) => serializeDeactivationRequest(request, req.user._id)),
    ),
  });
};

export const requestSuperAdminDeactivation = async (req, res) => {
  const target = await findTarget(req, res);
  if (!target) return;
  if (target.role !== "superadmin" || !target.isActive) {
    return res.status(400).json({ message: "Only an active Super Admin account can be requested for deactivation." });
  }
  if (await belowMinimumSuperAdmins(res)) return;
  if (target.id === req.user.id) {
    return res.status(400).json({ message: "You can't request deactivation of your own account." });
  }

  const existing = await SuperAdminDeactivationRequest.findOne({ targetId: target._id });
  if (existing) {
    return res.json({
      request: await serializeDeactivationRequest(existing, req.user._id),
    });
  }

  const required = securitySettings().superAdminDeactivationApprovals;
  const eligible = await User.countDocuments({
    role: "superadmin",
    isActive: true,
    _id: { $nin: [target._id, req.user._id] },
  });
  if (eligible < required) {
    return res.status(409).json({
      message: `This request needs ${required} other active Super Admin confirmation${required === 1 ? "" : "s"}, but only ${eligible} are available.`,
    });
  }

  try {
    const request = await SuperAdminDeactivationRequest.create({
      targetId: target._id,
      requestedBy: req.user._id,
      confirmations: [],
    });
    return res.status(201).json({
      request: await serializeDeactivationRequest(request, req.user._id),
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
    const request = await SuperAdminDeactivationRequest.findOne({ targetId: target._id });
    if (!request) throw error;
    return res.json({
      request: await serializeDeactivationRequest(request, req.user._id),
    });
  }
};

export const confirmSuperAdminDeactivation = async (req, res) => {
  if (req.user.role !== "superadmin") {
    return res.status(403).json({ message: "Only a Super Admin can confirm this request." });
  }

  const target = await findTarget(req, res);
  if (!target) return;
  if (target.role !== "superadmin" || !target.isActive) {
    await SuperAdminDeactivationRequest.deleteOne({ targetId: target._id });
    return res.status(409).json({ message: "The Super Admin account is no longer active." });
  }
  if (target.id === req.user.id) {
    return res.status(400).json({ message: "You can't confirm deactivation of your own account." });
  }

  const existing = await SuperAdminDeactivationRequest.findOne({ targetId: target._id });
  if (!existing) return res.status(404).json({ message: "No pending deactivation request was found." });
  if (idString(existing.requestedBy) === req.user.id) {
    return res.status(403).json({ message: "Another Super Admin must confirm your request." });
  }
  let request = existing;
  const alreadyConfirmed = (existing.confirmations ?? []).some(
    (id) => idString(id) === req.user.id,
  );
  if (!alreadyConfirmed) {
    request = await SuperAdminDeactivationRequest.findOneAndUpdate(
      {
        targetId: target._id,
        requestedBy: { $ne: req.user._id },
        confirmations: { $ne: req.user._id },
      },
      { $addToSet: { confirmations: req.user._id } },
      { new: true },
    );
    if (!request) {
      request = await SuperAdminDeactivationRequest.findOne({ targetId: target._id });
      if (!request || !(request.confirmations ?? []).some((id) => idString(id) === req.user.id)) {
        return res.status(404).json({ message: "No pending deactivation request was found." });
      }
    }
  }

  const activeConfirmations = await User.countDocuments({
    _id: { $in: request.confirmations },
    role: "superadmin",
    isActive: true,
  });
  const required = securitySettings().superAdminDeactivationApprovals;
  if (activeConfirmations < required) {
    return res.json({
      request: await serializeDeactivationRequest(request, req.user._id),
      deactivated: false,
      alreadyConfirmed,
    });
  }
  if (await belowMinimumSuperAdmins(res)) return;

  const deactivated = await User.findOneAndUpdate(
    { _id: target._id, role: "superadmin", isActive: true },
    { $set: { isActive: false }, $inc: { tokenVersion: 1 } },
    { new: true },
  );
  if (!deactivated) {
    await SuperAdminDeactivationRequest.deleteOne({ targetId: target._id });
    const latestTarget = await User.findById(target._id);
    if (latestTarget && !latestTarget.isActive) {
      return res.json({
        account: await toAccountApiJSON(latestTarget, req.user._id),
        deactivated: true,
      });
    }
    return res.status(409).json({ message: "The Super Admin account is no longer active." });
  }

  await SuperAdminDeactivationRequest.deleteOne({ targetId: target._id });
  await recordAudit({
    req,
    action: "update",
    module: "accounts",
    item: `${deactivated.name} (${deactivated.email})`,
    itemId: deactivated._id.toString(),
    remarks: `account deactivated after ${activeConfirmations} Super Admin confirmation${activeConfirmations === 1 ? "" : "s"}`,
  });
  res.json({
    account: await toAccountApiJSON(deactivated, req.user._id),
    deactivated: true,
  });
};

export const createAccount = async (req, res) => {
  const { firstName, lastName } = splitName(req.body);
  const email = clean(req.body?.email).toLowerCase();
  const role = "staff";
  const { password } = req.body ?? {};
  const rawPhone = clean(req.body?.phone);
  const phone = rawPhone ? toE164(rawPhone) : "";
  if (rawPhone && !phone) return res.status(400).json({ message: "Enter a valid PH mobile number, or leave it blank." });

  if (!firstName) return res.status(400).json({ message: "Enter a first name." });
  if (!lastName) return res.status(400).json({ message: "Enter a last name." });
  const emailProblem = await checkEmail(email);
  if (emailProblem) return res.status(400).json({ message: emailProblem });
  if (req.body?.role !== undefined && req.body.role !== "staff") {
    return res.status(400).json({ message: "New accounts start with basic access. Configure permissions after creation." });
  }
  const problem = validatePassword(password);
  if (problem) return res.status(400).json({ message: problem });
  if (await User.exists({ email })) {
    return res.status(409).json({ message: "An account with this email already exists." });
  }

  const user = await User.create({
    firstName,
    lastName,
    name: fullName(firstName, lastName),
    email,
    phone: phone || undefined,
    role,
    permissions: permissionsForRole(role),
    password,
    mustChangePassword: true, // the admin chose this password, so the person must replace it
    createdBy: req.user.id,
  });

  await recordAudit({
    req,
    action: "create",
    module: "accounts",
    item: `${user.name} (${user.email})`,
    itemId: user._id.toString(),
    remarks: `Created ${role} account`,
  });

  res.status(201).json({ account: await toAccountApiJSON(user, req.user._id) });
};

export const updateAccount = async (req, res) => {
  const user = await findTarget(req, res);
  if (!user) return;

  if (req.body?.role !== undefined) {
    return res.status(400).json({ message: "Roles are system-managed. Change access in Permission Control." });
  }
  const { isActive, password, permissions } = req.body ?? {};
  const isSelf = user.id === req.user.id;
  if (
    user.isActive &&
    isActive === false &&
    user.role === "superadmin"
  ) {
    return res.status(409).json({ message: "Request Super Admin confirmations to deactivate this account." });
  }
  let invalidateSessions = false;
  const changes = [];

  const hasFirstName = req.body?.firstName !== undefined;
  const hasLastName = req.body?.lastName !== undefined;
  const hasLegacyName = req.body?.name !== undefined;

  if (hasFirstName || hasLastName || hasLegacyName) {
    const { firstName, lastName } = splitName({
      firstName: hasFirstName ? req.body.firstName : user.firstName,
      lastName: hasLastName ? req.body.lastName : user.lastName,
      name: hasLegacyName ? req.body.name : user.name,
    });

    if (!firstName) return res.status(400).json({ message: "Enter a first name." });
    if (!lastName) return res.status(400).json({ message: "Enter a last name." });

    const next = fullName(firstName, lastName);
    if (next !== user.name) changes.push(`name: ${user.name} → ${next}`);
    user.firstName = firstName;
    user.lastName = lastName;
    user.name = next;
  }

  if (req.body?.phone !== undefined) {
    const rawPhone = clean(req.body.phone);
    const phone = rawPhone ? toE164(rawPhone) : "";
    if (rawPhone && !phone) return res.status(400).json({ message: "Enter a valid PH mobile number, or leave it blank." });
    if ((phone || "") !== (user.phone || "")) {
      changes.push("phone updated");
      user.phone = phone || undefined;
    }
  }

  if (permissions !== undefined) {
    if (!Array.isArray(permissions) || permissions.some((permission) => !PERMISSIONS.includes(permission))) {
      return res.status(400).json({ message: "Choose valid account permissions." });
    }
    if (user.role === "superadmin") {
      return res.status(403).json({ message: "Super Admin permissions are system-managed." });
    }
    const nextPermissions = [...new Set(permissions)];
    const previousPermissions = user.permissions ?? permissionsForRole(user.role);
    const losesAccountManagement =
      can(
        { role: user.role, permissions: previousPermissions },
        "accounts:manage",
      ) &&
      !can(
        { role: user.role, permissions: nextPermissions },
        "accounts:manage",
      );
    if (losesAccountManagement && !(await anotherAccountManagerExists(user))) {
      return res.status(409).json({ message: "At least one active account manager must remain." });
    }
    if (JSON.stringify([...previousPermissions].sort()) !== JSON.stringify([...nextPermissions].sort())) {
      changes.push("permissions updated");
      user.permissions = nextPermissions;
    }
  }

  if (isActive !== undefined && Boolean(isActive) !== user.isActive) {
    if (!Boolean(isActive)) {
      if (isSelf) return res.status(400).json({ message: "You can't deactivate your own account." });
      if (isAdminLevel(user.role) && !(await anotherAdminExists(user))) {
        return res.status(400).json({ message: "There must be at least one active administrator." });
      }
      if (can(user, "accounts:manage") && !(await anotherAccountManagerExists(user))) {
        return res.status(409).json({ message: "At least one active account manager must remain." });
      }
    }
    changes.push(Boolean(isActive) ? "account activated" : "account deactivated");
    user.isActive = Boolean(isActive);
    invalidateSessions = true;
  }

  if (password !== undefined) {
    const problem = validatePassword(password);
    if (problem) return res.status(400).json({ message: problem });
    user.password = password;
    // Someone else chose it, so they must replace it (not when an admin sets their own).
    if (!isSelf) user.mustChangePassword = true;
    invalidateSessions = true;
    changes.push("password changed by admin");
  }

  if (invalidateSessions && !isSelf) user.tokenVersion += 1;
  await user.save();

  if (changes.length > 0) {
    await recordAudit({
      req,
      action: "update",
      module: "accounts",
      item: `${user.name} (${user.email})`,
      itemId: user._id.toString(),
      remarks: changes.join(", "),
    });
  }

  res.json({ account: await toAccountApiJSON(user, req.user._id) });
};

export const deleteAccount = async (req, res) => {
  const user = await findTarget(req, res);
  if (!user) return;
  if (user.role === "superadmin" && (await belowMinimumSuperAdmins(res))) return;
  if (user.id === req.user.id) {
    return res.status(400).json({ message: "You can't delete your own account." });
  }
  if (isAdminLevel(user.role) && !(await anotherAdminExists(user))) {
    return res.status(400).json({ message: "There must be at least one active administrator." });
  }
  if (can(user, "accounts:manage") && !(await anotherAccountManagerExists(user))) {
    return res.status(409).json({ message: "At least one active account manager must remain." });
  }
  if (!/^\d{6}$/.test(String(req.body?.otp ?? ""))) {
    return res.status(400).json({ message: "Enter the 6-digit deletion code sent to the account email." });
  }
  if (!(await checkOtp(user, req.body?.otp, "delete-account", "deletionOtp"))) {
    return res.status(400).json({ message: "Enter a valid, unexpired deletion code sent to the account email." });
  }

  const snapshot = { name: user.name, email: user.email, id: user._id.toString() };
  user.deletedWasActive = user.isActive;
  user.deletedAt = new Date();
  user.deletedBy = req.user._id;
  user.isActive = false;
  user.tokenVersion += 1;
  user.deletionOtp = undefined;
  await user.save();
  await SuperAdminDeactivationRequest.deleteOne({ targetId: user._id });

  await recordAudit({
    req,
    action: "delete",
    module: "accounts",
    item: `${snapshot.name} (${snapshot.email})`,
    itemId: snapshot.id,
    remarks: `Account soft-deleted; eligible for permanent deletion after ${ACCOUNT_RETENTION_DAYS} days`,
  });

  res.json({
    message: `Account scheduled for permanent deletion in ${ACCOUNT_RETENTION_DAYS} days.`,
    account: await toAccountApiJSON(user, req.user._id),
  });
};

export const restoreAccount = async (req, res) => {
  if (!req.params.accountRef) {
    return res.status(404).json({ message: "Account not found." });
  }
  const user = await User.findOne({ accountRef: req.params.accountRef, deletedAt: { $ne: null } });
  if (!user) return res.status(404).json({ message: "Deleted account not found." });
  if (user.deletedAt.getTime() <= Date.now() - ACCOUNT_RETENTION_MS) {
    return res.status(410).json({ message: "The 30-day recovery period has expired." });
  }
  if (
    user.deletedWasActive &&
    user.role === "superadmin" &&
    (await activeSuperAdminCount()) >= securitySettings().maximumSuperAdminCount
  ) {
    return res.status(409).json({ message: "The maximum number of active Super Admin accounts has been reached." });
  }

  user.isActive = user.deletedWasActive ?? true;
  user.deletedAt = null;
  user.deletedBy = null;
  user.deletedWasActive = null;
  user.tokenVersion += 1;
  await user.save();
  await recordAudit({
    req,
    action: "restore",
    module: "accounts",
    item: `${user.name} (${user.email})`,
    itemId: user._id.toString(),
    remarks: "Account restored during the 30-day retention period",
  });
  res.json({ account: await toAccountApiJSON(user, req.user._id) });
};

export const purgeExpiredAccounts = async () => {
  const cutoff = new Date(Date.now() - ACCOUNT_RETENTION_MS);
  const expired = await User.find({ deletedAt: { $lte: cutoff } });
  let purged = 0;
  for (const user of expired) {
    if (user.idDocument) await deleteConsentDocument(user.idDocument);
    await SuperAdminDeactivationRequest.deleteOne({ targetId: user._id });
    await user.deleteOne();
    purged += 1;
  }
  return { purged, retentionDays: ACCOUNT_RETENTION_DAYS };
};

export const sendAccountDeletionOtp = async (req, res) => {
  const user = await findTarget(req, res);
  if (!user) return;
  if (user.role === "superadmin" && (await belowMinimumSuperAdmins(res))) return;
  if (user.id === req.user.id) {
    return res.status(400).json({ message: "You can't delete your own account." });
  }
  if (isAdminLevel(user.role) && !(await anotherAdminExists(user))) {
    return res.status(400).json({ message: "There must be at least one active administrator." });
  }
  if (can(user, "accounts:manage") && !(await anotherAccountManagerExists(user))) {
    return res.status(409).json({ message: "At least one active account manager must remain." });
  }
  if (!canSendOtp(user, "delete-account", "deletionOtp")) {
    return res.status(429).json({ message: "Wait before requesting another deletion code." });
  }

  const code = await issueOtp(user, "delete-account", "deletionOtp");
  try {
    await sendOtpEmail({ to: user.email, name: user.name, code, purpose: "delete-account" });
  } catch (error) {
    user.deletionOtp = undefined;
    await user.save();
    throw error;
  }
  res.json({ message: "A verification code was sent to the account email." });
};

export const listStaff = async (_req, res) => {
  try {
    const users = await User.find({
      role: { $in: ["staff"] },
      isActive: true,
    }).sort({ firstName: 1, lastName: 1 });

    res.json({
      staff: users.map((u) => ({
        id: u._id,
        name: u.name,
        firstName: u.firstName,
        lastName: u.lastName,
        role: u.role,
        hasPhone: Boolean(u.phone),
      })),
    });
  } catch (error) {
    console.error("Couldn't load the staff list:", error);
    res.status(500).json({ message: "We couldn't load the staff list. Please try again." });
  }
};