import bcrypt from "bcryptjs";
import Audit from "../audit/auditModel.js";
import { recordAudit } from "../audit/auditController.js";
import { validatePassword } from "./utils/passwordPolicy.js";
import { generateTokenAndSetCookie } from "./utils/generateTokenAndSetCookie.js";
import { User } from "./authModel.js";
import { isImageDataUrl } from "../../utils/fileCheck.js";

// Self-service endpoints for the signed-in user (req.user comes from verifyToken).
// Role, email and active status are deliberately not editable here; admins manage those.

const cleanName = (value) => String(value ?? "").trim().replace(/\s+/g, " ");

/** PATCH /auth/profile  { firstName, lastName } */
export const updateProfile = async (req, res) => {
  const firstName = cleanName(req.body?.firstName);
  const lastName = cleanName(req.body?.lastName);
  if (!firstName) return res.status(400).json({ message: "Enter a first name." });
  if (!lastName) return res.status(400).json({ message: "Enter a last name." });
  if (firstName.length > 50 || lastName.length > 50) {
    return res.status(400).json({ message: "Names must be 50 characters or fewer." });
  }

  const user = req.user;
  const before = user.name;
  user.firstName = firstName;
  user.lastName = lastName; // `name` is re-derived in the model's pre-validate hook
  await user.save();

  if (before !== user.name) {
    await recordAudit({
      req,
      action: "profile-update",
      module: "auth",
      item: user.email,
      itemId: user._id.toString(),
      remarks: `Name changed from "${before}" to "${user.name}"`,
    });
  }
  res.json({ user: user.toSafeJSON() });
};

// The browser sends a 256px JPEG (usually well under 50 KB); this is the ceiling.
const MAX_AVATAR_CHARS = 90_000;

const auditPhoto = (req, remarks) =>
  recordAudit({ req, action: "profile-update", module: "auth", item: req.user.email, itemId: req.user._id.toString(), remarks });

/** GET /auth/avatar */
export const getAvatar = async (req, res) => {
  const user = await User.findById(req.user._id).select("+avatar");
  res.json({ avatar: user?.avatar ?? null });
};

/** PUT /auth/avatar  { image: "data:image/jpeg;base64,..." } */
export const setAvatar = async (req, res) => {
  const image = req.body?.image;
  if (typeof image !== "string" || image.length > MAX_AVATAR_CHARS || !isImageDataUrl(image)) {
    return res.status(400).json({ message: "Choose a JPG or PNG picture." });
  }
  await User.updateOne({ _id: req.user._id }, { $set: { avatar: image } });
  await auditPhoto(req, "Profile photo updated");
  res.json({ message: "Photo updated." });
};

/** DELETE /auth/avatar */
export const removeAvatar = async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $unset: { avatar: "" } });
  await auditPhoto(req, "Profile photo removed");
  res.json({ message: "Photo removed." });
};

/** PATCH /auth/reminder-channels  { sms, email } - how to be told about pickups */
export const updateReminderChannels = async (req, res) => {
  const { sms, email } = req.body ?? {};
  if (typeof sms !== "boolean" || typeof email !== "boolean") {
    return res.status(400).json({ message: "Choose how you want to be notified." });
  }
  if (!sms && !email) return res.status(400).json({ message: "Keep at least one way to be notified." });

  const user = req.user;
  user.reminderChannels = { sms, email };
  await user.save();
  await auditPhoto(req, `Pickup notifications: ${[sms && "SMS", email && "email"].filter(Boolean).join(" and ")}`);
  res.json({ user: user.toSafeJSON() });
};

/** POST /auth/change-password  { currentPassword, newPassword } */
export const changePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body ?? {};
  if (typeof currentPassword !== "string" || !currentPassword) {
    return res.status(400).json({ message: "Enter your current password." });
  }
  const problem = validatePassword(newPassword);
  if (problem) return res.status(400).json({ message: problem });
  if (newPassword === currentPassword) {
    return res.status(400).json({ message: "Choose a password you aren't already using." });
  }

  const user = await req.user.constructor.findById(req.user._id).select("+password");
  if (!(await bcrypt.compare(currentPassword, user.password))) {
    return res.status(400).json({ message: "Your current password is incorrect." });
  }

  user.password = newPassword;
  user.mustChangePassword = false; // they chose this one themselves
  user.tokenVersion += 1; // signs out every other device...
  await user.save();
  generateTokenAndSetCookie(res, user); // ...but keeps this one signed in

  await recordAudit({
    req,
    action: "password-change",
    module: "auth",
    item: user.email,
    itemId: user._id.toString(),
    remarks: "Password changed from profile; other sessions signed out",
  });
  res.json({ message: "Password updated." });
};

/** GET /auth/activity — the signed-in user's 10 most recent audit entries. */
export const myActivity = async (req, res) => {
  const entries = await Audit.find({ userId: req.user._id })
    .sort({ createdAt: -1 })
    .limit(10)
    .select("action module item remarks createdAt")
    .lean();
  res.json({ entries });
};
