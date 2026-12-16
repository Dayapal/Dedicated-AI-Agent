import mongoose, { Schema, type Document, type Model } from "mongoose";

export interface UserDocument extends Document {
  email: string;
  passwordHash: string;
  fullName: string;
  role: "owner";
  isActive: boolean;
  emergencyStopActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDocument>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, default: "" },
    fullName: { type: String, required: true, trim: true },
    role: { type: String, enum: ["owner"], default: "owner" },
    isActive: { type: Boolean, default: true },
    emergencyStopActive: { type: Boolean, default: false },
    lastLoginAt: { type: Date, default: null },
  },
  {
    collection: "users",
    timestamps: true,
  },
);

export const UserModel: Model<UserDocument> =
  mongoose.models.User ?? mongoose.model<UserDocument>("User", userSchema);

/**
 * Ensures the single local workspace owner exists in MongoDB.
 * Single-user login hardening can later set passwordHash on this owner record.
 */
export async function getOrCreateLocalOwner(): Promise<UserDocument> {
  const existing = await UserModel.findOne({ role: "owner" });
  if (existing) {
    return existing;
  }

  return UserModel.create({
    email: "owner@careerpilot.local",
    fullName: "CareerPilot Owner",
    role: "owner",
    isActive: true,
    emergencyStopActive: false,
  });
}
