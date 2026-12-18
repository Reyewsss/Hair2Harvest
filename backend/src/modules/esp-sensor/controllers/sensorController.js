const SensorReading = require('../models/SensorReading');
const AmmoniaReading = require('../models/AmmoniaReading');
const Device = require('../models/Device');
const { assertApiKey } = require('../middleware/auth');
const { validateSensorPayload } = require('../utils/validation');
const { getJsonBody, send, parseHistoryQuery, paginationMeta } = require('../utils/http');
const { npkStatus } = require('../utils/status');

/** POST /api/sensor-data - authenticated ESP32 ingestion. */
async function postReading(req, res) {
  assertApiKey(req);
  await connectDB();

  const body = await getJsonBody(req);
  const { deviceId, reading, ammonia } = validateSensorPayload(body);

  // Timestamps are generated here, never accepted from the device.
  const timestamp = new Date();

  // Ignore an accidental immediate retry with an identical payload.
  const duplicate = await SensorReading.findOne({
    deviceId,
    timestamp: { $gte: new Date(timestamp.getTime() - 2000), $lte: timestamp },
    ...reading,
  })
    .lean()
    .exec();

  if (!duplicate) {
    await SensorReading.create({ deviceId, ...reading, timestamp });
  }

  let ammoniaStored = false;
  if (ammonia !== null) {
    const duplicateAmmonia = await AmmoniaReading.findOne({
      deviceId,
      ammonia,
      timestamp: { $gte: new Date(timestamp.getTime() - 2000), $lte: timestamp },
    })
      .lean()
      .exec();

    if (!duplicateAmmonia) {
      // A real MQ-137 value only: never 0 or null as an offline placeholder.
      await AmmoniaReading.create({ deviceId, ammonia, timestamp });
      ammoniaStored = true;
    }
  }

  await Device.findOneAndUpdate(
    { deviceId },
    {
      $set: {
        deviceName: process.env.DEVICE_NAME || 'Hairc2Harvest Curing Bin',
        deviceType: process.env.DEVICE_TYPE || 'NodeMCU ESP32-S',
        lastSeen: timestamp,
        status: 'online',
      },
      $setOnInsert: { createdAt: timestamp },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
  ).exec();

  return send(res, 201, {
    success: true,
    message: 'Sensor data received successfully',
    data: {
      deviceId,
      timestamp: timestamp.toISOString(),
      ammoniaStored,
      duplicate: Boolean(duplicate),
    },
  });
}

/** GET /api/sensor-data/latest - real NPK readings only. */
async function getLatest(req, res) {
  await connectDB();

  const latest = await SensorReading.findOne({ deviceId: process.env.DEVICE_ID || 'ESP32-001' })
    .sort({ timestamp: -1 })
    .lean()
    .exec();

  return send(res, 200, {
    success: true,
    data: latest || null,
    hasData: Boolean(latest),
    status: npkStatus(latest ? latest.timestamp : null).status,
    lastUpdated: latest ? latest.timestamp.toISOString() : null,
  });
}

/** GET /api/sensor-data/history - date filtering + pagination. */
async function getHistory(req, res) {
  await connectDB();

  const { filter, page, pageSize } = parseHistoryQuery(req.query);
  if (!filter.deviceId) filter.deviceId = process.env.DEVICE_ID || 'ESP32-001';

  const [records, total] = await Promise.all([
    SensorReading.find(filter)
      .sort({ timestamp: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean()
      .exec(),
    SensorReading.countDocuments(filter).exec(),
  ]);

  return send(res, 200, {
    success: true,
    data: records,
    pagination: paginationMeta(page, pageSize, total),
  });
}

module.exports = { postReading, getLatest, getHistory };
