import mongoose from 'mongoose';

/**
 * MQ-137 readings are stored in their own collection.
 * A missing ammonia field NEVER creates a document here (no null / zero placeholders).
 */
const ammoniaReadingSchema = new mongoose.Schema(
  {
    deviceId: { type: String, required: true, trim: true },
    ammonia: { type: Number, required: true, min: 0, max: 10000 },
    compostBatchId: { type: mongoose.Schema.Types.ObjectId, ref: 'CompostBatch', default: null },
    timestamp: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false }
);

ammoniaReadingSchema.index({ deviceId: 1, timestamp: -1 });
ammoniaReadingSchema.index({ compostBatchId: 1, timestamp: -1 });

export default mongoose.models.AmmoniaReading || mongoose.model('AmmoniaReading', ammoniaReadingSchema);
