import { Router } from "express";
import { asyncHandler as h } from "../../middleware/asyncHandler.js";
import { verifyToken } from "../auth/middleware/verifyToken.js";
import { requirePermission } from "../auth/middleware/authorize.js";
import { getSettings, updateSettings } from "./securityController.js";

const router = Router();

router.use(h(verifyToken));
router.get("/", requirePermission("security:view"), h(getSettings));
router.put("/", requirePermission("security:update"), h(updateSettings));

export default router;
