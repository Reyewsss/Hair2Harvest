import dns from "node:dns/promises";

// A practical email check: a real-looking local part, a dotted domain made of valid labels
// (no "..", no leading/trailing "-"), and a letters-only top-level domain of 2+ characters.
// It rejects things the loose /x@y.z/ pattern let through, like "a@b.c", "a@b..com" or "a b@c.com".
const STRICT_EMAIL =
  /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;

export function isValidEmailFormat(email) {
  const value = String(email ?? "");
  const [local = ""] = value.split("@");
  return value.length <= 254 && local.length <= 64 && STRICT_EMAIL.test(value);
}

const withTimeout = (promise, ms) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error("timeout"), { code: "ETIMEOUT" })), ms))]);

/**
 * True when the address's domain can receive mail (it has MX records, or falls back to an A
 * record as mail standards allow). Only a definite "this domain doesn't exist / takes no mail"
 * answer returns false; a slow or failing DNS lookup lets the address through so a network
 * hiccup never blocks a real person. This can't prove the mailbox itself exists.
 */
export async function emailDomainAcceptsMail(email) {
  const domain = String(email).split("@")[1]?.toLowerCase();
  if (!domain) return false;
  try {
    const mx = await withTimeout(dns.resolveMx(domain), 4000);
    if (mx.length) return mx.some((r) => r.exchange && r.exchange !== "."); // "." is a "no mail" MX
  } catch (error) {
    if (error.code !== "ENOTFOUND" && error.code !== "ENODATA") return true; // can't tell: allow
  }
  try {
    const a = await withTimeout(dns.resolve4(domain), 4000);
    return a.length > 0;
  } catch (error) {
    return error.code !== "ENOTFOUND" && error.code !== "ENODATA";
  }
}

/** Returns an error message, or null when the address is fine. */
export async function checkEmail(email) {
  if (!isValidEmailFormat(email)) return "Enter a valid email address.";
  if (!(await emailDomainAcceptsMail(email))) {
    return "That email's domain can't receive mail. Check the spelling after the @.";
  }
  return null;
}
