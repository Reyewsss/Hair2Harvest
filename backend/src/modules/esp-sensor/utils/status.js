/**
 * All availability decisions are derived from real timestamps in the database.
 * Nothing is inferred from ESP32 connectivity for individual sensors.
 */

function envNumber(name, fallback) {
  const value = Number.parseInt(process.env[name], 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const THRESHOLDS = {
  device: envNumber('DEVICE_ONLINE_THRESHOLD_MS', 60000),
  npk: envNumber('NPK_ONLINE_THRESHOLD_MS', 120000),
  ammonia: envNumber('AMMONIA_ONLINE_THRESHOLD_MS', 30000),
};

function ageMs(timestamp, now = Date.now()) {
  if (!timestamp) return null;
  const time = new Date(timestamp).getTime();
  if (Number.isNaN(time)) return null;
  return Math.max(0, now - time);
}

/** Generic freshness check: waiting_for_data / online / stale. */
function freshness(timestamp, windowMs, now = Date.now()) {
  const age = ageMs(timestamp, now);
  if (age === null) return { status: 'waiting_for_data', ageMs: null };
  return { status: age <= windowMs ? 'online' : 'stale', ageMs };
}

/**
 * ESP32 is online only after a recent authenticated transmission.
 * With no transmission at all it is offline (not "waiting" - the device is registered).
 */
function deviceStatus(lastSeen, now = Date.now()) {
  const age = ageMs(lastSeen, now);
  if (age === null) {
    return { status: 'offline', lastSeen: null, ageMs: null };
  }
  return {
    status: age <= THRESHOLDS.device ? 'online' : 'offline',
    lastSeen: new Date(lastSeen).toISOString(),
    ageMs: age,
  };
}

function npkStatus(lastReadingAt, now = Date.now()) {
  const result = freshness(lastReadingAt, THRESHOLDS.npk, now);
  return {
    status: result.status,
    available: Boolean(lastReadingAt),
    lastReadingAt: lastReadingAt ? new Date(lastReadingAt).toISOString() : null,
    ageMs: result.ageMs,
  };
}

/** MQ-137 has its own, shorter 30 second window and never inherits ESP32 status. */
function ammoniaStatus(lastReadingAt, now = Date.now()) {
  const age = ageMs(lastReadingAt, now);
  return {
    status: age !== null && age <= THRESHOLDS.ammonia ? 'online' : 'offline',
    available: age !== null,
    lastReadingAt: lastReadingAt ? new Date(lastReadingAt).toISOString() : null,
    ageMs: age,
  };
}

module.exports = { THRESHOLDS, ageMs, freshness, deviceStatus, npkStatus, ammoniaStatus };
