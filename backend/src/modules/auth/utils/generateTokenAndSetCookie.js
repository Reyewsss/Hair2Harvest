import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { current } from "../../security/securitySettings.js";

export const COOKIE_NAME = "h2h_token";
const sessionSeconds = () => current().sessionHours * (current().sessionInMinutes ? 60 : 3600);

const baseCookie = () => {
  const production = process.env.NODE_ENV === "production";
  const sameSite = process.env.COOKIE_SAMESITE || "lax";
  return {
    httpOnly: true, // JavaScript in the page can't read it
    secure: production || sameSite === "none", // browsers reject SameSite=None without Secure
    sameSite,
    path: "/",
  };
};

/**
 * Signs a session token and sets it as an httpOnly browser-session cookie
 * (gone when the browser closes); the token itself lasts the "session length" security setting.
 */
export function generateTokenAndSetCookie(res, user) {
  const token = jwt.sign(
    { id: user.id, role: user.role, tv: user.tokenVersion, purpose: "session" },
    process.env.JWT_SECRET,
    { expiresIn: sessionSeconds(), jwtid: randomUUID() }, // the id lets sign-out revoke it
  );
  res.cookie(COOKIE_NAME, token, baseCookie());
  return token;
}

export const clearAuthCookie = (res) => res.clearCookie(COOKIE_NAME, baseCookie());

/**
 * Short-lived token that allows one password change. Issued after the reset OTP is verified,
 * or emailed as a link when an account is locked. Changing the password makes it unusable.
 */
export const signResetToken = (user, expiresIn = "10m") =>
  jwt.sign({ id: user.id, tv: user.tokenVersion, purpose: "reset" }, process.env.JWT_SECRET, { expiresIn });

export const signAuthenticatorChallenge = (user, purpose) =>
  jwt.sign(
    { id: user.id, tv: user.tokenVersion, purpose },
    process.env.JWT_SECRET,
    {
      expiresIn: purpose.includes("setup") ? "10m" : "5m",
    },
  );