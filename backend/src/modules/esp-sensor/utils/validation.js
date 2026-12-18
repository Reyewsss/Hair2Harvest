const { ApiError } = require('./http');

const REQUIRED_FIELDS = [
  'temperature',
  'moisture',
  'ec',
  'ph',
  'nitrogen',
  'phosphorus',
  'potassium',
];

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

const DEVICE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/;

/**
 * Validates one ESP32 transmission.
 * - Seven NPK fields are mandatory numeric values.
 * - `ammonia` is optional. Missing/null/empty never becomes zero.
 * - Timestamps are deliberately NOT read from the device.
 */
function validateSensorPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'Request body must be a JSON object.');
  }

  const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
  if (!DEVICE_ID_PATTERN.test(deviceId)) {
    throw new ApiError(400, 'deviceId is missing or invalid.');
  }

  const expectedDeviceId = (process.env.DEVICE_ID || 'ESP32-001').trim();
  if (deviceId !== expectedDeviceId) {
    throw new ApiError(403, `Unknown deviceId. Expected ${expectedDeviceId}.`);
  }

  const reading = {};

  for (const field of REQUIRED_FIELDS) {
    const value = body[field];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new ApiError(400, `${field} must be a finite number.`);
    }

    const [min, max] = RANGES[field];
    if (value < min || value > max) {
      throw new ApiError(400, `${field} is outside the accepted range (${min} to ${max}).`);
    }

    reading[field] = value;
  }

  let ammonia = null;
  const rawAmmonia = body.ammonia;

  const hasAmmonia =
    rawAmmonia !== undefined &&
    rawAmmonia !== null &&
    rawAmmonia !== '' &&
    !(typeof rawAmmonia === 'string' && rawAmmonia.trim() === '');

  if (hasAmmonia) {
    if (typeof rawAmmonia !== 'number' || !Number.isFinite(rawAmmonia)) {
      throw new ApiError(400, 'ammonia must be a finite number when provided.');
    }
    if (rawAmmonia < RANGES.ammonia[0] || rawAmmonia > RANGES.ammonia[1]) {
      throw new ApiError(
        400,
        `ammonia is outside the accepted range (${RANGES.ammonia[0]} to ${RANGES.ammonia[1]}).`
      );
    }
    ammonia = rawAmmonia;
  }

  return { deviceId, reading, ammonia };
}

module.exports = { validateSensorPayload, REQUIRED_FIELDS, RANGES };
