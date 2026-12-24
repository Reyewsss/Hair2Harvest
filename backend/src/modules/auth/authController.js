import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { User } from "./authModel.js";
import { sendFailedAttemptsEmail, sendOtpEmail } from "./mailConfig/email.js";
import { OTP_ROLES } from "./utils/permissions.js";
import { EMAIL_RE, validatePassword } from "./utils/passwordPolicy.js";
import { current } from "../security/securitySettings.js";
import { canSendOtp, checkOtp, issueOtp } from "./utils/otp.js";
import {
  authenticatorUri,
  decryptAuthenticatorSecret,
  encryptAuthenticatorSecret,
  generateAuthenticatorSecret,
  matchingAuthenticatorStep,
} from "./utils/authenticator.js";
import { countUnknownFailure, lockUnknown, unknownLockUntil } from "./utils/unknownAttempts.js";
import {
  clearAuthCookie,
  COOKIE_NAME,
  generateTokenAndSetCookie,
  signAuthenticatorChallenge,
  signResetToken,
} from "./utils/generateTokenAndSetCookie.js";
import { recordAudit } from "../audit/auditController.js";

// Compared against when the email is unknown, so timing doesn't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

const clean = (value) => String(value ?? "").trim().toLowerCase();
const PURPOSES = ["login", "reset"];
const LOCKOUT_LINK_MINUTES = 30;
const AUTHENTICATOR_ROLES = new Set(["admin", "superadmin"]);

// Built from CLIENT_URL (first entry), never from request headers, so it can't be redirected.
// The token goes after "#", which browsers don't send to servers or in the Referer header.
const resetLink = (user) => {
  const base = process.env.CLIENT_URL.split(",")[0].trim().replace(/\/+$/, "");
  return `${base}/reset-password#token=${signResetToken(user, `${LOCKOUT_LINK_MINUTES}m`)}`;
};

// Sends a fresh code unless one went out less than a minute ago.
async function sendCode(user, purpose) {
  if (!canSendOtp(user, purpose)) return;
  const code = await issueOtp(user, purpose);
  await sendOtpEmail({ to: user.email, name: user.name, code, purpose });
}

// ✅ Successful login — logs the event, then issues the cookie.
const finishLogin = async (req, res, user) => {
  user.lastLoginAt = new Date();
  user.failedAttempts = 0;
  user.lockUntil = undefined;
  user.failedLogins = [];
  await user.save();
  generateTokenAndSetCookie(res, user);

  await recordAudit({
    req,
    actor: { name: user.name, _id: user._id },
    action: "login",
    module: "auth",
    item: user.email,
    itemId: user._id.toString(),
    remarks: `Signed in as ${user.role}`,
  });

  return res.json({ user: user.toSafeJSON() });
};

// The answers to a failed sign-in. Real and unknown emails share them, so they can't be told apart.
const wrongPassword = (res, left) =>
  res.status(401).json({
    message: `Invalid email or password. ${left} attempt${left === 1 ? "" : "s"} left.`,
  });

const lockedOut = (res, retryAfter) => {
  res.set("Retry-After", String(retryAfter));
  return res.status(429).json({
    message: `Too many failed attempts. Try again in ${retryAfter} second${retryAfter === 1 ? "" : "s"}.`,
    retryAfter,
  });
};

const permanentlyLockedOut = (res) =>
  res.status(423).json({
    message:
      "This account is permanently locked. Verify your password and authenticator code to unlock it.",
    permanentlyLocked: true,
  });

const challengePayload = (token, purpose) => {
  try {
    const payload = jwt.verify(String(token ?? ""), process.env.JWT_SECRET);
    return payload.purpose === purpose ? payload : null;
  } catch {
    return null;
  }
};

const findChallengeUser = async (
  token,
  purpose,
  fields,
  { allowLocked = false } = {},
) => {
  const payload = challengePayload(token, purpose);
  if (!payload) return null;
  const user = await User.findById(payload.id).select(fields);
  if (
    !user ||
    !user.isActive ||
    user.deletedAt ||
    user.tokenVersion !== payload.tv ||
    (user.permanentlyLocked && !allowLocked)
  ) {
    return null;
  }
  return user;
};

