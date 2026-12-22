import express from "express";
import {
  archiveSupplier,
  createSupplier,
  restoreSupplier,
  deleteSupplier,
  sendReminder,
  getSupplier,
  getConsentDocument,
  listSuppliers,
  reviewSupplier,
  updateSupplier
} from "./supplierController.js";
import {
  schedulePickup,
  getSchedule,
  updateStatus,
  getSupplierPickups,
  updatePickup,
  deletePickup,
  archivePickup,
  restorePickup
} from "./pickupModule/pickupController.js";
import { verifyToken } from "../auth/middleware/verifyToken.js";
import { handleConsentUpload } from "./uploadConfig.js";
import { requirePermission, requireRole } from "../auth/middleware/authorize.js";
import { can } from "../auth/utils/permissions.js";

const router = express.Router();
router.use(verifyToken);

const managePickups = requirePermission("suppliers:pickups");
const reviewCandidate = (req, res, next) => {
  const permission =
    req.body?.status === "approved"
      ? "suppliers:candidate-approve"
      : req.body?.status === "rejected"
        ? "suppliers:candidate-reject"
        : null;
  return permission && can(req.user, permission)
    ? next()
    : res.status(403).json({ message: "You don't have permission to review this contributor." });
};
const updatePickupStatus = (req, res, next) =>
  req.body?.status === "delivered" && !can(req.user, "suppliers:pickups")
    ? res.status(403).json({ message: "You don't have permission to verify deliveries." })
    : next();

router.post("/pickups", managePickups, schedulePickup);
router.get("/pickups", requirePermission("suppliers:view"), getSchedule);
router.patch("/pickups/:id/status", updatePickupStatus, updateStatus);
router.patch("/pickups/:id/archive", managePickups, archivePickup);
router.patch("/pickups/:id/restore", managePickups, restorePickup);
router.patch("/pickups/:id", managePickups, updatePickup);
router.delete("/pickups/:id", managePickups, deletePickup);
router.get("/pickups/supplier/:supplierId", requirePermission("suppliers:view"), getSupplierPickups);

router.get("/", requirePermission("suppliers:view"), listSuppliers);
router.get("/:id/consent", requirePermission("suppliers:consent"), getConsentDocument);
router.get("/:id", requirePermission("suppliers:view"), getSupplier);
router.post("/", requirePermission("suppliers:create"), handleConsentUpload, createSupplier);
router.patch("/:id", requirePermission("suppliers:update"), updateSupplier);
router.patch("/:id/review", reviewCandidate, reviewSupplier);
router.patch("/:id/archive", requirePermission("suppliers:archive"), archiveSupplier);
router.patch("/:id/restore", requirePermission("suppliers:restore"), restoreSupplier);
router.delete("/:id", requireRole("superadmin"), deleteSupplier);
router.post("/:id/send-reminder", requirePermission("suppliers:reminder"), sendReminder);

export default router;