const crypto = require('crypto');
const { ApiError } = require('../utils/http');

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

/**
 * ESP32 must send the configured key in the `x-api-key` header.
 * The key itself is only ever read from server environment variables.
 */
function assertApiKey(req) {
  const expected = process.env.DEVICE_API_KEY;

  if (!expected || !expected.trim()) {
    throw new ApiError(500, 'DEVICE_API_KEY is not configured on the server.');
  }

  const provided = req.headers && (req.headers['x-api-key'] || req.headers['X-Api-Key']);
  if (!provided || !safeEqual(provided, expected.trim())) {
    throw new ApiError(401, 'Unauthorized: invalid or missing device API key.');
  }

  return true;
}

module.exports = { assertApiKey, safeEqual };
