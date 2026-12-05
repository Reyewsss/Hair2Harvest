import { Redis } from "@upstash/redis";
import { Ratelimit } from "@upstash/ratelimit";
import { current } from "../modules/security/securitySettings.js";

export const upstashConfigured = Boolean(
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN,
);

const redis = upstashConfigured ? Redis.fromEnv() : null;

/**
 * Counts in this server's memory. Used when Upstash is missing or unreachable, so limits never
 * switch off. Weaker than Upstash: each server instance counts alone and a restart resets it.
 */
function memoryLimiter(requests, windowMs) {
  const hits = new Map(); // key -> times of recent requests
  return (key) => {
    const now = Date.now();
    if (hits.size > 10_000) {
      for (const [k, times] of hits) if (now - times[times.length - 1] >= windowMs) hits.delete(k);
    }
    const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    const success = recent.length < requests;
    if (success) recent.push(now);
    hits.set(key, recent);
    return { success };
  };
}

const create = (requests, prefix) => {
  const memory = memoryLimiter(requests, 60_000);
  const shared = redis && new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(requests, "1 m"), prefix });
  return {
    async limit(key) {
      if (!shared) return memory(key);
      try {
        const result = await shared.limit(key);
        // On a slow connection the library lets the request through; count it here instead.
        return result.reason === "timeout" ? memory(key) : result;
      } catch (error) {
        console.error("Upstash rate limiter error:", error.message);
        return memory(key);
      }
    },
  };
};

/** A limit an administrator can change. One limiter is kept per value, so counts survive requests. */
const adjustable = (read, prefix) => {
  const built = new Map();
  return {
    limit(key) {
      const requests = read();
      if (!built.has(requests)) built.set(requests, create(requests, prefix));
      return built.get(requests).limit(key);
    },
  };
};

// All limits are per minute.
export const apiLimiter = create(100, "h2h:api"); // general API traffic, per IP
export const authLimiter = create(8, "h2h:auth"); // sign-in and reset routes, per IP + email
export const authIpLimiter = create(20, "h2h:auth-ip"); // same routes, per IP across all emails
// Forgot password shows whether an email is accepted, so its limit is set on the Security page.
export const forgotIpLimiter = adjustable(() => current().forgotPasswordPerMinute, "h2h:forgot-ip");
