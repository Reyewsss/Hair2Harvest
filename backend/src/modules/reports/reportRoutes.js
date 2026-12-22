import express from "express";
import { verifyToken } from "../auth/middleware/verifyToken.js";
import { sensorReport } from "./reportController.js";

const router = express.Router();
router.use(verifyToken);

// ESP32 compost-monitoring readings for the Reports page (any signed-in user, like the live readings).
router.get("/sensors", sensorReport);

export default router;
