import mongoose from "mongoose";
import { User } from "../auth/authModel.js";
import { ADMIN_ROLES, ROLES } from "../auth/utils/permissions.js";
import { validatePassword } from "../auth/utils/passwordPolicy.js";
import { checkEmail } from "../auth/utils/emailCheck.js";
import { recordAudit } from "../audit/auditController.js";
import { toE164 } from "../suppliers/utils/sms.js";
import { deleteConsentDocument } from "../suppliers/uploadConfig.js";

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

// Only a Super Admin may create, promote, modify or remove Super Admin accounts.
const SUPER_ONLY = "Only a Super Admin can manage Super Admin accounts.";
const deniesSuper = (req, ...roles) => roles.includes("superadmin") && req.user.role !== "superadmin";

const findTarget = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    res.status(404).json({ message: "Account not found." });
    return null;
  }
  const user = await User.findById(req.params.id);
  if (!user) res.status(404).json({ message: "Account not found." });
  return user;
};

export const listAccounts = async (_req, res) => {
  // Everyone who manages accounts sees every account. Super Admin accounts are read-only for Admins
  // (changing or deleting one is refused in updateAccount, deleteAccount and the ID file routes).
  // Profile photos are left out of normal queries, so ask for them here.
  const users = await User.find().select("+avatar").sort({ createdAt: -1 });
  res.json({ accounts: users.map((u) => ({ ...u.toSafeJSON(), avatar: u.avatar ?? null })) });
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
  if (deniesSuper(req, user.role, role)) return res.status(403).json({ message: SUPER_ONLY });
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
  if (user.id === req.user.id) {
    return res.status(400).json({ message: "You can't delete your own account." });
  }
  if (deniesSuper(req, user.role)) return res.status(403).json({ message: SUPER_ONLY });
  if (isAdminLevel(user.role) && !(await anotherAdminExists(user))) {
    return res.status(400).json({ message: "There must be at least one active administrator." });
  }

  const snapshot = { name: user.name, email: user.email, id: user._id.toString() };
  const idDocument = user.idDocument;
  await user.deleteOne();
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