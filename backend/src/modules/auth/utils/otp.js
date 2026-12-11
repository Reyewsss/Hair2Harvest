import crypto from "node:crypto";
import { current } from "../../security/securitySettings.js";

// Code lifetime, wrong-guess limit and resend gap come from the admin security settings.

// Codes are stored as an HMAC, never in plain text.
const digest = (userId, code) =>
  crypto.createHmac("sha256", process.env.OTP_SECRET).update(`${userId}:${code}`).digest("hex");

export const generateCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");

/** Creates a new code for the user (replacing any older one) and returns it to be emailed. */
export async function issueOtp(user, purpose, field = "otp") {
  const code = generateCode();
  user[field] = {
    hash: digest(user.id, code),
    purpose,
    expiresAt: new Date(Date.now() + current().otpTtlMinutes * 60_000),
    attempts: 0,
    sentAt: new Date(),
  };
  await user.save();
  return code;
}

/** False when a code of this purpose was sent less than a minute ago. */
export const canSendOtp = (user, purpose, field = "otp") =>
  !user[field]?.sentAt ||
  user[field].purpose !== purpose ||
  Date.now() - new Date(user[field].sentAt).getTime() >= current().otpResendSeconds * 1000;

/** Checks a submitted code. A correct code is consumed, so it works only once. */
export async function checkOtp(user, code, purpose, field = "otp") {
  const otp = user[field];
  if (!otp?.hash || otp.purpose !== purpose) return false;
  if (new Date(otp.expiresAt) < new Date() || otp.attempts >= current().otpMaxAttempts) return false;

  const expected = Buffer.from(otp.hash, "hex");
  const actual = Buffer.from(digest(user.id, String(code)), "hex");
  const ok = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);

  if (!ok) {
    user[field].attempts += 1;
    await user.save();
    return false;
  }
  user[field] = undefined;
  await user.save();
  return true;
}