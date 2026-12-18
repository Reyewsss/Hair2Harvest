/**
 * Small response/body helpers shared by every Vercel handler and the local Express server.
 * They work with both the Vercel Node request object and an Express request object.
 */

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function applyCors(req, res) {
  const origin = process.env.CORS_ORIGIN || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-api-key');
  res.setHeader('Vary', 'Origin');
}

function send(res, status, payload) {
  applyCors(res.req || {}, res);
  res.status(status).json(payload);
}

function sendError(res, status, message, extra = {}) {
  return send(res, status, { success: false, message, ...extra });
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 64000) {
        reject(new ApiError(413, 'Request body is too large.'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}

/** Accepts an already-parsed body (Vercel / express.json) or a raw JSON stream. */
async function getJsonBody(req) {
  let raw;

  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }

  if (typeof req.body === 'string') {
    raw = req.body;
  } else if (Buffer.isBuffer(req.body)) {
    raw = req.body.toString('utf8');
  } else {
    raw = await readRawBody(req);
  }

  if (!raw || !raw.trim()) {
    throw new ApiError(400, 'A JSON request body is required.');
  }

  try {
    return JSON.parse(raw);
  } catch (_error) {
    throw new ApiError(400, 'Invalid JSON in request body.');
  }
}

/** Wraps every handler so errors, CORS and preflight requests behave consistently. */
function createHandler(handler) {
  return async function vercelHandler(req, res) {
    applyCors(req, res);

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }

    try {
      await handler(req, res);
    } catch (error) {
      const isExpected = error instanceof ApiError;
      const status = isExpected ? error.status : error.status === 400 ? 400 : 500;
      const message = isExpected
        ? error.message
        : status === 400
          ? error.message
          : 'Internal server error.';

      if (!isExpected || status >= 500) {
        console.error('[Hairc2Harvest API]', error);
      }

      return send(res, status, {
        success: false,
        message,
        ...(process.env.NODE_ENV === 'development' && !isExpected
          ? { detail: error.message }
          : {}),
      });
    }
  };
}

function requireMethod(req, ...allowed) {
  if (!allowed.includes(req.method)) {
    throw new ApiError(405, `Method ${req.method} is not allowed. Use ${allowed.join(', ')}.`);
  }
}

/** Parses and validates history query parameters. */
function parseHistoryQuery(query = {}) {
  const page = Number.parseInt(query.page, 10);
  const pageSize = Number.parseInt(query.pageSize || query.limit, 10);

  const safePage = Number.isInteger(page) && page > 0 ? page : 1;
  const safePageSize = Number.isInteger(pageSize) && pageSize > 0 ? Math.min(pageSize, 500) : 50;

  let startDate = null;
  let endDate = null;

  if (query.startDate) {
    startDate = new Date(query.startDate);
    if (Number.isNaN(startDate.getTime())) {
      throw new ApiError(400, 'startDate must be a valid ISO date.');
    }
  }

  if (query.endDate) {
    endDate = new Date(query.endDate);
    if (Number.isNaN(endDate.getTime())) {
      throw new ApiError(400, 'endDate must be a valid ISO date.');
    }
  }

  if (startDate && endDate && startDate > endDate) {
    throw new ApiError(400, 'startDate must be before endDate.');
  }

  const filter = {};
  if (query.deviceId) filter.deviceId = String(query.deviceId);
  if (startDate || endDate) {
    filter.timestamp = {};
    if (startDate) filter.timestamp.$gte = startDate;
    if (endDate) filter.timestamp.$lte = endDate;
  }

  return { filter, page: safePage, pageSize: safePageSize };
}

function paginationMeta(page, pageSize, total) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return {
    page,
    pageSize,
    total,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1,
  };
}

module.exports = {
  ApiError,
  applyCors,
  send,
  sendError,
  getJsonBody,
  createHandler,
  requireMethod,
  parseHistoryQuery,
  paginationMeta,
};