const consumeAuthenticatorCode = async (
  user,
  encryptedSecret,
  code,
  {
    field = "authenticatorSecret",
    requiresLocked = false,
    setup = false,
  } = {},
) => {
  const secret = decryptAuthenticatorSecret(encryptedSecret);
  const step = matchingAuthenticatorStep(secret, code);
  if (step === null) return false;
  const filter = {
    _id: user._id,
    [field]: encryptedSecret,
    ...(requiresLocked ? { permanentlyLocked: true } : { permanentlyLocked: { $ne: true } }),
    ...(setup ? { authenticatorPendingExpiresAt: { $gt: new Date() } } : {}),
    $or: [
      { authenticatorLastUsedStep: { $lt: step } },
      { authenticatorLastUsedStep: { $exists: false } },
    ],
  };
  const update = {
    $set: {
      authenticatorLastUsedStep: step,
      ...(setup ? { authenticatorSecret: encryptedSecret } : {}),
      ...(requiresLocked
        ? { permanentlyLocked: false, failedAttempts: 0, failedLogins: [] }
        : {}),
    },
    ...(setup || requiresLocked
      ? {
          $unset: {
            ...(setup
              ? {
                  authenticatorPendingSecret: "",
                  authenticatorPendingExpiresAt: "",
                }
              : {}),
            ...(requiresLocked
              ? { permanentlyLockedAt: "", lockUntil: "" }
              : {}),
          },
        }
      : {}),
  };
  const result = await User.updateOne(filter, update);
  if (result.matchedCount === 0) return false;
  if (setup) {
    user.authenticatorSecret = encryptedSecret;
    user.authenticatorLastUsedStep = step;
    user.authenticatorPendingSecret = undefined;
    user.authenticatorPendingExpiresAt = undefined;
  }
  user.authenticatorLastUsedStep = step;
  if (requiresLocked) {
    user.permanentlyLocked = false;
    user.permanentlyLockedAt = undefined;
    user.failedAttempts = 0;
    user.failedLogins = [];
  }
  return true;
};

// The same counting for an email with no account. There is nobody to email.
async function registerUnknownFailure(res, email) {
  const { loginMaxAttempts: maxAttempts, loginLockoutSeconds } = current();
  const failures = await countUnknownFailure(email);
  if (failures < maxAttempts) return wrongPassword(res, maxAttempts - failures);

  await lockUnknown(email, new Date(Date.now() + loginLockoutSeconds * 1000));
  return lockedOut(res, loginLockoutSeconds);
}

// Counts a wrong password; admins are permanently locked, while other accounts keep a timed lock.
async function registerFailure(req, res, user) {
  const maxAttempts = current().loginMaxAttempts;
  const lockoutMs = current().loginLockoutSeconds * 1000;
  const permanentLock = AUTHENTICATOR_ROLES.has(user.role);
  const entry = { at: new Date(), ip: req.ip, userAgent: String(req.get("user-agent") ?? "").slice(0, 200) };
  const updated = await User.findByIdAndUpdate(
    user._id,
    { $inc: { failedAttempts: 1 }, $push: { failedLogins: { $each: [entry], $slice: -maxAttempts } } },
    { new: true },
  ).select("+failedLogins");

  if (updated.failedAttempts < maxAttempts) return wrongPassword(res, maxAttempts - updated.failedAttempts);

  const attempts = updated.failedLogins.map((a) => a.toObject());
  const lockUntil = new Date(Date.now() + lockoutMs);
  await User.updateOne(
    { _id: user._id },
    permanentLock
      ? {
          $set: {
            failedAttempts: 0,
            permanentlyLocked: true,
            permanentlyLockedAt: new Date(),
            failedLogins: [],
          },
          $unset: { lockUntil: "" },
          $inc: { tokenVersion: 1 },
        }
      : { $set: { failedAttempts: 0, lockUntil, failedLogins: [] } },
  );

  await recordAudit({
    req,
    actor: { name: user.name, _id: user._id },
    action: "account-locked",
    module: "auth",
    item: user.email,
    remarks: permanentLock
      ? `Permanently locked after ${maxAttempts} failed attempts`
      : `Locked for ${Math.round(lockoutMs / 1000)}s after ${maxAttempts} failed attempts`,
  });
  // Awaited: on Vercel the function can be frozen once the response is sent, which would drop
  // the email. A mail failure is still caught, so it never changes the login response.
  await sendFailedAttemptsEmail({
    to: user.email,
    name: user.name,
    attempts,
    permanentLock,
    lockoutSeconds: permanentLock ? undefined : Math.round(lockoutMs / 1000),
    // Deactivated accounts can't reset, so they don't get a link.
    resetUrl: user.isActive && !permanentLock ? resetLink(user) : undefined,
    resetMinutes: LOCKOUT_LINK_MINUTES,
  }).catch((error) => console.error("Failed-attempts email error:", error.message));

  return permanentLock
    ? permanentlyLockedOut(res)
    : lockedOut(res, Math.ceil(lockoutMs / 1000));
}

