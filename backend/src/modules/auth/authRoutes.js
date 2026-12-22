import { Router } from "express";
import { authRateLimit, forgotRateLimit } from "../../middleware/rateLimiter.js";
import { asyncHandler as h } from "../../middleware/asyncHandler.js";
import { verifyToken } from "./middleware/verifyToken.js";
import { passwordPolicy } from "./utils/passwordPolicy.js";
import {
  completeAuthenticatorSetup,
  forgotPassword,
  login,
  logout,
  me,
  requestAuthenticatorUnlockCode,
  resendOtp,
  resetPassword,
  unlockPermanentlyLockedAccount,
  verifyAuthenticatorLogin,
  verifyOtp,
} from "./authController.js";
import { changePassword, getAvatar, myActivity, removeAvatar, setAvatar, updateProfile, updateReminderChannels } from "./profileController.js";

const router = Router();

// There is deliberately no public sign-up route. Administrators create accounts.
router.post("/login", authRateLimit, h(login));
router.post("/verify-otp", authRateLimit, h(verifyOtp));
router.post("/resend-otp", authRateLimit, h(resendOtp));
router.post("/authenticator/verify", authRateLimit, h(verifyAuthenticatorLogin));
router.post("/authenticator/setup", authRateLimit, h(completeAuthenticatorSetup));
router.post("/unlock-account/request-code", authRateLimit, h(requestAuthenticatorUnlockCode));
router.post("/unlock-account", authRateLimit, h(unlockPermanentlyLockedAccount));
router.post("/forgot-password", forgotRateLimit, authRateLimit, h(forgotPassword));
router.post("/reset-password", authRateLimit, h(resetPassword));
router.post("/logout", h(logout));
router.get("/me", h(verifyToken), me);

router.get("/password-policy", h(verifyToken), (_req, res) => res.json(passwordPolicy()));

// Self-service profile (the signed-in user only).
router.patch("/profile", h(verifyToken), h(updateProfile));
router.patch("/reminder-channels", h(verifyToken), h(updateReminderChannels));
router.get("/avatar", h(verifyToken), h(getAvatar));
router.put("/avatar", h(verifyToken), h(setAvatar));
router.delete("/avatar", h(verifyToken), h(removeAvatar));
router.post("/change-password", authRateLimit, h(verifyToken), h(changePassword));
router.get("/activity", h(verifyToken), h(myActivity));

export default router;