import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { PERMISSIONS, ROLES, permissionsForRole } from "./utils/permissions.js";

const otpSchema = new mongoose.Schema(
  {
    hash: String,
    purpose: { type: String, enum: ["login", "reset", "delete-account", "unlock-account"] },
    expiresAt: Date,
    attempts: { type: Number, default: 0 },
    sentAt: Date,
  },
  { _id: false },
);

const failedLoginSchema = new mongoose.Schema(
  { at: Date, ip: String, userAgent: String },
  { _id: false },
);

const userSchema = new mongoose.Schema(
  {
    accountRef: { type: String, default: randomUUID, unique: true, sparse: true },
    firstName: { type: String, required: true, trim: true, maxlength: 50 },
    lastName: { type: String, required: true, trim: true, maxlength: 50 },
    // Derived: kept so existing readers (audit logs, populate, etc.) keep working.
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false },
    // Optional PH mobile number; used to text a staff member their pickup assignments.
    phone: { type: String, trim: true },
    // Small profile photo as a data URL. Kept out of normal queries: it's only needed to display it.
    avatar: { type: String, select: false },
    // Optional staff ID (private file reference; never sent to the browser as-is).
    idDocument: { type: String },
    // How this person wants to hear about pickups. Accounts from before this existed have neither
    // field, so "not false" (not "true") is what counts as on.
    reminderChannels: {
      sms: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
    },
    role: { type: String, enum: ROLES, default: "staff", required: true },
    permissions: { type: [{ type: String, enum: PERMISSIONS }], default: undefined },
    isActive: { type: Boolean, default: true },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    deletedWasActive: { type: Boolean, default: null },
    // True while the password is one an administrator chose. The person must set their own
    // before anything else works (enforced in verifyToken). Existing accounts are unaffected.
    mustChangePassword: { type: Boolean, default: false },
    // Raised on password reset, role change or deactivation to sign the user out everywhere.
    tokenVersion: { type: Number, default: 0 },
    // Sessions ended by signing out, kept until their token would have expired anyway.
    revokedSessions: { type: [{ _id: false, id: String, expiresAt: Date }], select: false },
    otp: { type: otpSchema, select: false },
    deletionOtp: { type: otpSchema, select: false },
    authenticatorSecret: { type: String, select: false },
    authenticatorPendingSecret: { type: String, select: false },
    authenticatorPendingExpiresAt: { type: Date, select: false },
    authenticatorLastUsedStep: { type: Number, select: false },
    lastLoginAt: Date,
    // Login lockout: failed password attempts since the last success/lockout.
    failedAttempts: { type: Number, default: 0 },
    lockUntil: Date,
    permanentlyLocked: { type: Boolean, default: false },
    permanentlyLockedAt: Date,
    failedLogins: { type: [failedLoginSchema], select: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

// Keep `name` in sync with the two split fields. Also backfills the split
// fields for legacy documents that only have `name`.
userSchema.pre("validate", function () {
  if (this.firstName && this.lastName) {
    this.name = `${this.firstName} ${this.lastName}`.trim();
  } else if (this.name) {
    const [first, ...rest] = String(this.name).trim().split(/\s+/);
    if (!this.firstName) this.firstName = first || "";
    if (!this.lastName) this.lastName = rest.join(" ");
    this.name = `${this.firstName} ${this.lastName}`.trim();
  }
});

userSchema.pre("save", async function () {
  if (this.isModified("password")) this.password = await bcrypt.hash(this.password, 12);
});

userSchema.methods.comparePassword = function (plain) {
  return bcrypt.compare(String(plain), this.password);
};

userSchema.methods.toSafeJSON = function () {
  return {
    id: this.id,
    firstName: this.firstName,
    lastName: this.lastName,
    name: this.name,
    email: this.email,
    phone: this.phone ?? "",
    hasIdDocument: Boolean(this.idDocument),
    reminderChannels: { sms: this.reminderChannels?.sms !== false, email: this.reminderChannels?.email !== false },
    role: this.role,
    permissions: this.permissions ?? permissionsForRole(this.role),
    isActive: this.isActive,
    deletedAt: this.deletedAt ?? null,
    mustChangePassword: Boolean(this.mustChangePassword),
    lastLoginAt: this.lastLoginAt ?? null,
    createdAt: this.createdAt,
  };
};

export const User = mongoose.models.User || mongoose.model("User", userSchema);

export const toAccountApiJSON = async (user, currentUserId) => {
  if (!user.accountRef) {
    user.accountRef = randomUUID();
    await user.save();
  }
  const { id: _internalId, ...account } = user.toSafeJSON();
  return {
    ...account,
    accountRef: user.accountRef,
    isCurrentUser: String(user._id) === String(currentUserId),
  };
};