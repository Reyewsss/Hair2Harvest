import { Router } from "express";
import { asyncHandler as h } from "../../middleware/asyncHandler.js";
import { verifyToken } from "../auth/middleware/verifyToken.js";
import { requirePermission } from "../auth/middleware/authorize.js";
import { can } from "../auth/utils/permissions.js";
import { getIdDocument, handleIdUpload, removeIdDocument, setIdDocument } from "./idDocumentController.js";
import {
	confirmSuperAdminDeactivation,
	createAccount,
	deleteAccount,
	listAccounts,
	listDeletedAccounts,
	listStaff,
	listSuperAdminDeactivationRequests,
	requestSuperAdminDeactivation,
	sendAccountDeletionOtp,
	restoreAccount,
	updateAccount,
} from "./accountsController.js";

const router = Router();

router.use(h(verifyToken));

router.get("/staff", requirePermission("suppliers:pickups"), h(listStaff));

const requireAccountUpdate = (req, res, next) => {
	const required = [];
	if (req.body?.firstName !== undefined || req.body?.lastName !== undefined || req.body?.name !== undefined || req.body?.phone !== undefined) {
		required.push("accounts:update");
	}
	if (req.body?.permissions !== undefined) required.push("accounts:permissions");
	if (req.body?.isActive !== undefined) required.push("accounts:status");
	if (!required.length || !required.every((permission) => can(req.user, permission))) {
		return res.status(403).json({ message: "You don't have permission to update these account details." });
	}
	return next();
};

router.get("/", requirePermission("accounts:view"), h(listAccounts));
router.get("/deactivation-requests", requirePermission("accounts:status"), h(listSuperAdminDeactivationRequests));
router.post("/", requirePermission("accounts:create"), h(createAccount));
router.get("/deleted", requirePermission("accounts:view"), h(listDeletedAccounts));
router.post("/:accountRef/deactivation-request", requirePermission("accounts:status"), h(requestSuperAdminDeactivation));
router.post("/:accountRef/deactivation-confirmation", requirePermission("accounts:status"), h(confirmSuperAdminDeactivation));
router.post("/:accountRef/restore", requirePermission("accounts:restore"), h(restoreAccount));
router.post("/:accountRef/delete-otp", requirePermission("accounts:delete"), h(sendAccountDeletionOtp));
router.patch("/:accountRef", requireAccountUpdate, h(updateAccount));
router.delete("/:accountRef", requirePermission("accounts:delete"), h(deleteAccount));
// Optional staff ID file (private; requires the dedicated document permission).
router.post("/:accountRef/id-document", requirePermission("accounts:documents"), handleIdUpload, h(setIdDocument));
router.get("/:accountRef/id-document", requirePermission("accounts:documents"), h(getIdDocument));
router.delete("/:accountRef/id-document", requirePermission("accounts:documents"), h(removeIdDocument));

export default router;