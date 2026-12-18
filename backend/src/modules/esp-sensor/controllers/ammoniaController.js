const AmmoniaReading = require('../models/AmmoniaReading');
const { send, parseHistoryQuery, paginationMeta } = require('../utils/http');
const { ammoniaStatus } = require('../utils/status');

const deviceId = () => process.env.DEVICE_ID || 'ESP32-001';

/** GET /api/ammonia/latest - null reading + Offline when the MQ-137 has never reported. */
async function getLatest(_req, res) {
  await connectDB();

  const latest = await AmmoniaReading.findOne({ deviceId: deviceId() })
    .sort({ timestamp: -1 })
    .lean()
    .exec();

  const status = ammoniaStatus(latest ? latest.timestamp : null);

  return send(res, 200, {
    success: true,
    data: latest
      ? {
          deviceId: latest.deviceId,
          ammonia: latest.ammonia,
          timestamp: latest.timestamp.toISOString(),
        }
      : null,
    reading: latest ? latest.ammonia : null,
    lastReadingAt: status.lastReadingAt,
    status: status.status,
    available: status.available,
    sensor: 'MQ-137',
  });
}

/** GET /api/ammonia/history - empty array until real readings exist. */
async function getHistory(req, res) {
  await connectDB();

  const { filter, page, pageSize } = parseHistoryQuery(req.query);
  if (!filter.deviceId) filter.deviceId = deviceId();

  const [records, total] = await Promise.all([
    AmmoniaReading.find(filter)
      .sort({ timestamp: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean()
      .exec(),
    AmmoniaReading.countDocuments(filter).exec(),
  ]);

  return send(res, 200, {
    success: true,
    data: records,
    pagination: paginationMeta(page, pageSize, total),
    status: ammoniaStatus(records.length ? records[0].timestamp : null).status,
  });
}

module.exports = { getLatest, getHistory };
