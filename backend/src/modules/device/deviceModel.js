import mongoose from "mongoose";

const deviceSchema = new mongoose.Schema(
  {
    deviceId: { type: String, required: true, unique: true, trim: true },
    lastSeen: { type: Date, required: true },
  },
  { versionKey: false },
);

export const Device = mongoose.models.Device || mongoose.model("Device", deviceSchema);
