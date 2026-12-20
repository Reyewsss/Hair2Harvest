// Jobs run by an outside scheduler (Vercel Cron or a service like cron-job.org), not by people.
// They need "Authorization: Bearer <CRON_SECRET>"; with no CRON_SECRET set they are switched off.
import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import { asyncHandler as h } from "../../middleware/asyncHandler.js";
import { runPickupReminders } from "../suppliers/pickupModule/reminders.js";
import { purgeExpiredAccounts } from "../accounts/accountsController.js";

const router = Router();

router.use((req, res, next) => {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(req.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (!secret || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return res.status(401).json({ message: "Not authorized" });
  }
  next();
});

router.get("/pickup-reminders", h(async (_req, res) => res.json(await runPickupReminders())));
router.get("/account-retention", h(async (_req, res) => res.json(await purgeExpiredAccounts())));

export default router;
