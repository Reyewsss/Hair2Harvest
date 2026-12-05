import { apiLimiter, authIpLimiter, authLimiter, forgotIpLimiter, upstashConfigured } from "../config/upstash.js";

if (!upstashConfigured) {
  console.warn("Upstash is not configured: rate limits are counted in memory only. Set UPSTASH_* before deploying.");
}

const build = (limiter, keyOf) => async (req, res, next) => {
  const { success } = await limiter.limit(keyOf(req));
  if (!success) return res.status(429).json({ message: "Too many requests. Please wait a minute and try again." });
  next();
};

export const rateLimit = build(apiLimiter, (req) => req.ip);

// Two checks: per IP (so one attacker can't try many emails), then per IP + email
// (so one account can't be hammered).
export const authRateLimit = [
  build(authIpLimiter, (req) => req.ip),
  build(authLimiter, (req) => `${req.ip}:${String(req.body?.email ?? "").toLowerCase()}`),
];

export const forgotRateLimit = build(forgotIpLimiter, (req) => req.ip);

export { upstashConfigured };
