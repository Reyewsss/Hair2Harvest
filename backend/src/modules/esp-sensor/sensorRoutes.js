import crypto from "node:crypto";
import express from "express";
import mongoose from "mongoose";
import { can } from "../auth/utils/permissions.js";
import { requirePermission } from "../auth/middleware/authorize.js";
import { verifyToken } from "../auth/middleware/verifyToken.js";
import { AmmoniaReading, CompostBatch, Device, SensorReading } from "./sensorModels.js";

const router = express.Router();
const REQUIRED_FIELDS = ["temperature", "moisture", "ec", "ph", "nitrogen", "phosphorus", "potassium"];
const DEFAULT_LIVE_BATCH_NAME = "CURING-TESTING-A";
const RANGES = {
  temperature: [-50, 100],
  moisture: [0, 100],
  ec: [0, 100000],
  ph: [0, 14],
  nitrogen: [0, 10000],
  phosphorus: [0, 10000],
  potassium: [0, 10000],
  ammonia: [0, 10000],
};

const handle = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch((error) => {
    if (Number.isInteger(error.status) && error.status >= 400 && error.status < 500) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    return next(error);
  });

function apiKeyIsValid(provided, expected) {
  if (!provided || !expected) return false;
  const actualBytes = Buffer.from(String(provided));
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && crypto.timingSafeEqual(actualBytes, expectedBytes);
}

async function oldestReadingTimestamp(deviceId) {
  const [sensorReading, ammoniaReading] = await Promise.all([
    SensorReading.findOne({ deviceId }).sort({ timestamp: 1 }).select("timestamp").lean().exec(),
    AmmoniaReading.findOne({ deviceId }).sort({ timestamp: 1 }).select("timestamp").lean().exec(),
  ]);
  const timestamps = [sensorReading?.timestamp, ammoniaReading?.timestamp]
    .filter(Boolean)
    .map((timestamp) => new Date(timestamp).getTime());
  return timestamps.length ? new Date(Math.min(...timestamps)) : new Date();
}

async function attachUnassignedReadingsToBatches(deviceId, batches) {
  const orderedBatches = [...batches].sort(
    (left, right) => new Date(left.startedAt).getTime() - new Date(right.startedAt).getTime(),
  );
  if (!orderedBatches.length) return;

  const batchIds = orderedBatches.map((batch) => batch._id);
  const legacyFilter = { deviceId, compostBatchId: { $nin: batchIds } };
  const [unassignedSensorReading, unassignedAmmoniaReading] = await Promise.all([
    SensorReading.exists(legacyFilter),
    AmmoniaReading.exists(legacyFilter),
  ]);
  if (!unassignedSensorReading && !unassignedAmmoniaReading) return;

  const earliest = await oldestReadingTimestamp(deviceId);
  const firstBatch = orderedBatches[0];
  if (earliest < new Date(firstBatch.startedAt)) {
    await CompostBatch.updateOne(
      { _id: firstBatch._id, startedAt: { $gt: earliest } },
      { $set: { startedAt: earliest } },
    ).exec();
    firstBatch.startedAt = earliest;
  }

  for (const [index, batch] of orderedBatches.entries()) {
    const timestamp = { $gte: batch.startedAt };
    const nextBatch = orderedBatches[index + 1];
    const upperBound = batch.endedAt ?? nextBatch?.startedAt;
    if (upperBound) timestamp.$lt = upperBound;
    const filter = { ...legacyFilter, timestamp };
    await Promise.all([
      SensorReading.updateMany(filter, { $set: { compostBatchId: batch._id } }).exec(),
      AmmoniaReading.updateMany(filter, { $set: { compostBatchId: batch._id } }).exec(),
    ]);
  }
}