/** POST /auth/login */
export const login = async (req, res) => {
  const email = clean(req.body?.email);
  const password = req.body?.password;

  if (!EMAIL_RE.test(email) || typeof password !== "string" || !password) {
    return res.status(400).json({ message: "Enter your email and password." });
  }

  const user = await User.findOne({ email }).select(
    "+password +otp +authenticatorSecret",
  );

  if (user?.permanentlyLocked && AUTHENTICATOR_ROLES.has(user.role)) {
    await recordAudit({
      req,
      actor: { name: user.name, _id: user._id },
      action: "login-failed",
      module: "auth",
      item: email,
      remarks: "Attempt while permanently locked",
    });
    return permanentlyLockedOut(res);
  }

  // 🔒 Locked out: don't even check the password until the lock expires.
  const lockUntil = user ? user.lockUntil : await unknownLockUntil(email);
  if (lockUntil && lockUntil > new Date()) {
    await recordAudit({
      req,
      actor: { name: user?.name ?? email, _id: user?._id },
      action: "login-failed",
      module: "auth",
      item: email,
      remarks: "Attempt while locked out",
    });
    return lockedOut(res, Math.ceil((lockUntil - Date.now()) / 1000));
  }

  const passwordOk = await bcrypt.compare(password, user?.password ?? DUMMY_HASH);

  // ❌ Failed login — audit it (this is what makes "who tried to log in" visible)
  if (!user || !passwordOk) {
    await recordAudit({
      req,
      actor: { name: user?.name ?? email, _id: user?._id },
      action: "login-failed",
      module: "auth",
      item: email,
      remarks: user ? "Wrong password" : "Unknown email",
    });
    return user ? registerFailure(req, res, user) : registerUnknownFailure(res, email);
  }

  if (!user.isActive) {
    await recordAudit({
      req,
      actor: { name: user.name, _id: user._id },
      action: "login-failed",
      module: "auth",
      item: user.email,
      remarks: "Account is deactivated",
    });
    return res.status(403).json({
      message: "This account has been deactivated. Contact an administrator.",
    });
  }

  if (AUTHENTICATOR_ROLES.has(user.role)) {
    if (user.authenticatorSecret) {
      return res.json({
        authenticatorRequired: true,
        email: user.email,
        challengeToken: signAuthenticatorChallenge(user, "authenticator-login"),
      });
    }

    await sendCode(user, "login");
    await recordAudit({
      req,
      actor: { name: user.name, _id: user._id },
      action: "authenticator-enrollment-otp-sent",
      module: "auth",
      item: user.email,
      remarks: "Email verification sent for initial authenticator enrollment",
    });
    return res.json({ otpRequired: true, email: user.email });
  }

  // Other privileged accounts continue to use email OTP.
  const customPrivilegedAccess =
    Array.isArray(user.permissions) &&
    user.permissions.some((permission) => permission !== "monitoring:view");
  if (
    OTP_ROLES.includes(user.role) ||
    customPrivilegedAccess ||
    (user.role === "staff" && current().staffRequiresOtp)
  ) {
    await sendCode(user, "login");
    await recordAudit({
      req,
      actor: { name: user.name, _id: user._id },
      action: "login-otp-sent",
      module: "auth",
      item: user.email,
      remarks: `Email OTP sent for ${user.role} login`,
    });
    return res.json({ otpRequired: true, email: user.email });
  }

  // Interns sign in directly
  return finishLogin(req, res, user);
};

