import mongoose from "mongoose";

const compostBatchSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 60 },
    startedAt: { type: Date, required: true, default: Date.now },
    endedAt: { type: Date, default: null },
    active: { type: Boolean, required: true, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true, versionKey: false },
);

compostBatchSchema.index({ startedAt: -1 });
compostBatchSchema.index(
  { active: 1 },
  { unique: true, partialFilterExpression: { active: true } },
);

export default mongoose.models.CompostBatch || mongoose.model("CompostBatch", compostBatchSchema);
