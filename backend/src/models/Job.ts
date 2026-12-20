import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type {
  JobApplicationStatus,
  JobAvailability,
  JobEmploymentType,
  JobPriority,
  JobSource,
  JobWorkMode,
} from "@careerpilot/shared";

interface CounterDocument extends Document<string> {
  _id: string;
  seq: number;
}

const counterSchema = new Schema<CounterDocument>(
  {
    _id: { type: String, required: true },
    seq: { type: Number, required: true, default: 0 },
  },
  { collection: "counters", timestamps: false },
);

const CounterModel: Model<CounterDocument> =
  mongoose.models.Counter ?? mongoose.model<CounterDocument>("Counter", counterSchema);

export async function generateNextInternalJobId(): Promise<string> {
  const year = new Date().getUTCFullYear();
  const key = `job_${year}`;
  const updated = await CounterModel.findOneAndUpdate(
    { _id: key },
    { $inc: { seq: 1 } },
    { upsert: true, new: true },
  );
  const seq = updated?.seq ?? 1;
  return `JOB-${year}-${String(seq).padStart(4, "0")}`;
}

export interface JobDocument extends Document {
  userId: Types.ObjectId;
  internalJobId: string;
  companyId: Types.ObjectId | null;
  companyName: string;
  companyWebsite: string | null;
  companyCareersPage: string | null;
  companyLinkedinUrl: string | null;
  jobTitle: string;
  externalJobId: string | null;
  jobSource: JobSource;
  jobDescription: string;
  jobResponsibilities: string[];
  requiredSkills: string[];
  preferredSkills: string[];
  minExperienceYears: number | null;
  maxExperienceYears: number | null;
  requiredExperienceDisplay: string;
  requiredQualification: string;
  minSalary: number | null;
  maxSalary: number | null;
  salaryDisplay: string;
  salaryCurrency: string;
  jobLocation: string;
  workMode: JobWorkMode;
  employmentType: JobEmploymentType;
  openingsCount: number | null;
  jobPostingDate: string;
  applicationDeadline: string;
  originalJobUrl: string | null;
  directApplicationUrl: string | null;
  dedupFingerprint: string;
  jobAvailability: JobAvailability;
  priority: JobPriority;
  applicationStatus: JobApplicationStatus;
  dateDiscovered: Date;
  lastVerifiedAt: Date | null;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const jobSchema = new Schema<JobDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    internalJobId: { type: String, required: true, unique: true },
    companyId: { type: Schema.Types.ObjectId, default: null },
    companyName: { type: String, required: true, trim: true },
    companyWebsite: { type: String, default: null },
    companyCareersPage: { type: String, default: null },
    companyLinkedinUrl: { type: String, default: null },
    jobTitle: { type: String, required: true, trim: true },
    externalJobId: { type: String, default: null },
    jobSource: {
      type: String,
      enum: [
        "Greenhouse",
        "Lever",
        "CareerPage",
        "JobAlert",
        "ManualImport",
        "Naukri",
        "LinkedIn",
        "Instahyre",
        "WorkIndia",
        "GoogleJobs",
      ],
      required: true,
    },
    jobDescription: { type: String, default: "" },
    jobResponsibilities: { type: [String], default: [] },
    requiredSkills: { type: [String], default: [] },
    preferredSkills: { type: [String], default: [] },
    minExperienceYears: { type: Number, default: null },
    maxExperienceYears: { type: Number, default: null },
    requiredExperienceDisplay: { type: String, default: "Not Disclosed" },
    requiredQualification: { type: String, default: "Not Disclosed" },
    minSalary: { type: Number, default: null },
    maxSalary: { type: Number, default: null },
    salaryDisplay: { type: String, default: "Not Disclosed" },
    salaryCurrency: { type: String, default: "Not Disclosed" },
    jobLocation: { type: String, default: "Not Disclosed" },
    workMode: {
      type: String,
      enum: ["Remote", "Hybrid", "Onsite", "Not Disclosed"],
      default: "Not Disclosed",
    },
    employmentType: {
      type: String,
      enum: ["Full-time", "Contract", "Part-time", "Internship", "Not Disclosed"],
      default: "Not Disclosed",
    },
    openingsCount: { type: Number, default: null },
    jobPostingDate: { type: String, default: "Not Disclosed" },
    applicationDeadline: { type: String, default: "Not Disclosed" },
    originalJobUrl: { type: String, default: null },
    directApplicationUrl: { type: String, default: null },
    dedupFingerprint: { type: String, required: true },
    jobAvailability: {
      type: String,
      enum: ["Active", "Closed", "Expired", "Needs Verification"],
      default: "Needs Verification",
    },
    priority: {
      type: String,
      enum: ["High", "Medium", "Low"],
      default: "Medium",
    },
    applicationStatus: {
      type: String,
      enum: [
        "Discovered",
        "Analyzed",
        "Ready for Review",
        "Applied",
        "Interview Scheduled",
        "Rejected",
        "Offer Received",
        "Follow-up Pending",
        "Withdrawn",
      ],
      default: "Discovered",
    },
    dateDiscovered: { type: Date, required: true, default: Date.now },
    lastVerifiedAt: { type: Date, default: null },
    notes: { type: String, default: "" },
  },
  {
    collection: "jobs",
    timestamps: true,
  },
);

jobSchema.index(
  { userId: 1, originalJobUrl: 1 },
  {
    unique: true,
    partialFilterExpression: { originalJobUrl: { $type: "string" } },
  },
);
jobSchema.index({ userId: 1, dedupFingerprint: 1 }, { unique: true });
jobSchema.index(
  { userId: 1, jobSource: 1, externalJobId: 1 },
  {
    unique: true,
    partialFilterExpression: { externalJobId: { $type: "string" } },
  },
);
jobSchema.index({ userId: 1, applicationStatus: 1, dateDiscovered: -1 });

export const JobModel: Model<JobDocument> =
  mongoose.models.Job ?? mongoose.model<JobDocument>("Job", jobSchema);