/** POST /auth/verify-otp */
export const verifyOtp = async (req, res) => {
  const email = clean(req.body?.email);
  const { code, purpose } = req.body ?? {};

  if (!PURPOSES.includes(purpose) || !/^\d{6}$/.test(String(code ?? ""))) {
    return res.status(400).json({ message: "Enter the 6-digit code." });
  }

  const user = await User.findOne({ email }).select(
    "+otp +authenticatorSecret +authenticatorLastUsedStep",
  );
  if (purpose === "reset" && AUTHENTICATOR_ROLES.has(user?.role)) {
    const submittedStep = user.authenticatorSecret
      ? matchingAuthenticatorStep(
          decryptAuthenticatorSecret(user.authenticatorSecret),
          code,
        )
      : null;
    const alreadyUsed =
      submittedStep !== null &&
      Number.isInteger(user.authenticatorLastUsedStep) &&
      submittedStep <= user.authenticatorLastUsedStep;
    const valid =
      user.isActive &&
      !user.permanentlyLocked &&
      submittedStep !== null &&
      !alreadyUsed &&
      (await consumeAuthenticatorCode(user, user.authenticatorSecret, code));

    if (!valid) {
      await recordAudit({
        req,
        actor: { name: user.name, _id: user._id },
        action: "authenticator-failed",
        module: "auth",
        item: user.email,
        remarks: alreadyUsed
          ? "Previously used authenticator code for password reset"
          : "Invalid authenticator code for password reset",
      });
      return res.status(400).json({
        message: alreadyUsed
          ? "That authenticator code was already used. Wait for the next 30-second code and try again."
          : "That authenticator code is invalid or the account cannot reset its password.",
      });
    }

    return res.json({ resetToken: signResetToken(user) });
  }

  const valid =
    user?.isActive &&
    !user.permanentlyLocked &&
    (await checkOtp(user, code, purpose));

  if (!valid) {
    await recordAudit({
      req,
      actor: { name: user?.name ?? email, _id: user?._id },
      action: "otp-failed",
      module: "auth",
      item: email,
      remarks: `Invalid or expired ${purpose} code`,
    });
    return res.status(400).json({ message: "That code is invalid or has expired." });
  }

  if (purpose === "login") {
    if (AUTHENTICATOR_ROLES.has(user.role)) {
      if (user.authenticatorSecret) {
        return res.status(400).json({
          message: "Use the code from your authenticator app to sign in.",
        });
      }
      const secret = generateAuthenticatorSecret();
      const encryptedSecret = encryptAuthenticatorSecret(secret);
      user.authenticatorPendingSecret = encryptedSecret;
      user.authenticatorPendingExpiresAt = new Date(Date.now() + 10 * 60_000);
      await user.save();
      const challengeToken = signAuthenticatorChallenge(
        user,
        "authenticator-setup",
      );
      await recordAudit({
        req,
        actor: { name: user.name, _id: user._id },
        action: "authenticator-enrollment-started",
        module: "auth",
        item: user.email,
        remarks: "Email verification completed; authenticator setup started",
      });
      return res.json({
        authenticatorSetupRequired: true,
        challengeToken,
        secret,
        otpauthUrl: authenticatorUri(secret, user.email),
      });
    }
    return finishLogin(req, res, user);
  }
  return res.json({ resetToken: signResetToken(user) });
};

/** POST /auth/authenticator/verify */
export const verifyAuthenticatorLogin = async (req, res) => {
  const { challengeToken, code } = req.body ?? {};
  if (!/^\d{6}$/.test(String(code ?? ""))) {
    return res.status(400).json({ message: "Enter the 6-digit authenticator code." });
  }
  const user = await findChallengeUser(
    challengeToken,
    "authenticator-login",
    "+authenticatorSecret +authenticatorLastUsedStep",
  );
  if (!user || !AUTHENTICATOR_ROLES.has(user.role) || !user.authenticatorSecret) {
    return res.status(400).json({
      message: "This sign-in challenge is invalid or has expired. Sign in again.",
    });
  }
  const submittedStep = matchingAuthenticatorStep(
    decryptAuthenticatorSecret(user.authenticatorSecret),
    code,
  );
  const alreadyUsed =
    submittedStep !== null &&
    Number.isInteger(user.authenticatorLastUsedStep) &&
    submittedStep <= user.authenticatorLastUsedStep;
  const valid = alreadyUsed
    ? false
    : await consumeAuthenticatorCode(user, user.authenticatorSecret, code);
  if (!valid) {
    await recordAudit({
      req,
      actor: { name: user.name, _id: user._id },
      action: "authenticator-failed",
      module: "auth",
      item: user.email,
      remarks: alreadyUsed
        ? "Previously used authenticator code"
        : "Invalid authenticator code",
    });
    return res.status(400).json({
      message: alreadyUsed
        ? "That authenticator code was already used. Wait for the next 30-second code and try again."
        : "That authenticator code is invalid. Check that the authenticator app is set to automatic time.",
    });
  }
  return finishLogin(req, res, user);
};

