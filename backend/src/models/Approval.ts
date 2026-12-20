import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type { ApprovalActionType, ApprovalStatus } from "@careerpilot/shared";

export interface ApprovalDocument extends Document {
  userId: Types.ObjectId;
  actionType: ApprovalActionType;
  targetEntityType: string;
  targetEntityId: string;
  status: ApprovalStatus;
  requestedAt: Date;
  decidedAt: Date | null;
  decisionNotes: string;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const approvalSchema = new Schema<ApprovalDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    actionType: {
      type: String,
      enum: [
        "SubmitApplication",
        "UploadResume",
        "CreateSpreadsheet",
        "BrowserManualLogin",
        "ResolveSyncConflict",
      ],
      required: true,
    },
    targetEntityType: { type: String, required: true },
    targetEntityId: { type: String, required: true },
    status: {
      type: String,
      enum: ["Pending", "Approved", "Rejected", "Expired"],
      default: "Pending",
    },
    requestedAt: { type: Date, required: true, default: Date.now },
    decidedAt: { type: Date, default: null },
    decisionNotes: { type: String, default: "" },
    expiresAt: { type: Date, default: null },
  },
  {
    collection: "approvals",
    timestamps: true,
  },
);

approvalSchema.index({ status: 1, requestedAt: -1 });
approvalSchema.index({ userId: 1, targetEntityType: 1, targetEntityId: 1 });

export const ApprovalModel: Model<ApprovalDocument> =
  mongoose.models.Approval ?? mongoose.model<ApprovalDocument>("Approval", approvalSchema);
