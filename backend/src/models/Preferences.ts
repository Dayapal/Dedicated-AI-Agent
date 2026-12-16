import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export interface PreferencesDocument extends Document {
  userId: Types.ObjectId;
  preferredRoles: string[];
  preferredIndustries: string[];
  preferredLocations: string[];
  workModes: Array<"Remote" | "Hybrid" | "Onsite">;
  relocationWilling: boolean;
  employmentTypes: Array<"Full-time" | "Contract" | "Part-time" | "Internship">;
  preferredCompanies: string[];
  excludedCompanies: string[];
  minimumMatchingScore: number;
  maxJobsDaily: number;
  matchingWeights: {
    skills: number;
    experience: number;
    location: number;
    role: number;
    salary: number;
  };
  permissions: {
    readAnalyze: boolean;
    prepareApplication: boolean;
    fillForm: boolean;
    submitApplication: boolean;
    createGmailDraft: boolean;
    createWhatsappDraft: boolean;
    syncSheets: boolean;
    runScheduledSearch: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

const preferencesSchema = new Schema<PreferencesDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    preferredRoles: { type: [String], default: [] },
    preferredIndustries: { type: [String], default: [] },
    preferredLocations: { type: [String], default: [] },
    workModes: {
      type: [String],
      enum: ["Remote", "Hybrid", "Onsite"],
      default: ["Remote", "Hybrid"],
    },
    relocationWilling: { type: Boolean, default: false },
    employmentTypes: {
      type: [String],
      enum: ["Full-time", "Contract", "Part-time", "Internship"],
      default: ["Full-time"],
    },
    preferredCompanies: { type: [String], default: [] },
    excludedCompanies: { type: [String], default: [] },
    minimumMatchingScore: { type: Number, default: 65, min: 0, max: 100 },
    maxJobsDaily: { type: Number, default: 25, min: 1, max: 200 },
    matchingWeights: {
      skills: { type: Number, default: 40 },
      experience: { type: Number, default: 25 },
      location: { type: Number, default: 15 },
      role: { type: Number, default: 10 },
      salary: { type: Number, default: 10 },
    },
    permissions: {
      readAnalyze: { type: Boolean, default: true },
      prepareApplication: { type: Boolean, default: true },
      fillForm: { type: Boolean, default: false },
      submitApplication: { type: Boolean, default: false },
      createGmailDraft: { type: Boolean, default: true },
      createWhatsappDraft: { type: Boolean, default: true },
      syncSheets: { type: Boolean, default: true },
      runScheduledSearch: { type: Boolean, default: false },
    },
  },
  {
    collection: "preferences",
    timestamps: true,
  },
);

export const PreferencesModel: Model<PreferencesDocument> =
  mongoose.models.Preferences ??
  mongoose.model<PreferencesDocument>("Preferences", preferencesSchema);
