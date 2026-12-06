// Sign-in must not reveal which emails have accounts. So an email with no account is counted and
// locked just like a real one. Only a keyed hash of the typed email is kept, for a day.
import crypto from "node:crypto";
import mongoose from "mongoose";

const KEEP_MS = 24 * 3_600_000;

const schema = new mongoose.Schema(
  {
    _id: String, // hash of the email
    failedAttempts: { type: Number, default: 0 },
    lockUntil: Date,
    expiresAt: { type: Date, expires: 0 }, // the database removes the record at this time
  },
  { versionKey: false },
);

export const UnknownAttempt = mongoose.models.UnknownAttempt || mongoose.model("UnknownAttempt", schema);

const keyOf = (email) => crypto.createHmac("sha256", process.env.OTP_SECRET).update(`unknown:${email}`).digest("hex");

/** When this email's lock ends, if it has one. */
export const unknownLockUntil = async (email) => (await UnknownAttempt.findById(keyOf(email)).lean())?.lockUntil;

/** Counts a failure and returns the total since the last lockout. */
export async function countUnknownFailure(email) {
  const record = await UnknownAttempt.findByIdAndUpdate(
    keyOf(email),
    { $inc: { failedAttempts: 1 }, $set: { expiresAt: new Date(Date.now() + KEEP_MS) } },
    { new: true, upsert: true },
  ).lean();
  return record.failedAttempts;
}

export const lockUnknown = (email, lockUntil) =>
  UnknownAttempt.updateOne({ _id: keyOf(email) }, { $set: { failedAttempts: 0, lockUntil } });
