import mongoose from "mongoose";
import { User } from "../auth/authModel.js";
import { ADMIN_ROLES, ROLES } from "../auth/utils/permissions.js";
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

// Only a Super Admin may create or promote Super Admin accounts.
const SUPER_ONLY = "Only a Super Admin can create Super Admin accounts or promote accounts to that role.";
const deniesSuper = (req, ...roles) => roles.includes("superadmin") && req.user.role !== "superadmin";
const idString = (id) => String(id?._id ?? id);
const serializeDeactivationRequest = (request) => ({
  targetId: idString(request.targetId),
  targetName: request.targetId?.name ?? null,
  requestedById: idString(request.requestedBy),
  confirmationIds: (request.confirmations ?? []).map(idString),
  requiredConfirmations: securitySettings().superAdminDeactivationApprovals,
});

const findTarget = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    res.status(404).json({ message: "Account not found." });
    return null;
  }
  const user = await User.findById(req.params.id).select("+deletionOtp");
  if (!user) res.status(404).json({ message: "Account not found." });
  return user;
};

export const listAccounts = async (_req, res) => {
  // Everyone who manages accounts sees every account.
  // Profile photos are left out of normal queries, so ask for them here.
  const users = await User.find().select("+avatar").sort({ createdAt: -1 });
  res.json({ accounts: users.map((u) => ({ ...u.toSafeJSON(), avatar: u.avatar ?? null })) });
};

export const listSuperAdminDeactivationRequests = async (_req, res) => {
  const requests = await SuperAdminDeactivationRequest.find()
    .populate("targetId", "name")
    .lean();
  res.json({ requests: requests.map(serializeDeactivationRequest) });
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
  if (existing) return res.json({ request: serializeDeactivationRequest(existing) });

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
    return res.status(201).json({ request: serializeDeactivationRequest(request) });
  } catch (error) {
    if (error.code !== 11000) throw error;
    const request = await SuperAdminDeactivationRequest.findOne({ targetId: target._id });
    if (!request) throw error;
    return res.json({ request: serializeDeactivationRequest(request) });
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
    return res.json({ request: serializeDeactivationRequest(request), deactivated: false, alreadyConfirmed });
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
      return res.json({ account: latestTarget.toSafeJSON(), deactivated: true });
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
  res.json({ account: deactivated.toSafeJSON(), deactivated: true });
};

export const createAccount = async (req, res) => {
  const { firstName, lastName } = splitName(req.body);
  const email = clean(req.body?.email).toLowerCase();
  const { role, password } = req.body ?? {};
  const rawPhone = clean(req.body?.phone);
  const phone = rawPhone ? toE164(rawPhone) : "";
  if (rawPhone && !phone) return res.status(400).json({ message: "Enter a valid PH mobile number, or leave it blank." });

  if (!firstName) return res.status(400).json({ message: "Enter a first name." });
  if (!lastName) return res.status(400).json({ message: "Enter a last name." });
  const emailProblem = await checkEmail(email);
  if (emailProblem) return res.status(400).json({ message: emailProblem });
  if (!ROLES.includes(role)) return res.status(400).json({ message: "Choose a role." });
  if (deniesSuper(req, role)) return res.status(403).json({ message: SUPER_ONLY });
  if (
    role === "superadmin" &&
    (await User.countDocuments({ role: "superadmin" })) >=
      securitySettings().maximumSuperAdminCount
  ) {
    return res.status(409).json({
      message: `The maximum of ${securitySettings().maximumSuperAdminCount} Super Admin accounts has been reached.`,
    });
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

  res.status(201).json({ account: user.toSafeJSON() });
};

export const updateAccount = async (req, res) => {
  const user = await findTarget(req, res);
  if (!user) return;

  const { role, isActive, password } = req.body ?? {};
  const isSelf = user.id === req.user.id;
  if (
    user.role === "superadmin" &&
    role !== undefined &&
    role !== "superadmin" &&
    (await belowMinimumSuperAdmins(res))
  ) {
    return;
  }
  if (
    user.isActive &&
    isActive === false &&
    (user.role === "superadmin" || role === "superadmin")
  ) {
    return res.status(409).json({ message: "Request Super Admin confirmations to deactivate this account." });
  }
  if (user.role === "superadmin" && role !== undefined && role !== user.role) {
    return res.status(403).json({ message: "A Super Admin account's role cannot be changed." });
  }
  if (deniesSuper(req, role)) return res.status(403).json({ message: SUPER_ONLY });
  if (
    role === "superadmin" &&
    role !== user.role &&
    (await User.countDocuments({ role: "superadmin" })) >=
      securitySettings().maximumSuperAdminCount
  ) {
    return res.status(409).json({
      message: `The maximum of ${securitySettings().maximumSuperAdminCount} Super Admin accounts has been reached.`,
    });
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

  if (role !== undefined && role !== user.role) {
    if (!ROLES.includes(role)) return res.status(400).json({ message: "Choose a valid role." });
    if (isSelf) return res.status(400).json({ message: "You can't change your own role." });
    if (isAdminLevel(user.role) && !(await anotherAdminExists(user))) {
      return res.status(400).json({ message: "There must be at least one active administrator." });
    }
    changes.push(`role: ${user.role} → ${role}`);
    user.role = role;
    invalidateSessions = true;
  }

  if (isActive !== undefined && Boolean(isActive) !== user.isActive) {
    if (!Boolean(isActive)) {
      if (isSelf) return res.status(400).json({ message: "You can't deactivate your own account." });
      if (isAdminLevel(user.role) && !(await anotherAdminExists(user))) {
        return res.status(400).json({ message: "There must be at least one active administrator." });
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

  res.json({ account: user.toSafeJSON() });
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
  if (!/^\d{6}$/.test(String(req.body?.otp ?? ""))) {
    return res.status(400).json({ message: "Enter the 6-digit deletion code sent to the account email." });
  }
  if (!(await checkOtp(user, req.body?.otp, "delete-account", "deletionOtp"))) {
    return res.status(400).json({ message: "Enter a valid, unexpired deletion code sent to the account email." });
  }

  const snapshot = { name: user.name, email: user.email, id: user._id.toString() };
  const idDocument = user.idDocument;
  await user.deleteOne();
  await SuperAdminDeactivationRequest.deleteOne({ targetId: user._id });
  // The ID is personal data and goes with the account. Removed after the account, so a failed
  // delete never leaves an account without its ID; this call logs its own errors.
  if (idDocument) await deleteConsentDocument(idDocument);

  await recordAudit({
    req,
    action: "delete",
    module: "accounts",
    item: `${snapshot.name} (${snapshot.email})`,
    itemId: snapshot.id,
    remarks: idDocument ? "Account and its ID document deleted" : "Account deleted",
  });

  res.json({ message: "Account deleted." });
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