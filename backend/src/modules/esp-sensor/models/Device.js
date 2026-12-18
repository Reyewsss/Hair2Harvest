import mongoose from 'mongoose';

/**
 * Device connectivity is intentionally separate from individual sensor availability.
 * lastSeen is updated only after a validated, authenticated transmission is stored.
 */
const deviceSchema = new mongoose.Schema(
  {
    deviceId: { type: String, required: true, unique: true, trim: true },
    deviceName: {
      type: String,
      required: true,
      default: 'Hairc2Harvest Curing Bin',
    },
    deviceType: {
      type: String,
      default: 'NodeMCU ESP32-S',
      trim: true,
    },
    lastSeen: { type: Date, default: null },
    status: { type: String, enum: ['online', 'offline', 'unknown'], default: 'unknown' },
  },
  { timestamps: true, versionKey: false }
);

export default mongoose.models.Device || mongoose.model('Device', deviceSchema);
