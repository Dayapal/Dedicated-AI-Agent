import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type { CategorizedSkills } from "@careerpilot/shared";

export interface CandidateProfileDocument extends Document {
  userId: Types.ObjectId;
  fullName: string;
  email: string;
  mobileNumber: string;
  currentLocation: string;
  totalProfessionalExperienceYears: number;
  skills: CategorizedSkills;
  currentCtc: {
    amount: number | null;
    currency: string;
    display: string;
  };
  expectedCtc: {
    amount: number | null;
    currency: string;
    display: string;
  };
  noticePeriodDays: number;
  availability: string;
  portfolioUrl: string;
  linkedinUrl: string;
  githubUrl: string;
  workAuthorization: string;
  verifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const skillsSubSchema = new Schema<CategorizedSkills>(
  {
    frontend: { type: [String], default: [] },
    backend: { type: [String], default: [] },
    database: { type: [String], default: [] },
    deployment: { type: [String], default: [] },
    other: { type: [String], default: [] },
  },
  { _id: false },
);

const ctcSubSchema = new Schema(
  {
    amount: { type: Number, default: null },
    currency: { type: String, default: "INR" },
    display: { type: String, default: "Not Disclosed" },
  },
  { _id: false },
);

const candidateProfileSchema = new Schema<CandidateProfileDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    mobileNumber: { type: String, default: "", trim: true },
    currentLocation: { type: String, default: "", trim: true },
    totalProfessionalExperienceYears: { type: Number, default: 0, min: 0 },
    skills: { type: skillsSubSchema, default: () => ({}) },
    currentCtc: { type: ctcSubSchema, default: () => ({}) },
    expectedCtc: { type: ctcSubSchema, default: () => ({}) },
    noticePeriodDays: { type: Number, default: 0, min: 0 },
    availability: { type: String, default: "Immediate", trim: true },
    portfolioUrl: { type: String, default: "", trim: true },
    linkedinUrl: { type: String, default: "", trim: true },
    githubUrl: { type: String, default: "", trim: true },
    workAuthorization: { type: String, default: "", trim: true },
    verifiedAt: { type: Date, default: null },
  },
  {
    collection: "candidateProfiles",
    timestamps: true,
  },
);

export const CandidateProfileModel: Model<CandidateProfileDocument> =
  mongoose.models.CandidateProfile ??
  mongoose.model<CandidateProfileDocument>("CandidateProfile", candidateProfileSchema);
