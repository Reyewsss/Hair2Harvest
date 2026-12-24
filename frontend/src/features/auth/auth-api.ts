import { api } from "@/lib/api";
import type { Permission, Role } from "./permissions";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  permissions?: Permission[];
  // Returned by /auth/me and /auth/profile (see toSafeJSON in the backend).
  firstName?: string;
  lastName?: string;
  isActive?: boolean;
  /** True until the person replaces the password an administrator gave them. */
  mustChangePassword?: boolean;
  phone?: string;
  /** How this person is told about pickups. */
  reminderChannels?: { sms: boolean; email: boolean };
  lastLoginAt?: string | null;
  createdAt?: string;
}

export interface ActivityEntry {
  _id: string;
  action: string;
  module: string;
  item: string;
  remarks?: string;
  createdAt: string;
}

export type OtpPurpose = "login" | "reset";
export type ResetVerificationMethod = "email" | "authenticator";

export type AuthenticatorSetup = {
  authenticatorSetupRequired: true;
  challengeToken: string;
  secret: string;
  otpauthUrl: string;
};

export type LoginResult =
  | { otpRequired: true; email: string }
  | { authenticatorRequired: true; email: string; challengeToken: string }
  | { user: AuthUser };

export type LoginOtpResult =
  | { user: AuthUser }
  | AuthenticatorSetup
  | { resetToken: string };

export const authApi = {
  me: () => api<{ user: AuthUser; sessionExpiresIn: number; sessionLength: number }>("/auth/me"),
  login: (email: string, password: string) =>
    api<LoginResult>("/auth/login", { body: { email, password } }),
  verifyLoginOtp: (email: string, code: string) =>
    api<AuthenticatorSetup | { user: AuthUser }>("/auth/verify-otp", { body: { email, code, purpose: "login" } }),
  verifyAuthenticatorLogin: (challengeToken: string, code: string) =>
    api<{ user: AuthUser }>("/auth/authenticator/verify", { body: { challengeToken, code } }),
  completeAuthenticatorSetup: (challengeToken: string, code: string) =>
    api<{ user: AuthUser }>("/auth/authenticator/setup", { body: { challengeToken, code } }),
  requestAuthenticatorUnlockCode: (email: string, password: string) =>
    api<{ message: string }>("/auth/unlock-account/request-code", { body: { email, password } }),
  unlockAccount: (email: string, password: string, code: string) =>
    api<AuthenticatorSetup | { user: AuthUser }>("/auth/unlock-account", { body: { email, password, code } }),
  verifyResetOtp: (email: string, code: string) =>
    api<{ resetToken: string }>("/auth/verify-otp", { body: { email, code, purpose: "reset" } }),
  resendOtp: (email: string, purpose: OtpPurpose) => api<{ message: string }>("/auth/resend-otp", { body: { email, purpose } }),
  forgotPassword: (email: string) =>
    api<{ message: string; verificationMethod: ResetVerificationMethod }>(
      "/auth/forgot-password",
      { body: { email } },
    ),
  resetPassword: (resetToken: string, newPassword: string) =>
    api<{ message: string }>("/auth/reset-password", { body: { resetToken, newPassword } }),
  logout: () => api<{ message: string }>("/auth/logout", { method: "POST", body: {} }),
  // Self-service profile
  updateProfile: (firstName: string, lastName: string) =>
    api<{ user: AuthUser }>("/auth/profile", { method: "PATCH", body: { firstName, lastName } }),
  updateReminderChannels: (channels: { sms: boolean; email: boolean }) =>
    api<{ user: AuthUser }>("/auth/reminder-channels", { method: "PATCH", body: channels }).then((r) => r.user),
  changePassword: (currentPassword: string, newPassword: string) =>
    api<{ message: string }>("/auth/change-password", { body: { currentPassword, newPassword } }),
  activity: () => api<{ entries: ActivityEntry[] }>("/auth/activity").then((r) => r.entries),
};