import crypto from "node:crypto";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const ISSUER = "Hair2Harvest";
const PERIOD_SECONDS = 30;

const encryptionKey = () =>
  Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(process.env.OTP_SECRET, "utf8"),
      Buffer.alloc(0),
      Buffer.from("hair2harvest-authenticator-secret"),
      32,
    ),
  );

const encodeBase32 = (value) => {
  let bits = 0;
  let accumulator = 0;
  let output = "";
  for (const byte of value) {
    accumulator = (accumulator << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32[(accumulator >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32[(accumulator << (5 - bits)) & 31];
  return output;
};

const decodeBase32 = (value) => {
  let bits = 0;
  let accumulator = 0;
  const output = [];
  for (const character of value.toUpperCase().replace(/=+$/, "")) {
    const digit = BASE32.indexOf(character);
    if (digit < 0) throw new Error("Invalid authenticator secret.");
    accumulator = (accumulator << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      output.push((accumulator >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
};

export const generateAuthenticatorSecret = () =>
  encodeBase32(crypto.randomBytes(20));

export const encryptAuthenticatorSecret = (secret) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);
  return [iv, cipher.getAuthTag(), ciphertext]
    .map((part) => part.toString("base64url"))
    .join(".");
};

export const decryptAuthenticatorSecret = (encrypted) => {
  const [encodedIv, encodedTag, encodedCiphertext] = String(encrypted).split(".");
  if (!encodedIv || !encodedTag || !encodedCiphertext) {
    throw new Error("Invalid encrypted authenticator secret.");
  }
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(encodedIv, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encodedCiphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8");
};

const codeAtStep = (secret, step) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = crypto
    .createHmac("sha1", decodeBase32(secret))
    .update(counter)
    .digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
};

export const matchingAuthenticatorStep = (
  secret,
  submittedCode,
  now = Date.now(),
) => {
  if (!/^\d{6}$/.test(String(submittedCode ?? ""))) return null;
  const currentStep = Math.floor(now / 1000 / PERIOD_SECONDS);
  const candidateSteps = [currentStep, currentStep - 1, currentStep + 1].filter(
    (step) => step >= 0,
  );
  for (const step of candidateSteps) {
    const expected = Buffer.from(codeAtStep(secret, step));
    const actual = Buffer.from(String(submittedCode));
    if (
      expected.length === actual.length &&
      crypto.timingSafeEqual(expected, actual)
    ) {
      return step;
    }
  }
  return null;
};

export const authenticatorUri = (secret, email) => {
  const label = encodeURIComponent(`${ISSUER}:${email}`);
  const query = new URLSearchParams({
    secret,
    issuer: ISSUER,
    algorithm: "SHA1",
    digits: "6",
    period: String(PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
};