/** POST /auth/authenticator/setup */
export const completeAuthenticatorSetup = async (req, res) => {
  const { challengeToken, code } = req.body ?? {};
  if (!/^\d{6}$/.test(String(code ?? ""))) {
    return res.status(400).json({ message: "Enter the 6-digit authenticator code." });
  }
  const setupChallenge = challengePayload(challengeToken, "authenticator-setup");
  const unlockChallenge = challengePayload(
    challengeToken,
    "authenticator-unlock-setup",
  );
  const setupPurpose = setupChallenge
    ? "authenticator-setup"
    : unlockChallenge
      ? "authenticator-unlock-setup"
      : null;
  const isUnlockSetup = setupPurpose === "authenticator-unlock-setup";
  const user = setupPurpose
    ? await findChallengeUser(
        challengeToken,
        setupPurpose,
        "+authenticatorPendingSecret +authenticatorPendingExpiresAt",
        { allowLocked: isUnlockSetup },
      )
    : null;
  if (
    !user ||
    !AUTHENTICATOR_ROLES.has(user.role) ||
    (isUnlockSetup !== Boolean(user.permanentlyLocked)) ||
    !user.authenticatorPendingSecret ||
    !user.authenticatorPendingExpiresAt ||
    user.authenticatorPendingExpiresAt <= new Date()
  ) {
    return res.status(400).json({
      message: "Authenticator setup expired. Sign in again to restart setup.",
    });
  }
  const valid = await consumeAuthenticatorCode(
    user,
    user.authenticatorPendingSecret,
    code,
    {
      field: "authenticatorPendingSecret",
      setup: true,
      requiresLocked: isUnlockSetup,
    },
  );
  if (!valid) {
    await recordAudit({
      req,
      actor: { name: user.name, _id: user._id },
      action: "authenticator-enrollment-failed",
      module: "auth",
      item: user.email,
      remarks: "Invalid authenticator code during enrollment",
    });
    return res.status(400).json({
      message:
        "That authenticator code is invalid or expired. Use a fresh code from the Hair2Harvest entry created by this QR code, and make sure your device time is set automatically.",
    });
  }
  await recordAudit({
    req,
    actor: { name: user.name, _id: user._id },
    action: isUnlockSetup
      ? "account-unlocked"
      : "authenticator-enrollment-completed",
    module: "auth",
    item: user.email,
    remarks: isUnlockSetup
      ? "Permanently locked account unlocked while setting up authenticator"
      : "Authenticator app enabled for sign-in",
  });
  return finishLogin(req, res, user);
};

/** POST /auth/unlock-account/request-code */
export const requestAuthenticatorUnlockCode = async (req, res) => {
  const email = clean(req.body?.email);
  const password = req.body?.password;
  if (!EMAIL_RE.test(email) || typeof password !== "string" || !password) {
    return res.status(400).json({ message: "Enter your email and password." });
  }
  const user = await User.findOne({ email }).select(
    "+password +otp +authenticatorSecret",
  );
  const passwordOk = await bcrypt.compare(
    password,
    user?.password ?? DUMMY_HASH,
  );
  if (
    user &&
    user.isActive &&
    !user.deletedAt &&
    AUTHENTICATOR_ROLES.has(user.role) &&
    user.permanentlyLocked &&
    !user.authenticatorSecret &&
    passwordOk
  ) {
    await sendCode(user, "unlock-account");
    await recordAudit({
      req,
      actor: { name: user.name, _id: user._id },
      action: "authenticator-unlock-code-sent",
      module: "auth",
      item: user.email,
      remarks: "Email verification sent for authenticator setup on locked account",
    });
  }
  return res.json({
    message:
      "If this locked account needs authenticator setup, a verification code has been sent.",
  });
};

