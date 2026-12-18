const { send } = require('../utils/http');

/** GET /api/health - reports actual backend, MongoDB and API state. */
async function getHealth(_req, res) {
  const mongo = await pingDB();
  const ok = mongo.connected;

  return send(res, ok ? 200 : 503, {
    success: ok,
    status: ok ? 'operational' : 'degraded',
    backend: 'ok',
    mongodb: ok ? 'connected' : 'disconnected',
    mongodbDetail: mongo.reason,
    api: 'available',
    databaseConfigured: hasUri(),
    environment: process.env.VERCEL ? 'vercel' : 'local',
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
}

module.exports = { getHealth };
