import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type {
  MandatoryCheck,
  MatchClassification,
  MatchComponentDetail,
  RelevantProjectMatch,
  ScoreBreakdown,
} from "@careerpilot/shared";
import { INTERNAL_MATCH_SCORE_DISCLAIMER } from "@careerpilot/shared";

export interface JobMatchDocument extends Document {
  userId: Types.ObjectId;
  jobId: Types.ObjectId;
  internalJobId: string;
  resumeId: Types.ObjectId;
  resumeVersionLabel: string;
  overallScore: number | null;
  classification: MatchClassification;
  weightsUsed: {
    skills: number;
    experience: number;
    location: number;
    role: number;
    salary: number;
  };
  scoreBreakdown: ScoreBreakdown;
  componentDetails: MatchComponentDetail[];
  matchedSkills: string[];
  missingSkills: string[];
  relevantProjects: RelevantProjectMatch[];
  mandatoryChecks: MandatoryCheck[];
  experienceGaps: string[];
  salaryConcerns: string[];
  eligibilityConcerns: string[];
  profileStrengths: string[];
  reasonsToApply: string[];
  reasonsToSkip: string[];
  neutralUnknownFields: string[];
  evaluationMode: "deterministic" | "deterministic+ai";
  disclaimer: typeof INTERNAL_MATCH_SCORE_DISCLAIMER;
  evaluatedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const componentDetailSubSchema = new Schema<MatchComponentDetail>(
  {
    key: {
      type: String,
      enum: ["skills", "experience", "location", "role", "salary"],
      required: true,
    },
    label: { type: String, required: true },
    weight: { type: Number, required: true },
    score: { type: Number, default: null },
    status: {
      type: String,
      enum: ["scored", "neutral_unknown", "failed_mandatory"],
      required: true,
    },
    reason: { type: String, required: true },
  },
  { _id: false },
);

const mandatoryCheckSubSchema = new Schema<MandatoryCheck>(
  {
    criterion: { type: String, required: true },
    status: { type: String, enum: ["passed", "failed", "unknown"], required: true },
    detail: { type: String, required: true },
  },
  { _id: false },
);

const relevantProjectSubSchema = new Schema<RelevantProjectMatch>(
  {
    name: { type: String, required: true },
    matchedSkills: { type: [String], default: [] },
    reason: { type: String, required: true },
  },
  { _id: false },
);

const jobMatchSchema = new Schema<JobMatchDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    jobId: { type: Schema.Types.ObjectId, ref: "Job", required: true },
    internalJobId: { type: String, required: true },
    resumeId: { type: Schema.Types.ObjectId, ref: "Resume", required: true },
    resumeVersionLabel: { type: String, required: true },
    overallScore: { type: Number, min: 0, max: 100, default: null },
    classification: {
      type: String,
      enum: [
        "Strong Match",
        "Moderate Match",
        "Low Match",
        "Needs More Information",
        "Mandatory Requirement Not Met",
      ],
      required: true,
    },
    weightsUsed: {
      skills: { type: Number, required: true },
      experience: { type: Number, required: true },
      location: { type: Number, required: true },
      role: { type: Number, required: true },
      salary: { type: Number, required: true },
    },
    scoreBreakdown: {
      skills: { type: Number, default: null },
      experience: { type: Number, default: null },
      location: { type: Number, default: null },
      role: { type: Number, default: null },
      salary: { type: Number, default: null },
    },
    componentDetails: { type: [componentDetailSubSchema], default: [] },
    matchedSkills: { type: [String], default: [] },
    missingSkills: { type: [String], default: [] },
    relevantProjects: { type: [relevantProjectSubSchema], default: [] },
    mandatoryChecks: { type: [mandatoryCheckSubSchema], default: [] },
    experienceGaps: { type: [String], default: [] },
    salaryConcerns: { type: [String], default: [] },
    eligibilityConcerns: { type: [String], default: [] },
    profileStrengths: { type: [String], default: [] },
    reasonsToApply: { type: [String], default: [] },
    reasonsToSkip: { type: [String], default: [] },
    neutralUnknownFields: { type: [String], default: [] },
    evaluationMode: {
      type: String,
      enum: ["deterministic", "deterministic+ai"],
      default: "deterministic",
    },
    disclaimer: {
      type: String,
      default: INTERNAL_MATCH_SCORE_DISCLAIMER,
    },
    evaluatedAt: { type: Date, required: true, default: Date.now },
  },
  {
    collection: "jobMatches",
    timestamps: true,
  },
);

jobMatchSchema.index({ userId: 1, jobId: 1, resumeId: 1 }, { unique: true });
jobMatchSchema.index({ userId: 1, overallScore: -1 });
jobMatchSchema.index({ userId: 1, evaluatedAt: -1 });

export const JobMatchModel: Model<JobMatchDocument> =
  mongoose.models.JobMatch ?? mongoose.model<JobMatchDocument>("JobMatch", jobMatchSchema);