export async function getLiveCompostBatches(user, deviceId = process.env.DEVICE_ID || "ESP32-001") {
  let batches = await CompostBatch.find()
    .sort({ startedAt: -1 })
    .lean()
    .exec();
  if (!batches.length && can(user, "monitoring:compost-control")) {
    try {
      const startedAt = await oldestReadingTimestamp(deviceId);
      await CompostBatch.create({
        name: DEFAULT_LIVE_BATCH_NAME,
        startedAt,
        active: true,
        createdBy: user._id,
      });
    } catch (error) {
      if (error?.code !== 11000) throw error;
    }
    batches = await CompostBatch.find()
      .sort({ startedAt: -1 })
      .lean()
      .exec();
  }
  await attachUnassignedReadingsToBatches(deviceId, batches);
  return batches;
}

function validateReading(body) {
  const deviceId = typeof body.deviceId === "string" ? body.deviceId.trim() : "";
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/.test(deviceId)) {
    throw Object.assign(new Error("deviceId is missing or invalid."), { status: 400 });
  }
  const expectedDeviceId = (process.env.DEVICE_ID || "ESP32-001").trim();
  if (deviceId !== expectedDeviceId) {
    throw Object.assign(new Error(`Unknown deviceId. Expected ${expectedDeviceId}.`), { status: 403 });
  }

  const reading = {};
  for (const field of REQUIRED_FIELDS) {
    const value = body[field];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw Object.assign(new Error(`${field} must be a finite number.`), { status: 400 });
    }
    const [min, max] = RANGES[field];
    if (value < min || value > max) {
      throw Object.assign(new Error(`${field} is outside the accepted range (${min} to ${max}).`), { status: 400 });
    }
    reading[field] = value;
  }

  let ammonia = null;
  const rawAmmonia = body.ammonia;
  if (rawAmmonia !== undefined && rawAmmonia !== null && rawAmmonia !== "") {
    if (typeof rawAmmonia !== "number" || !Number.isFinite(rawAmmonia)) {
      throw Object.assign(new Error("ammonia must be a finite number when provided."), { status: 400 });
    }
    const [min, max] = RANGES.ammonia;
    if (rawAmmonia < min || rawAmmonia > max) {
      throw Object.assign(new Error(`ammonia is outside the accepted range (${min} to ${max}).`), { status: 400 });
    }
    ammonia = rawAmmonia;
  }

  return { deviceId, reading, ammonia };
}

router.post("/sensor-data", handle(async (req, res) => {
  const expectedKey = process.env.DEVICE_API_KEY?.trim();
  if (!expectedKey) return res.status(500).json({ success: false, message: "DEVICE_API_KEY is not configured on the server." });
  if (!apiKeyIsValid(req.get("x-api-key"), expectedKey)) {
    return res.status(401).json({ success: false, message: "Unauthorized: invalid or missing device API key." });
  }
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    return res.status(400).json({ success: false, message: "Request body must be a JSON object." });
  }

  const { deviceId, reading, ammonia } = validateReading(req.body);
  const timestamp = new Date();
  const activeBatch = await CompostBatch.findOne({ active: true })
    .sort({ startedAt: -1 })
    .select("_id")
    .lean()
    .exec();
  const compostBatchId = activeBatch?._id ?? null;
  await SensorReading.create({ deviceId, ...reading, timestamp, compostBatchId });
  let ammoniaStored = false;
  if (ammonia !== null) {
    await AmmoniaReading.create({ deviceId, ammonia, timestamp, compostBatchId });
    ammoniaStored = true;
  }
  await Device.findOneAndUpdate(
    { deviceId },
    {
      $set: {
        deviceName: process.env.DEVICE_NAME || "Hairc2Harvest Curing Bin",
        deviceType: process.env.DEVICE_TYPE || "NodeMCU ESP32-S",
        lastSeen: timestamp,
        status: "online",
      },
      $setOnInsert: { createdAt: timestamp },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  ).exec();

  return res.status(201).json({
    success: true,
    message: "Sensor data received successfully",
    data: { deviceId, timestamp: timestamp.toISOString(), ammoniaStored, duplicate: false },
  });
}));

