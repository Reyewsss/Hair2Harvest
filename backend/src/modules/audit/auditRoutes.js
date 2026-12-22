import express from "express";
import { verifyToken } from "../auth/middleware/verifyToken.js";
import { requirePermission } from "../auth/middleware/authorize.js";
import { exportAudit, listAudit } from "./auditController.js";

const router = express.Router();
router.use(verifyToken);
router.get("/", requirePermission("audit:read"), listAudit);
router.get("/export", requirePermission("audit:export"), exportAudit);

export default router;