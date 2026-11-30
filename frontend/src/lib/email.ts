// A practical email check: a real-looking local part, a dotted domain made of valid labels
// (no "..", no leading/trailing "-"), and a letters-only top-level domain of 2+ characters.
// Mirrors backend/src/modules/auth/utils/emailCheck.js. The server also confirms the domain can receive mail.
const STRICT_EMAIL =
  /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;

export function isValidEmail(email: string): boolean {
  const value = email.trim();
  const local = value.split("@")[0] ?? "";
  return value.length <= 254 && local.length <= 64 && STRICT_EMAIL.test(value);
}