/** POST /auth/unlock-account */
export const unlockPermanentlyLockedAccount = async (req, res) => {
  const email = clean(req.body?.email);
  const password = req.body?.password;
  const { code } = req.body ?? {};
  if (
    !EMAIL_RE.test(email) ||
    typeof password !== "string" ||
    !password ||
    !/^\d{6}$/.test(String(code ?? ""))
  ) {
    return res.status(400).json({
      message: "Enter your email, password, and 6-digit authenticator code.",
    });
  }

  const user = await User.findOne({ email }).select(
    "+password +otp +authenticatorSecret",
  );
  const passwordOk = await bcrypt.compare(
    password,
    user?.password ?? DUMMY_HASH,
  );
  if (
    !user ||
    !user.isActive ||
    user.deletedAt ||
    !AUTHENTICATOR_ROLES.has(user.role) ||
    !user.permanentlyLocked ||
    !passwordOk
  ) {
    await recordAudit({
      req,
      actor: { name: user?.name ?? email, _id: user?._id },
      action: "account-unlock-failed",
      module: "auth",
      item: email,
      remarks: "Invalid account, password, lock state, or authenticator code",
    });
    return res.status(400).json({ message: "Unable to unlock this account." });
  }

  if (!user.authenticatorSecret) {
    const emailCodeValid = await checkOtp(user, code, "unlock-account");
    if (!emailCodeValid) {
      await recordAudit({
        req,
        actor: { name: user.name, _id: user._id },
        action: "account-unlock-failed",
        module: "auth",
        item: user.email,
        remarks: "Invalid or expired email verification code for initial authenticator setup",
      });
      return res.status(400).json({ message: "Unable to unlock this account." });
    }
    const secret = generateAuthenticatorSecret();
    user.authenticatorPendingSecret = encryptAuthenticatorSecret(secret);
    user.authenticatorPendingExpiresAt = new Date(Date.now() + 10 * 60_000);
    await user.save();
    const challengeToken = signAuthenticatorChallenge(
      user,
      "authenticator-unlock-setup",
    );
    return res.json({
      authenticatorSetupRequired: true,
      challengeToken,
      secret,
      otpauthUrl: authenticatorUri(secret, user.email),
    });
  }

  const valid = await consumeAuthenticatorCode(
    user,
    user.authenticatorSecret,
    code,
    { requiresLocked: true },
  );
  if (!valid) {
    await recordAudit({
      req,
      actor: { name: user.name, _id: user._id },
      action: "account-unlock-failed",
      module: "auth",
      item: user.email,
      remarks: "Invalid or previously used authenticator code",
    });
    return res.status(400).json({ message: "Unable to unlock this account." });
  }

  await recordAudit({
    req,
    actor: { name: user.name, _id: user._id },
    action: "account-unlocked",
    module: "auth",
    item: user.email,
    itemId: user._id.toString(),
    remarks: "Unlocked with password and authenticator app",
  });
  return finishLogin(req, res, user);
};

/** POST /auth/resend-otp */
export const resendOtp = async (req, res) => {
  const email = clean(req.body?.email);
  const purpose = req.body?.purpose;
  if (PURPOSES.includes(purpose)) {
    const user = await User.findOne({ email }).select("+otp");
    if (
      user?.isActive &&
      user.otp?.purpose === purpose &&
      !(purpose === "reset" && AUTHENTICATOR_ROLES.has(user.role))
    ) {
      await sendCode(user, purpose);
      await recordAudit({
        req,
        actor: { name: user.name, _id: user._id },
        action: "otp-resent",
        module: "auth",
        item: user.email,
        remarks: `Resent ${purpose} OTP`,
      });
    }
  }
  res.json({ message: "If a code was requested, a new one is on its way." });
};

/**
 * POST /auth/forgot-password
 * Rejects an email with no account as "Invalid email.", so people aren't left waiting for a code.
 */
