import crypto from "node:crypto";
import express from "express";
import { verifyToken } from "../auth/middleware/verifyToken.js";
import { Device } from "./deviceModel.js";

const router = express.Router();
const ONLINE_THRESHOLD_MS = Number(process.env.DEVICE_ONLINE_THRESHOLD_MS) || 30_000;
const REQUIRED_FIELDS = ["temperature", "moisture", "ec", "ph", "nitrogen", "phosphorus", "potassium"];
const RANGES = {
  temperature: [-50, 100],
  moisture: [0, 100],
  ec: [0, 100000],
  ph: [0, 14],
  nitrogen: [0, 10000],
  phosphorus: [0, 10000],
  potassium: [0, 10000],
};

function isValidApiKey(provided, expected) {
  if (!provided || !expected) return false;
  const providedBuffer = Buffer.from(String(provided));
  const expectedBuffer = Buffer.from(expected);
  return providedBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

function validateReading(body) {
  const deviceId = typeof body?.deviceId === "string" ? body.deviceId.trim() : "";
  const expectedDeviceId = (process.env.DEVICE_ID || "ESP32-001").trim();

  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/.test(deviceId)) {
    throw Object.assign(new Error("deviceId is missing or invalid."), { status: 400 });
  }
  if (deviceId !== expectedDeviceId) {
    throw Object.assign(new Error("Unknown deviceId."), { status: 403 });
  }

  for (const field of REQUIRED_FIELDS) {
    const value = body[field];
    const [min, max] = RANGES[field];
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
      throw Object.assign(
        new Error(`${field} must be a finite number between ${min} and ${max}.`),
        { status: 400 },
      );
    }
  }
  return deviceId;
}

router.post("/sensor-data", async (req, res, next) => {
  try {
    const expectedKey = process.env.DEVICE_API_KEY?.trim();
    if (!expectedKey) {
      return res.status(500).json({ success: false, message: "DEVICE_API_KEY is not configured." });
    }
    if (!isValidApiKey(req.get("x-api-key"), expectedKey)) {
      return res.status(401).json({ success: false, message: "Invalid or missing device API key." });
    }
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ success: false, message: "Request body must be a JSON object." });
    }

    let deviceId;
    try {
      deviceId = validateReading(req.body);
    } catch (error) {
      return res.status(error.status).json({ success: false, message: error.message });
    }

    const lastSeen = new Date();
    await Device.findOneAndUpdate(
      { deviceId },
      { $set: { lastSeen } },
      { upsert: true, new: true, runValidators: true },
    );

    return res.status(201).json({
      success: true,
      message: "Sensor reading received.",
      data: { deviceId, lastSeen: lastSeen.toISOString() },
    });
  } catch (error) {
    return next(error);
  }
});

router.get("/device/status", verifyToken, async (_req, res, next) => {
  try {
    const deviceId = (process.env.DEVICE_ID || "ESP32-001").trim();
    const device = await Device.findOne({ deviceId }).select("deviceId lastSeen").lean();
    const lastSeen = device?.lastSeen ? new Date(device.lastSeen) : null;
    const ageMs = lastSeen ? Math.max(0, Date.now() - lastSeen.getTime()) : null;
    const online = ageMs !== null && ageMs <= ONLINE_THRESHOLD_MS;

    return res.json({
      success: true,
      data: {
        deviceId,
        status: online ? "online" : "offline",
        online,
        lastSeen: lastSeen?.toISOString() ?? null,
        ageMs,
        onlineThresholdMs: ONLINE_THRESHOLD_MS,
      },
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
