import express from "express";
import { verifyToken } from "../auth/middleware/verifyToken.js";
import { requirePermission } from "../auth/middleware/authorize.js";
import { exportAudit, listAudit } from "./auditController.js";

const router = express.Router();
router.use(verifyToken);
router.use(requirePermission("audit:view"));

router.get("/", listAudit);
router.get("/export", exportAudit);

export default router;