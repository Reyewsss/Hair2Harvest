const Device = require('../models/Device');
const SensorReading = require('../models/SensorReading');
const AmmoniaReading = require('../models/AmmoniaReading');
const { send } = require('../utils/http');
const { THRESHOLDS, deviceStatus, npkStatus, ammoniaStatus } = require('../utils/status');

/** GET /api/device/status - every subsystem reported independently. */
async function getStatus(_req, res) {
  await connectDB();

  const configuredId = process.env.DEVICE_ID || 'ESP32-001';

  const [device, latestNpk, latestAmmonia] = await Promise.all([
    Device.findOne({ deviceId: configuredId }).lean().exec(),
    SensorReading.findOne({ deviceId: configuredId }).sort({ timestamp: -1 }).lean().exec(),
    AmmoniaReading.findOne({ deviceId: configuredId }).sort({ timestamp: -1 }).lean().exec(),
  ]);

  const esp32 = deviceStatus(device ? device.lastSeen : null);
  const npk = npkStatus(latestNpk ? latestNpk.timestamp : null);
  const ammonia = ammoniaStatus(latestAmmonia ? latestAmmonia.timestamp : null);

  return send(res, 200, {
    success: true,
    data: {
      deviceId: device ? device.deviceId : configuredId,
      deviceName: device ? device.deviceName : process.env.DEVICE_NAME || 'Hairc2Harvest Curing Bin',
      deviceType: device ? device.deviceType : process.env.DEVICE_TYPE || 'NodeMCU ESP32-S',
      registered: Boolean(device),
      createdAt: device ? device.createdAt : null,
      updatedAt: device ? device.updatedAt : null,
      esp32: {
        ...esp32,
        onlineThresholdMs: THRESHOLDS.device,
      },
      npk: {
        ...npk,
        sensor: '7-in-1 RS485 soil sensor',
        onlineThresholdMs: THRESHOLDS.npk,
      },
      ammonia: {
        ...ammonia,
        sensor: 'MQ-137',
        onlineThresholdMs: THRESHOLDS.ammonia,
        installed: ammonia.available,
      },
      api: { status: 'available' },
      communication: {
        protocol: 'HTTPS',
        endpoint: '/api/sensor-data',
        authHeader: 'x-api-key',
        // The API key value is never returned to the frontend.
        keyConfigured: Boolean(process.env.DEVICE_API_KEY),
      },
      thresholds: THRESHOLDS,
    },
  });
}

module.exports = { getStatus };