router.get(
  "/live-compost-batches",
  verifyToken,
  requirePermission("monitoring:compost-view"),
  handle(async (req, res) => {
    const batches = await getLiveCompostBatches(req.user);
    const activeBatch = batches.find((batch) => batch.active);
    return res.json({
      success: true,
      data: batches.map(({ _id, ...batch }) => ({ ...batch, id: String(_id) })),
      activeBatchId: activeBatch ? String(activeBatch._id) : null,
    });
  }),
);

router.post(
  "/live-compost-batches",
  verifyToken,
  requirePermission("monitoring:compost-control"),
  handle(async (req, res) => {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!name || name.length > 60) {
      return res.status(400).json({ success: false, message: "Batch name must be between 1 and 60 characters." });
    }
    const startedAt = new Date();
    await CompostBatch.updateMany(
      { active: true },
      { $set: { active: false, endedAt: startedAt } },
    ).exec();
    let batch;
    try {
      batch = await CompostBatch.create({
        name,
        startedAt,
        endedAt: null,
        active: true,
        createdBy: req.user._id,
      });
    } catch (error) {
      if (error?.code === 11000) {
        return res.status(409).json({ success: false, message: "Another live batch was started at the same time. Refresh and try again." });
      }
      throw error;
    }
    return res.status(201).json({
      success: true,
      data: {
        id: batch.id,
        name: batch.name,
        startedAt: batch.startedAt.toISOString(),
        endedAt: null,
      },
    });
  }),
);

router.delete(
  "/live-compost-batches/:id",
  verifyToken,
  requirePermission("monitoring:compost-batch-delete"),
  handle(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, message: "Live batch not found." });
    }
    const batch = await CompostBatch.findByIdAndDelete(req.params.id).exec();
    if (!batch) return res.status(404).json({ success: false, message: "Live batch not found." });
    return res.json({ success: true, message: "Live batch deleted." });
  }),
);

router.get("/sensor-data/latest", verifyToken, handle(async (_req, res) => {
  const deviceId = process.env.DEVICE_ID || "ESP32-001";
  const latest = await SensorReading.findOne({ deviceId }).sort({ timestamp: -1 }).lean().exec();
  return res.json({
    success: true,
    data: latest || null,
    hasData: Boolean(latest),
    status: latest && Date.now() - new Date(latest.timestamp).getTime() <= 30000 ? "online" : "offline",
    lastUpdated: latest ? new Date(latest.timestamp).toISOString() : null,
  });
}));