export const forgotPassword = async (req, res) => {
  const email = clean(req.body?.email);
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ message: "Enter a valid email address." });
  }

  const user = await User.findOne({ email }).select(
    "+otp +authenticatorSecret",
  );
  if (!user) {
    return res.status(404).json({ message: "Invalid email." });
  }
  if (!user.isActive) {
    return res.status(403).json({
      message: "This account has been deactivated. Contact an administrator.",
    });
  }

  if (AUTHENTICATOR_ROLES.has(user.role)) {
    if (!user.authenticatorSecret) {
      return res.status(403).json({
        message:
          "Set up an authenticator app before resetting your password. Sign in to complete setup or contact an administrator.",
      });
    }
    if (user.otp?.purpose === "reset") {
      user.otp = undefined;
      await user.save();
    }
  } else {
    await sendCode(user, "reset");
  }
  await recordAudit({
    req,
    actor: { name: user.name, _id: user._id },
    action: "password-reset-requested",
    module: "auth",
    item: user.email,
    remarks: AUTHENTICATOR_ROLES.has(user.role)
      ? "Password reset authenticator verification requested"
      : "Password reset OTP requested",
  });
  res.json({
    message: AUTHENTICATOR_ROLES.has(user.role)
      ? "Enter the code from your authenticator app."
      : "A code has been sent to your email.",
    verificationMethod: AUTHENTICATOR_ROLES.has(user.role)
      ? "authenticator"
      : "email",
  });
};

/** POST /auth/reset-password — this is where the password actually changes */
export const resetPassword = async (req, res) => {
  const { resetToken, newPassword } = req.body ?? {};
  const problem = validatePassword(newPassword);
  if (problem) return res.status(400).json({ message: problem });

  let payload;
  try {
    payload = jwt.verify(String(resetToken), process.env.JWT_SECRET);
  } catch {
    return res.status(400).json({ message: "This reset link has expired. Start again." });
  }
  if (payload.purpose !== "reset") {
    return res.status(400).json({ message: "This reset link has expired. Start again." });
  }

  const user = await User.findById(payload.id).select("+otp");
  if (!user || !user.isActive || user.tokenVersion !== payload.tv) {
    return res.status(400).json({ message: "This reset link has expired. Start again." });
  }

  user.password = newPassword;
  user.mustChangePassword = false;
  user.tokenVersion += 1; // signs out everywhere, single-use token
  user.otp = undefined;
  // Password reset clears timed lockouts; permanent admin locks still require authenticator recovery.
  user.failedAttempts = 0;
  user.lockUntil = undefined;
  user.failedLogins = [];
  await user.save();

  // ✅ Audit the password change
  await recordAudit({
    req,
    actor: { name: user.name, _id: user._id },
    action: "password-reset",
    module: "auth",
    item: user.email,
    itemId: user._id.toString(),
    remarks: "Password changed via reset link",
  });

  res.json({ message: "Password updated. You can sign in now." });
};

// Ends this session on the server, so a copied cookie stops working. Other devices stay signed in.
async function endSession(req) {
  let payload;
  try {
    payload = jwt.verify(req.cookies?.[COOKIE_NAME], process.env.JWT_SECRET);
  } catch {
    return; // no cookie, or already expired: nothing to end
  }
  if (payload.purpose !== "session") return;

  const user = await User.findById(payload.id).select("+revokedSessions");
  if (!user || user.tokenVersion !== payload.tv) return;
  if (user.revokedSessions?.some((s) => s.id === payload.jti)) return;

  if (payload.jti) {
    await User.updateOne({ _id: user._id }, { $pull: { revokedSessions: { expiresAt: { $lt: new Date() } } } });
    await User.updateOne(
      { _id: user._id },
      { $push: { revokedSessions: { id: payload.jti, expiresAt: new Date(payload.exp * 1000) } } },
    );
  } else {
    // Sessions started before ids existed can only be ended all together.
    await User.updateOne({ _id: user._id }, { $inc: { tokenVersion: 1 } });
  }

  await recordAudit({
    req,
    actor: { name: user.name, _id: user._id },
    action: "logout",
    module: "auth",
    item: user.email,
    itemId: user._id.toString(),
    remarks: "Signed out",
  });
}

/** POST /auth/logout */
export const logout = async (req, res) => {
  clearAuthCookie(res); // cleared first, so the browser signs out even if the step below fails
  await endSession(req);
  res.json({ message: "Signed out." });
};

/** GET /auth/me */
// Time left is sent as a duration, so a wrong clock on the visitor's device doesn't matter.
export const me = (req, res) =>
  res.json({
    user: req.user.toSafeJSON(),
    sessionExpiresIn: Math.max(0, req.session.expiresAt - Math.floor(Date.now() / 1000)),
    sessionLength: req.session.expiresAt - req.session.issuedAt,
  });