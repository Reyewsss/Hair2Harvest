import mongoose from "mongoose";

const schema = new mongoose.Schema(
  {
    targetId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    confirmations: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  },
  { timestamps: true },
);

export const SuperAdminDeactivationRequest =
  mongoose.models.SuperAdminDeactivationRequest ||
  mongoose.model("SuperAdminDeactivationRequest", schema);