router.get("/sensor-data/history", verifyToken, handle(async (req, res) => {
  const deviceId = process.env.DEVICE_ID || "ESP32-001";
  const parsedPage = Number.parseInt(req.query.page, 10);
  const page = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const pageSize = 10;
  const filter = { deviceId };
  const parseDate = (value, name) => {
    if (value === undefined || value === "") return null;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw Object.assign(new Error(`${name} must be a valid date in YYYY-MM-DD format.`), { status: 400 });
    }
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      throw Object.assign(new Error(`${name} must be a valid date in YYYY-MM-DD format.`), { status: 400 });
    }
    return date;
  };
  const startDate = parseDate(req.query.startDate, "startDate");
  const endDate = parseDate(req.query.endDate, "endDate");
  if (startDate && endDate && startDate > endDate) {
    throw Object.assign(new Error("startDate must be on or before endDate."), { status: 400 });
  }
  const parseTimestamp = (value, name) => {
    if (value === undefined || value === "") return null;
    if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
      throw Object.assign(new Error(`${name} must be a valid ISO timestamp.`), { status: 400 });
    }
    return new Date(value);
  };
  const startAt = parseTimestamp(req.query.startAt, "startAt");
  const endAt = parseTimestamp(req.query.endAt, "endAt");
  const lowerBounds = [startDate, startAt].filter(Boolean);
  const upperBounds = [];
  if (endDate) {
    const endExclusive = new Date(endDate);
    endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
    upperBounds.push(endExclusive);
  }
  if (endAt) upperBounds.push(endAt);
  if (req.query.batchId !== undefined) {
    if (typeof req.query.batchId !== "string" || !mongoose.isValidObjectId(req.query.batchId)) {
      throw Object.assign(new Error("batchId is invalid."), { status: 400 });
    }
    const batch = await CompostBatch.findById(req.query.batchId).lean().exec();
    if (!batch) throw Object.assign(new Error("Live batch not found."), { status: 404 });
    lowerBounds.push(batch.startedAt);
    upperBounds.push(batch.endedAt ?? new Date());
    filter.compostBatchId = batch._id;
  }
  if (lowerBounds.length || upperBounds.length) {
    filter.timestamp = {};
    if (lowerBounds.length) {
      filter.timestamp.$gte = new Date(Math.max(...lowerBounds.map((date) => date.getTime())));
    }
    if (upperBounds.length) {
      filter.timestamp.$lt = new Date(Math.min(...upperBounds.map((date) => date.getTime())));
    }
    if (
      filter.timestamp.$gte &&
      filter.timestamp.$lt &&
      filter.timestamp.$gte >= filter.timestamp.$lt
    ) {
      throw Object.assign(new Error("The requested timestamp range is empty or invalid."), { status: 400 });
    }
  }

  const [readings, total] = await Promise.all([
    SensorReading.find(filter)
      .sort({ timestamp: -1, _id: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean()
      .exec(),
    SensorReading.countDocuments(filter).exec(),
  ]);
  const ammoniaReadings = readings.length
    ? await AmmoniaReading.find({
        deviceId,
        timestamp: { $in: readings.map((reading) => reading.timestamp) },
      })
        .select("timestamp ammonia")
        .lean()
        .exec()
    : [];
  const ammoniaByTimestamp = new Map(
    ammoniaReadings.map((reading) => [new Date(reading.timestamp).toISOString(), reading.ammonia]),
  );
  const pages = Math.max(1, Math.ceil(total / pageSize));

  return res.json({
    success: true,
    data: readings.map((reading) => ({
      ...reading,
      timestamp: new Date(reading.timestamp).toISOString(),
      ammonia: ammoniaByTimestamp.get(new Date(reading.timestamp).toISOString()) ?? null,
    })),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: pages,
      hasNext: page < pages,
      hasPrev: page > 1,
    },
  });
}));

router.get("/ammonia/latest", verifyToken, handle(async (_req, res) => {
  const deviceId = process.env.DEVICE_ID || "ESP32-001";
  const latest = await AmmoniaReading.findOne({ deviceId }).sort({ timestamp: -1 }).lean().exec();
  return res.json({
    success: true,
    data: latest
      ? { deviceId: latest.deviceId, ammonia: latest.ammonia, timestamp: new Date(latest.timestamp).toISOString() }
      : null,
    reading: latest ? latest.ammonia : null,
    status: latest && Date.now() - new Date(latest.timestamp).getTime() <= 30000 ? "online" : "offline",
  });
}));

router.get("/device/status", verifyToken, handle(async (_req, res) => {
  const deviceId = process.env.DEVICE_ID || "ESP32-001";
  const device = await Device.findOne({ deviceId }).select("deviceId lastSeen").lean().exec();
  const lastSeen = device?.lastSeen ? new Date(device.lastSeen) : null;
  const ageMs = lastSeen ? Math.max(0, Date.now() - lastSeen.getTime()) : null;
  const onlineThresholdMs = Number(process.env.DEVICE_ONLINE_THRESHOLD_MS) || 30_000;
  const online = ageMs !== null && ageMs <= onlineThresholdMs;

  return res.json({
    success: true,
    data: {
      deviceId,
      status: online ? "online" : "offline",
      online,
      lastSeen: lastSeen ? lastSeen.toISOString() : null,
      ageMs,
      onlineThresholdMs,
    },
  });
}));

export default router;
