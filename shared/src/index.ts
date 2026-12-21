import { z } from "zod";

export const apiErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  details: z.array(z.unknown()).optional(),
});

export type ApiErrorPayload = z.infer<typeof apiErrorSchema>;

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiErrorResponse {
  success: false;
  error: ApiErrorPayload;
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

export const serviceStatusSchema = z.enum(["connected", "disconnected", "not_configured"]);
export type ServiceStatus = z.infer<typeof serviceStatusSchema>;

export const healthResponseDataSchema = z.object({
  service: z.literal("careerpilot-backend"),
  status: z.enum(["ok", "degraded"]),
  phase: z.number().int().min(1).max(16),
  timestamp: z.string(),
  uptimeSeconds: z.number(),
  environment: z.string(),
  database: z.object({
    status: serviceStatusSchema,
    name: z.string().nullable(),
  }),
  integrations: z.object({
    gemini: serviceStatusSchema,
    googleOAuth: serviceStatusSchema,
    redis: serviceStatusSchema,
  }),
});

export type HealthResponseData = z.infer<typeof healthResponseDataSchema>;

export const moduleReadinessSchema = z.object({
  id: z.string(),
  title: z.string(),
  path: z.string(),
  targetPhase: z.number().int().min(1).max(16),
  status: z.enum(["active", "planned"]),
  summary: z.string(),
});

export type ModuleReadiness = z.infer<typeof moduleReadinessSchema>;

export const systemOverviewSchema = z.object({
  currentPhase: z.number().int(),
  operatingMode: z.literal("Review Mode"),
  emergencyStopSupported: z.boolean(),
  emergencyStopActive: z.boolean().optional(),
  modules: z.array(moduleReadinessSchema),
});

export type SystemOverviewData = z.infer<typeof systemOverviewSchema>;

// --- Phase 2: Resume Intelligence, Candidate Profile & Preferences ---

export const categorizedSkillsSchema = z.object({
  languages: z.array(z.string()).optional(),
  frontend: z.array(z.string()).default([]),
  backend: z.array(z.string()).default([]),
  database: z.array(z.string()).default([]),
  tools: z.array(z.string()).optional(),
  security: z.array(z.string()).optional(),
  deployment: z.array(z.string()).default([]),
  other: z.array(z.string()).default([]),
});

export type CategorizedSkills = z.infer<typeof categorizedSkillsSchema>;

export const professionalExperienceItemSchema = z.object({
  company: z.string().default(""),
  role: z.string().default(""),
  location: z.string().default(""),
  startDate: z.string().default(""),
  endDate: z.string().default(""),
  isCurrent: z.boolean().default(false),
  highlights: z.array(z.string()).default([]),
  evidenceExcerpt: z.string().optional(),
  dateAmbiguous: z.boolean().optional(),
});

export const projectItemSchema = z.object({
  name: z.string().default(""),
  roleOrContext: z.string().default(""),
  description: z.string().optional(),
  technologies: z.array(z.string()).default([]),
  highlights: z.array(z.string()).default([]),
  url: z.string().default(""),
  evidenceExcerpt: z.string().optional(),
});

export const qualificationItemSchema = z.object({
  title: z.string().default(""),
  institution: z.string().default(""),
  year: z.string().default(""),
  type: z.enum(["qualification", "certification"]).default("qualification"),
  evidenceExcerpt: z.string().optional(),
});

export const resumeStructuredDataSchema = z.object({
  personalDetails: z.object({
    fullName: z.string().default(""),
    email: z.string().default(""),
    phone: z.string().default(""),
    location: z.string().default(""),
    headline: z.string().default(""),
    summary: z.string().optional(),
  }),
  skillsByCategory: categorizedSkillsSchema,
  professionalExperience: z.array(professionalExperienceItemSchema).default([]),
  projectsAndAchievements: z.array(projectItemSchema).default([]),
  qualificationsAndCertifications: z.array(qualificationItemSchema).default([]),
  links: z.object({
    portfolioUrl: z.string().default(""),
    linkedinUrl: z.string().default(""),
    githubUrl: z.string().default(""),
    otherUrls: z.array(z.string()).default([]),
  }),
});

export type ResumeStructuredData = z.infer<typeof resumeStructuredDataSchema>;

// --- Phase 3: AI Integration & Structured Proposal Review ---

export const aiErrorCategorySchema = z.enum([
  "AI_DISABLED",
  "MISSING_API_KEY",
  "INVALID_CREDENTIALS",
  "UNSUPPORTED_MODEL",
  "RATE_LIMIT",
  "QUOTA_EXHAUSTED",
  "TIMEOUT",
  "NETWORK_ERROR",
  "EMPTY_RESPONSE",
  "TRUNCATED_RESPONSE",
  "MALFORMED_JSON",
  "SCHEMA_VALIDATION_FAILED",
  "PROVIDER_ERROR",
  "INPUT_TOO_LARGE",
  "EMPTY_RESUME_TEXT",
]);

export type AiErrorCategory = z.infer<typeof aiErrorCategorySchema>;

export const aiTokenUsageSchema = z.object({
  inputTokens: z.number().int().min(0).nullable(),
  outputTokens: z.number().int().min(0).nullable(),
  totalTokens: z.number().int().min(0).nullable(),
});

export type AiTokenUsage = z.infer<typeof aiTokenUsageSchema>;

export const aiExecutionMetaSchema = z.object({
  requestId: z.string(),
  operationName: z.string(),
  provider: z.string(),
  model: z.string(),
  usage: aiTokenUsageSchema.nullable(),
  durationMs: z.number().min(0),
  status: z.enum(["success", "failed"]),
  retryCount: z.number().int().min(0),
  sanitizedErrorCategory: aiErrorCategorySchema.nullable(),
  timestamp: z.string(),
  promptVersion: z.string(),
});

export type AiExecutionMeta = z.infer<typeof aiExecutionMetaSchema>;

export const aiSupportingExcerptSchema = z.object({
  section: z.string(),
  field: z.string(),
  excerpt: z.string(),
});

export type AiSupportingExcerpt = z.infer<typeof aiSupportingExcerptSchema>;

const SAFE_RESUME_DATE_PATTERN =
  /^(\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?|[A-Za-z]{3,9}\s+\d{4}|Present|Current)$/i;

export function isValidResumeDateValue(value: string | null | undefined): boolean {
  if (!value || value.trim() === "") return true;
  const trimmed = value.trim();
  if (/^(unknown|not\s+disclosed|n\/a)$/i.test(trimmed)) return true;
  return SAFE_RESUME_DATE_PATTERN.test(trimmed);
}

export const aiResumeExtractionPayloadSchema = z
  .object({
    personalDetails: z
      .object({
        fullName: z.string().nullable().default(null),
        email: z.string().nullable().default(null),
        phone: z.string().nullable().default(null),
        location: z.string().nullable().default(null),
        headline: z.string().nullable().default(null),
        summary: z.string().nullable().default(null),
      })
      .strict(),
    skillsByCategory: z
      .object({
        languages: z.array(z.string()).default([]),
        frontend: z.array(z.string()).default([]),
        backend: z.array(z.string()).default([]),
        database: z.array(z.string()).default([]),
        tools: z.array(z.string()).default([]),
        security: z.array(z.string()).default([]),
        deployment: z.array(z.string()).default([]),
        other: z.array(z.string()).default([]),
      })
      .strict(),
    professionalExperience: z
      .array(
        z
          .object({
            company: z.string().min(1),
            role: z.string().min(1),
            location: z.string().nullable().default(null),
            startDate: z
              .string()
              .nullable()
              .default(null)
              .refine((v) => isValidResumeDateValue(v), {
                message: "Invalid startDate format in professionalExperience",
              }),
            endDate: z
              .string()
              .nullable()
              .default(null)
              .refine((v) => isValidResumeDateValue(v), {
                message: "Invalid endDate format in professionalExperience",
              }),
            isCurrent: z.boolean().default(false),
            highlights: z.array(z.string()).default([]),
            evidenceExcerpt: z.string().nullable().default(null),
            dateAmbiguous: z.boolean().default(false),
          })
          .strict(),
      )
      .default([]),
    projectsAndAchievements: z
      .array(
        z
          .object({
            name: z.string().min(1),
            roleOrContext: z.string().nullable().default(null),
            description: z.string().nullable().default(null),
            technologies: z.array(z.string()).default([]),
            highlights: z.array(z.string()).default([]),
            url: z.string().nullable().default(null),
            evidenceExcerpt: z.string().nullable().default(null),
          })
          .strict(),
      )
      .default([]),
    qualificationsAndCertifications: z
      .array(
        z
          .object({
            title: z.string().min(1),
            institution: z.string().nullable().default(null),
            year: z
              .string()
              .nullable()
              .default(null)
              .refine((v) => isValidResumeDateValue(v), {
                message: "Invalid year format in qualificationsAndCertifications",
              }),
            type: z.enum(["qualification", "certification"]),
            evidenceExcerpt: z.string().nullable().default(null),
          })
          .strict(),
      )
      .default([]),
    links: z
      .object({
        portfolioUrl: z.string().nullable().default(null),
        linkedinUrl: z.string().nullable().default(null),
        githubUrl: z.string().nullable().default(null),
        otherUrls: z.array(z.string()).default([]),
      })
      .strict(),
    missingInformation: z.array(z.string()).default([]),
    ambiguousInformation: z.array(z.string()).default([]),
    supportingExcerpts: z.array(aiSupportingExcerptSchema.strict()).default([]),
  })
  .strict();

export type AiResumeExtractionPayload = z.infer<typeof aiResumeExtractionPayloadSchema>;

export const resumeAiProposalSchema = z.object({
  status: z.enum(["Pending Review", "Accepted", "Rejected"]),
  proposedStructuredData: resumeStructuredDataSchema,
  missingInformation: z.array(z.string()).default([]),
  ambiguousInformation: z.array(z.string()).default([]),
  unsupportedWarnings: z.array(z.string()).default([]),
  supportingExcerpts: z.array(aiSupportingExcerptSchema).default([]),
  promptVersion: z.string(),
  provider: z.string(),
  model: z.string(),
  parsedAt: z.string(),
  usage: aiTokenUsageSchema.nullable().default(null),
  requestId: z.string(),
});

export type ResumeAiProposal = z.infer<typeof resumeAiProposalSchema>;

export const resumeVerificationStatusSchema = z.enum(["Pending Review", "Approved", "Archived"]);
export type ResumeVerificationStatus = z.infer<typeof resumeVerificationStatusSchema>;

export const resumeDtoSchema = z.object({
  _id: z.string(),
  versionLabel: z.string(),
  fileName: z.string(),
  fileSizeBytes: z.number(),
  fileSha256: z.string(),
  extractedRawText: z.string(),
  structuredData: resumeStructuredDataSchema,
  aiProposal: resumeAiProposalSchema.nullable().optional(),
  verificationStatus: resumeVerificationStatusSchema,
  isActiveApproved: z.boolean(),
  parseSource: z.enum(["local-deterministic", "gemini-ai"]),
  extractionWarning: z.string().nullable().optional(),
  approvedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type ResumeDto = z.infer<typeof resumeDtoSchema>;

export const aiStatusDtoSchema = z.object({
  aiEnabled: z.boolean(),
  configured: z.boolean(),
  ready: z.boolean(),
  provider: z.string(),
  model: z.string(),
  timeoutMs: z.number().int(),
  maxRetries: z.number().int(),
  maxOutputTokens: z.number().int(),
  externalDisclosure: z.string(),
});

export type AiStatusDto = z.infer<typeof aiStatusDtoSchema>;

export const acceptAiProposalInputSchema = z.object({
  versionLabel: z.string().trim().min(1).max(80).optional(),
  structuredData: resumeStructuredDataSchema.optional(),
});

export type AcceptAiProposalInput = z.infer<typeof acceptAiProposalInputSchema>;

export const aiToolDescriptorDtoSchema = z.object({
  name: z.string(),
  description: z.string(),
  permissionRequirement: z.string(),
  status: z.enum(["active", "planned"]),
  targetPhase: z.number().int().min(1).max(16),
  readOnly: z.boolean(),
  auditCategory: z.string(),
});

export type AiToolDescriptorDto = z.infer<typeof aiToolDescriptorDtoSchema>;

// --- Phase 4: Job Discovery, Normalization & Deduplication ---

export const matchClassificationSchema = z.enum([
  "Strong Match",
  "Moderate Match",
  "Low Match",
  "Needs More Information",
  "Mandatory Requirement Not Met",
]);
export type MatchClassification = z.infer<typeof matchClassificationSchema>;

export const jobMatchSummarySchema = z.object({
  overallScore: z.number().int().min(0).max(100).nullable(),
  classification: matchClassificationSchema,
  matchedSkills: z.array(z.string()),
  missingSkills: z.array(z.string()),
  eligibilityConcerns: z.array(z.string()),
  resumeVersionLabel: z.string(),
  evaluatedAt: z.string(),
});
export type JobMatchSummary = z.infer<typeof jobMatchSummarySchema>;

export const jobSourceSchema = z.enum([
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
]);
export type JobSource = z.infer<typeof jobSourceSchema>;

export const jobWorkModeSchema = z.enum(["Remote", "Hybrid", "Onsite", "Not Disclosed"]);
export type JobWorkMode = z.infer<typeof jobWorkModeSchema>;

export const jobEmploymentTypeSchema = z.enum([
  "Full-time",
  "Contract",
  "Part-time",
  "Internship",
  "Not Disclosed",
]);
export type JobEmploymentType = z.infer<typeof jobEmploymentTypeSchema>;

export const jobAvailabilitySchema = z.enum(["Active", "Closed", "Expired", "Needs Verification"]);
export type JobAvailability = z.infer<typeof jobAvailabilitySchema>;

export const jobPrioritySchema = z.enum(["High", "Medium", "Low"]);
export type JobPriority = z.infer<typeof jobPrioritySchema>;

export const jobApplicationStatusSchema = z.enum([
  "Discovered",
  "Analyzed",
  "Ready for Review",
  "Applied",
  "Interview Scheduled",
  "Rejected",
  "Offer Received",
  "Follow-up Pending",
  "Withdrawn",
]);
export type JobApplicationStatus = z.infer<typeof jobApplicationStatusSchema>;

export const jobDtoSchema = z.object({
  _id: z.string(),
  internalJobId: z.string(),
  companyName: z.string(),
  companyWebsite: z.string(),
  companyCareersPage: z.string(),
  companyLinkedinUrl: z.string(),
  jobTitle: z.string(),
  externalJobId: z.string(),
  jobSource: jobSourceSchema,
  jobLocation: z.string(),
  workMode: jobWorkModeSchema,
  employmentType: jobEmploymentTypeSchema,
  minSalary: z.number().nullable(),
  maxSalary: z.number().nullable(),
  salaryDisplay: z.string(),
  salaryCurrency: z.string(),
  minExperienceYears: z.number().nullable(),
  maxExperienceYears: z.number().nullable(),
  requiredExperienceDisplay: z.string(),
  requiredQualification: z.string(),
  requiredSkills: z.array(z.string()),
  preferredSkills: z.array(z.string()),
  jobDescription: z.string(),
  jobResponsibilities: z.array(z.string()),
  jobPostingDate: z.string(),
  applicationDeadline: z.string(),
  originalJobUrl: z.string(),
  directApplicationUrl: z.string(),
  jobAvailability: jobAvailabilitySchema,
  priority: jobPrioritySchema,
  applicationStatus: jobApplicationStatusSchema,
  dateDiscovered: z.string(),
  lastVerifiedAt: z.string().nullable(),
  notes: z.string(),
  matchSummary: jobMatchSummarySchema.nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type JobDto = z.infer<typeof jobDtoSchema>;

const optionalUrlString = z.preprocess(
  (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
  z.string().trim().url("Must be a valid http(s) URL").optional(),
);

export const manualJobImportSchema = z
  .object({
    originalJobUrl: optionalUrlString,
    directApplicationUrl: optionalUrlString,
    companyName: z.string().trim().max(160).optional(),
    jobTitle: z.string().trim().max(200).optional(),
    jobLocation: z.string().trim().max(160).optional(),
    jobSource: jobSourceSchema.default("ManualImport"),
    jobDescription: z.string().trim().max(40000).optional(),
    salaryDisplay: z.string().trim().max(120).optional(),
    requiredExperienceDisplay: z.string().trim().max(120).optional(),
    workMode: jobWorkModeSchema.optional(),
    employmentType: jobEmploymentTypeSchema.optional(),
    priority: jobPrioritySchema.default("Medium"),
    fetchUrlMetadata: z.boolean().default(true),
  })
  .refine(
    (data) =>
      Boolean(
        data.originalJobUrl ||
        (data.jobDescription && data.jobDescription.length >= 10) ||
        (data.jobTitle && data.jobTitle.length >= 2),
      ),
    {
      message: "Provide a job URL, job title, or pasted job description.",
    },
  );

export type ManualJobImportInput = z.infer<typeof manualJobImportSchema>;

export const jobAlertImportSchema = z.object({
  source: jobSourceSchema.default("JobAlert"),
  content: z
    .string()
    .trim()
    .min(10, "Alert or EML content must be at least 10 characters.")
    .max(100000, "Alert content exceeds 100,000 character limit."),
  defaultCompanyName: z.string().trim().max(160).optional(),
});

export type JobAlertImportInput = z.infer<typeof jobAlertImportSchema>;

export const leverBoardTargetSchema = z.object({
  handle: z
    .string()
    .trim()
    .regex(
      /^[a-zA-Z0-9_-]{1,80}$/,
      "Lever company handle must contain only letters, numbers, - or _.",
    ),
  region: z.enum(["us", "eu"]).default("us"),
});

export const jobDiscoverInputSchema = z
  .object({
    greenhouseBoards: z
      .array(
        z
          .string()
          .trim()
          .regex(
            /^[a-zA-Z0-9_-]{1,80}$/,
            "Greenhouse board token must contain only letters, numbers, - or _.",
          ),
      )
      .max(20)
      .default([]),
    leverCompanies: z.array(leverBoardTargetSchema).max(20).default([]),
    careerPageUrls: z.array(z.string().trim().url()).max(10).default([]),
    maxJobs: z.number().int().min(1).max(200).optional(),
  })
  .refine(
    (data) =>
      data.greenhouseBoards.length > 0 ||
      data.leverCompanies.length > 0 ||
      data.careerPageUrls.length > 0,
    {
      message: "Specify at least one Greenhouse board, Lever company handle, or Career Page URL.",
    },
  );

export type JobDiscoverInput = z.infer<typeof jobDiscoverInputSchema>;

export const updateJobSchema = z.object({
  priority: jobPrioritySchema.optional(),
  applicationStatus: jobApplicationStatusSchema.optional(),
  jobAvailability: jobAvailabilitySchema.optional(),
  notes: z.string().max(4000).optional(),
});

export type UpdateJobInput = z.infer<typeof updateJobSchema>;

export const jobListQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  source: jobSourceSchema.optional(),
  status: jobApplicationStatusSchema.optional(),
  availability: jobAvailabilitySchema.optional(),
  workMode: jobWorkModeSchema.optional(),
  priority: jobPrioritySchema.optional(),
  minMatchScore: z.coerce.number().int().min(0).max(100).optional(),
  classification: matchClassificationSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type JobListQuery = z.infer<typeof jobListQuerySchema>;

export const jobIngestionSummarySchema = z.object({
  discovered: z.number().int().min(0),
  created: z.number().int().min(0),
  updated: z.number().int().min(0),
  skipped: z.number().int().min(0),
  errors: z.array(z.string()),
  jobs: z.array(jobDtoSchema),
});

export type JobIngestionSummary = z.infer<typeof jobIngestionSummarySchema>;

// --- Phase 5: Google OAuth & Sheets Foundation ---

export const googleIntegrationStatusSchema = z.enum([
  "Connected",
  "Disconnected",
  "Expired",
  "Paused",
]);
export type GoogleIntegrationStatus = z.infer<typeof googleIntegrationStatusSchema>;

export const connectSpreadsheetInputSchema = z.object({
  spreadsheetId: z
    .string()
    .trim()
    .min(10, "Google Spreadsheet ID must be at least 10 characters.")
    .max(120)
    .regex(/^[a-zA-Z0-9_-]+$/, "Spreadsheet ID contains invalid characters."),
});

export type ConnectSpreadsheetInput = z.infer<typeof connectSpreadsheetInputSchema>;

export const synchronizationJobDtoSchema = z.object({
  _id: z.string(),
  jobType: z.enum(["PushEntities", "PullEditableFields", "FormatSheet", "RebuildAnalytics"]),
  status: z.enum(["Pending", "Processing", "Completed", "Failed", "DeadLetter"]),
  attemptCount: z.number().int().min(0),
  maxAttempts: z.number().int().min(1),
  nextRetryAt: z.string().nullable(),
  lastError: z.string().nullable(),
  createdAt: z.string(),
  completedAt: z.string().nullable(),
});

export type SynchronizationJobDto = z.infer<typeof synchronizationJobDtoSchema>;

export const sheetSyncConflictDtoSchema = z.object({
  _id: z.string(),
  spreadsheetId: z.string(),
  worksheetName: z.string(),
  entityType: z.string(),
  entityInternalId: z.string(),
  mongoValues: z.record(z.string(), z.string()),
  sheetValues: z.record(z.string(), z.string()),
  detectedAt: z.string(),
});

export type SheetSyncConflictDto = z.infer<typeof sheetSyncConflictDtoSchema>;

export const resolveSheetConflictInputSchema = z.object({
  resolution: z.enum(["keep_mongo", "accept_sheet"]),
});

export type ResolveSheetConflictInput = z.infer<typeof resolveSheetConflictInputSchema>;

export const sheetsStatusDtoSchema = z.object({
  oauthConfigured: z.boolean(),
  integrationStatus: googleIntegrationStatusSchema,
  scopes: z.array(z.string()),
  spreadsheet: z
    .object({
      spreadsheetId: z.string(),
      spreadsheetUrl: z.string(),
      spreadsheetTitle: z.string(),
      connectedAt: z.string(),
    })
    .nullable(),
  lastSyncedAt: z.string().nullable(),
  pendingCount: z.number().int().min(0),
  failedCount: z.number().int().min(0),
  conflictCount: z.number().int().min(0),
  syncedRecordsCount: z.number().int().min(0),
  recentJobs: z.array(synchronizationJobDtoSchema),
});

export type SheetsStatusDto = z.infer<typeof sheetsStatusDtoSchema>;

export const sheetsSyncResultDtoSchema = z.object({
  spreadsheetId: z.string(),
  spreadsheetUrl: z.string(),
  pushedCreated: z.number().int().min(0),
  pushedUpdated: z.number().int().min(0),
  pulledUpdates: z.number().int().min(0),
  conflictsDetected: z.number().int().min(0),
  syncedAt: z.string(),
});

export type SheetsSyncResultDto = z.infer<typeof sheetsSyncResultDtoSchema>;

// --- Phase 6: Company & Recruiter Research ---

export const companyVerificationStatusSchema = z.enum([
  "Verified",
  "Needs Verification",
  "Flagged",
]);
export type CompanyVerificationStatus = z.infer<typeof companyVerificationStatusSchema>;

export const contactVerificationStatusSchema = z.enum([
  "Verified",
  "User Supplied",
  "Needs Verification",
  "Flagged",
]);
export type ContactVerificationStatus = z.infer<typeof contactVerificationStatusSchema>;

export const companyDtoSchema = z.object({
  _id: z.string(),
  internalCompanyId: z.string(),
  companyName: z.string(),
  normalizedName: z.string(),
  officialWebsite: z.string(),
  careersPage: z.string(),
  linkedinPage: z.string(),
  industry: z.string(),
  companySize: z.string(),
  briefDescription: z.string(),
  officeLocation: z.string(),
  publicOfficeAddress: z.string(),
  relevantOpeningsCount: z.number().int().min(0),
  researchSourceUrl: z.string(),
  verificationStatus: companyVerificationStatusSchema,
  suspiciousFlags: z.array(z.string()),
  lastVerifiedAt: z.string().nullable(),
  notes: z.string(),
  matchSummary: jobMatchSummarySchema.nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type CompanyDto = z.infer<typeof companyDtoSchema>;

export const createAndResearchCompanyInputSchema = z.object({
  companyName: z.string().trim().min(1, "Company name is required").max(160),
  officialWebsite: optionalUrlString,
  careersPage: optionalUrlString,
  linkedinPage: optionalUrlString,
  industry: z.string().trim().max(120).optional(),
  officeLocation: z.string().trim().max(160).optional(),
  notes: z.string().max(4000).optional(),
  runPublicResearch: z.boolean().default(true),
});

export type CreateAndResearchCompanyInput = z.infer<typeof createAndResearchCompanyInputSchema>;

export const researchCompanyInputSchema = z.object({
  officialWebsite: optionalUrlString,
  careersPage: optionalUrlString,
  linkedinPage: optionalUrlString,
  notes: z.string().max(4000).optional(),
});

export type ResearchCompanyInput = z.infer<typeof researchCompanyInputSchema>;

export const recruiterContactDtoSchema = z.object({
  _id: z.string(),
  internalContactId: z.string(),
  companyId: z.string(),
  companyName: z.string(),
  associatedJobIds: z.array(z.string()),
  recruiterName: z.string(),
  designation: z.string(),
  officialRecruitmentEmail: z.string(),
  publicRecruitmentPhone: z.string(),
  recruiterProfileUrl: z.string(),
  contactSourceUrl: z.string(),
  verificationStatus: contactVerificationStatusSchema,
  suspiciousFlags: z.array(z.string()),
  lastVerifiedAt: z.string().nullable(),
  lastContactedAt: z.string().nullable(),
  responseStatus: z.string(),
  nextFollowUpDate: z.string().nullable(),
  notes: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type RecruiterContactDto = z.infer<typeof recruiterContactDtoSchema>;

const optionalEmailString = z.preprocess(
  (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
  z.string().trim().email("Must be a valid email address").optional(),
);

export const createRecruiterContactInputSchema = z
  .object({
    companyId: z.string().trim().optional(),
    companyName: z.string().trim().max(160).optional(),
    associatedJobIds: z.array(z.string().trim()).default([]),
    recruiterName: z.string().trim().max(160).default("Needs Verification"),
    designation: z.string().trim().max(120).default("Not Disclosed"),
    officialRecruitmentEmail: optionalEmailString,
    publicRecruitmentPhone: z.string().trim().max(32).default(""),
    recruiterProfileUrl: optionalUrlString,
    contactSourceUrl: optionalUrlString,
    verificationStatus: contactVerificationStatusSchema.default("User Supplied"),
    notes: z.string().max(4000).default(""),
  })
  .refine((data) => Boolean(data.companyId || (data.companyName && data.companyName.length > 0)), {
    message: "Either companyId or companyName is required.",
  })
  .refine(
    (data) =>
      Boolean(
        data.officialRecruitmentEmail ||
        data.recruiterProfileUrl ||
        (data.publicRecruitmentPhone && data.publicRecruitmentPhone.length >= 6),
      ),
    {
      message: "Provide at least an official recruitment email, profile URL, or verified phone.",
    },
  );

export type CreateRecruiterContactInput = z.infer<typeof createRecruiterContactInputSchema>;

export const verifyRecruiterContactInputSchema = z.object({
  verificationStatus: contactVerificationStatusSchema,
  publicRecruitmentPhone: z.string().trim().max(32).optional(),
  suspiciousFlags: z.array(z.string().trim().max(200)).optional(),
  notes: z.string().max(4000).optional(),
});

export type VerifyRecruiterContactInput = z.infer<typeof verifyRecruiterContactInputSchema>;

// --- Phase 7: Job Matching & Eligibility ---

export const INTERNAL_MATCH_SCORE_DISCLAIMER =
  "Internal CareerPilot AI compatibility score, not an employer ATS score." as const;

export const scoreBreakdownSchema = z.object({
  skills: z.number().min(0).max(100).nullable(),
  experience: z.number().min(0).max(100).nullable(),
  location: z.number().min(0).max(100).nullable(),
  role: z.number().min(0).max(100).nullable(),
  salary: z.number().min(0).max(100).nullable(),
});
export type ScoreBreakdown = z.infer<typeof scoreBreakdownSchema>;

export const matchComponentDetailSchema = z.object({
  key: z.enum(["skills", "experience", "location", "role", "salary"]),
  label: z.string(),
  weight: z.number().min(0).max(100),
  score: z.number().min(0).max(100).nullable(),
  status: z.enum(["scored", "neutral_unknown", "failed_mandatory"]),
  reason: z.string(),
});
export type MatchComponentDetail = z.infer<typeof matchComponentDetailSchema>;

export const mandatoryCheckSchema = z.object({
  criterion: z.string(),
  status: z.enum(["passed", "failed", "unknown"]),
  detail: z.string(),
});
export type MandatoryCheck = z.infer<typeof mandatoryCheckSchema>;

export const relevantProjectMatchSchema = z.object({
  name: z.string(),
  matchedSkills: z.array(z.string()),
  reason: z.string(),
});
export type RelevantProjectMatch = z.infer<typeof relevantProjectMatchSchema>;

export const jobMatchDtoSchema = z.object({
  _id: z.string(),
  jobId: z.string(),
  internalJobId: z.string(),
  resumeId: z.string(),
  resumeVersionLabel: z.string(),
  overallScore: z.number().int().min(0).max(100).nullable(),
  classification: matchClassificationSchema,
  weightsUsed: z.object({
    skills: z.number().min(0).max(100),
    experience: z.number().min(0).max(100),
    location: z.number().min(0).max(100),
    role: z.number().min(0).max(100),
    salary: z.number().min(0).max(100),
  }),
  scoreBreakdown: scoreBreakdownSchema,
  componentDetails: z.array(matchComponentDetailSchema),
  matchedSkills: z.array(z.string()),
  missingSkills: z.array(z.string()),
  relevantProjects: z.array(relevantProjectMatchSchema),
  mandatoryChecks: z.array(mandatoryCheckSchema),
  experienceGaps: z.array(z.string()),
  salaryConcerns: z.array(z.string()),
  eligibilityConcerns: z.array(z.string()),
  profileStrengths: z.array(z.string()),
  reasonsToApply: z.array(z.string()),
  reasonsToSkip: z.array(z.string()),
  neutralUnknownFields: z.array(z.string()),
  evaluationMode: z.enum(["deterministic", "deterministic+ai"]),
  disclaimer: z.literal(INTERNAL_MATCH_SCORE_DISCLAIMER),
  evaluatedAt: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type JobMatchDto = z.infer<typeof jobMatchDtoSchema>;

export const evaluateMatchInputSchema = z.object({
  useAiInsights: z.boolean().default(false),
});
export type EvaluateMatchInput = z.infer<typeof evaluateMatchInputSchema>;

export const evaluateBatchMatchesInputSchema = z.object({
  jobIds: z.array(z.string().trim().min(1)).max(100).optional(),
  onlyUnscored: z.boolean().default(true),
  limit: z.number().int().min(1).max(100).default(25),
  useAiInsights: z.boolean().default(false),
});
export type EvaluateBatchMatchesInput = z.infer<typeof evaluateBatchMatchesInputSchema>;

export const batchEvaluateSummarySchema = z.object({
  evaluated: z.number().int().min(0),
  skipped: z.number().int().min(0),
  failed: z.number().int().min(0),
  matches: z.array(jobMatchDtoSchema),
  errors: z.array(z.string()),
});
export type BatchEvaluateSummary = z.infer<typeof batchEvaluateSummarySchema>;

export const aiMatchNarrativeSchema = z
  .object({
    profileStrengths: z.array(z.string()).max(6).default([]),
    reasonsToApply: z.array(z.string()).max(6).default([]),
    reasonsToSkip: z.array(z.string()).max(6).default([]),
  })
  .strict();
export type AiMatchNarrative = z.infer<typeof aiMatchNarrativeSchema>;

// --- Phase 8: Browser Authorization, Allowlists & Emergency Stop ---

export const browserPlatformSchema = z.enum([
  "browser_mock",
  "browser_ats",
  "browser_linkedin",
  "browser_naukri",
  "browser_instahyre",
  "browser_workindia",
]);
export type BrowserPlatform = z.infer<typeof browserPlatformSchema>;

export const browserActionSchema = z.enum([
  "view_posting",
  "fill_form",
  "upload_resume",
  "submit_with_approval",
]);
export type BrowserAction = z.infer<typeof browserActionSchema>;

export const browserIntegrationStatusSchema = z.enum([
  "Connected",
  "Disconnected",
  "Expired",
  "Paused",
]);
export type BrowserIntegrationStatus = z.infer<typeof browserIntegrationStatusSchema>;

export const browserSessionDtoSchema = z.object({
  _id: z.string(),
  provider: browserPlatformSchema,
  label: z.string(),
  status: browserIntegrationStatusSchema,
  profilePath: z.string(),
  allowedDomains: z.array(z.string()),
  permittedActions: z.array(browserActionSchema),
  isActiveContextOpen: z.boolean(),
  defaultLoginUrl: z.string(),
  policyNote: z.string(),
  lastVerifiedAt: z.string().nullable(),
  lastError: z.string().nullable(),
  updatedAt: z.string(),
});
export type BrowserSessionDto = z.infer<typeof browserSessionDtoSchema>;

export const authorizeBrowserInputSchema = z.object({
  loginUrl: optionalUrlString,
  allowedDomains: z.array(z.string().trim().min(1).max(160)).min(1).max(20).optional(),
  permittedActions: z.array(browserActionSchema).optional(),
  headless: z.boolean().default(false),
});
export type AuthorizeBrowserInput = z.infer<typeof authorizeBrowserInputSchema>;

export const verifyBrowserInputSchema = z.object({
  closeWindow: z.boolean().default(true),
  markStatus: z.enum(["Connected", "Expired", "Paused"]).default("Connected"),
});
export type VerifyBrowserInput = z.infer<typeof verifyBrowserInputSchema>;

export const updateBrowserPolicyInputSchema = z.object({
  allowedDomains: z.array(z.string().trim().min(1).max(160)).min(1).max(20),
  permittedActions: z.array(browserActionSchema),
});
export type UpdateBrowserPolicyInput = z.infer<typeof updateBrowserPolicyInputSchema>;

export const checkBrowserNavigationInputSchema = z.object({
  url: z.string().trim().url("Must be a valid http(s) URL"),
  inspectLivePage: z.boolean().default(false),
});
export type CheckBrowserNavigationInput = z.infer<typeof checkBrowserNavigationInputSchema>;

export const browserPauseReasonSchema = z.enum([
  "NONE",
  "DOMAIN_BLOCKED",
  "EMERGENCY_STOP",
  "AUTH_EXPIRED",
  "OTP_2FA",
  "CAPTCHA",
  "PERMISSION_DENIED",
]);
export type BrowserPauseReason = z.infer<typeof browserPauseReasonSchema>;

export const browserNavigationCheckResultSchema = z.object({
  allowed: z.boolean(),
  finalUrl: z.string().nullable(),
  pauseReason: browserPauseReasonSchema,
  detail: z.string(),
});
export type BrowserNavigationCheckResult = z.infer<typeof browserNavigationCheckResultSchema>;

export const emergencyStatusDtoSchema = z.object({
  emergencyStopActive: z.boolean(),
  activeBrowserContexts: z.number().int().min(0),
  closedContextsCount: z.number().int().min(0).optional(),
  updatedAt: z.string(),
});
export type EmergencyStatusDto = z.infer<typeof emergencyStatusDtoSchema>;

// --- Phase 9: Application Preparation & Review Packages ---

export const screeningQuestionStatusSchema = z.enum(["Answered", "Needs Clarification"]);
export type ScreeningQuestionStatus = z.infer<typeof screeningQuestionStatusSchema>;

export const submissionModeSchema = z.enum(["BrowserAssistant", "ManualHandoff", "OfficialATS"]);
export type SubmissionMode = z.infer<typeof submissionModeSchema>;

export const applicationConfirmationSchema = z.enum([
  "Pending",
  "Verified Receipt",
  "User Confirmed",
]);
export type ApplicationConfirmation = z.infer<typeof applicationConfirmationSchema>;

export const applicationQueueStatusSchema = z.enum([
  "Needs Clarification",
  "Ready for Review",
  "Applied",
  "Interview Scheduled",
  "Rejected",
  "Offer Received",
  "Follow-up Pending",
  "Withdrawn",
]);
export type ApplicationQueueStatus = z.infer<typeof applicationQueueStatusSchema>;

export const coverLetterStatusSchema = z.enum(["Drafted", "Approved", "Needs Clarification"]);
export type CoverLetterStatus = z.infer<typeof coverLetterStatusSchema>;

export const approvalActionTypeSchema = z.enum([
  "SubmitApplication",
  "UploadResume",
  "CreateSpreadsheet",
  "BrowserManualLogin",
  "ResolveSyncConflict",
]);
export type ApprovalActionType = z.infer<typeof approvalActionTypeSchema>;

export const approvalStatusSchema = z.enum(["Pending", "Approved", "Rejected", "Expired"]);
export type ApprovalStatus = z.infer<typeof approvalStatusSchema>;

export const screeningAnswerItemSchema = z.object({
  key: z.string(),
  question: z.string(),
  answer: z.string(),
  required: z.boolean().default(true),
  sourceFact: z.string().default(""),
  status: screeningQuestionStatusSchema,
});
export type ScreeningAnswerItem = z.infer<typeof screeningAnswerItemSchema>;

export const applicationDtoSchema = z.object({
  _id: z.string(),
  internalApplicationId: z.string(),
  jobId: z.string(),
  internalJobId: z.string(),
  companyName: z.string(),
  jobTitle: z.string(),
  jobLocation: z.string(),
  salaryDisplay: z.string(),
  originalJobUrl: z.string(),
  directApplicationUrl: z.string(),
  resumeId: z.string(),
  resumeVersionLabel: z.string(),
  coverLetterText: z.string(),
  coverLetterStatus: coverLetterStatusSchema,
  screeningAnswers: z.array(screeningAnswerItemSchema),
  unansweredQuestions: z.array(z.string()),
  submissionMode: submissionModeSchema,
  applicationConfirmation: applicationConfirmationSchema,
  applicationStatus: applicationQueueStatusSchema,
  approvalId: z.string().nullable(),
  approvalStatus: approvalStatusSchema.nullable(),
  appliedAt: z.string().nullable(),
  recruiterResponse: z.string(),
  finalOutcome: z.string(),
  notes: z.string(),
  preparedMode: z.enum(["deterministic", "deterministic+ai"]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ApplicationDto = z.infer<typeof applicationDtoSchema>;

export const prepareScreeningQuestionInputSchema = z.union([
  z.string().trim().min(2).max(400),
  z.object({
    key: z.string().trim().max(80).optional(),
    question: z.string().trim().min(2).max(400),
    required: z.boolean().default(true),
  }),
]);

export const prepareApplicationInputSchema = z.object({
  screeningQuestions: z.array(prepareScreeningQuestionInputSchema).max(25).default([]),
  submissionMode: submissionModeSchema.default("ManualHandoff"),
  useAiDraft: z.boolean().default(false),
  notes: z.string().max(4000).default(""),
});
export type PrepareApplicationInput = z.infer<typeof prepareApplicationInputSchema>;

export const clarifyApplicationInputSchema = z.object({
  answers: z
    .array(
      z.object({
        question: z.string().trim().min(1),
        answer: z.string().trim().min(1, "Answer cannot be blank.").max(4000),
      }),
    )
    .default([]),
  coverLetterText: z.string().trim().min(10).max(12000).optional(),
  notes: z.string().max(4000).optional(),
});
export type ClarifyApplicationInput = z.infer<typeof clarifyApplicationInputSchema>;

export const updateApplicationInputSchema = z.object({
  coverLetterText: z.string().trim().min(10).max(12000).optional(),
  submissionMode: submissionModeSchema.optional(),
  notes: z.string().max(4000).optional(),
});
export type UpdateApplicationInput = z.infer<typeof updateApplicationInputSchema>;

export const approveApplicationInputSchema = z.object({
  decisionNotes: z.string().max(1000).default(""),
});
export type ApproveApplicationInput = z.infer<typeof approveApplicationInputSchema>;

export const confirmSubmittedApplicationInputSchema = z.object({
  submissionMode: submissionModeSchema.optional(),
  confirmationNotes: z.string().max(1000).optional(),
  appliedAt: z.string().optional(),
});
export type ConfirmSubmittedApplicationInput = z.infer<
  typeof confirmSubmittedApplicationInputSchema
>;

export const aiCoverLetterDraftSchema = z
  .object({
    coverLetterText: z.string().trim().min(50).max(8000),
  })
  .strict();
export type AiCoverLetterDraft = z.infer<typeof aiCoverLetterDraftSchema>;

// --- Phase 10: Browser Form Assistance & Mock Portal ---

export const browserFormPauseReasonSchema = z.enum([
  "REVIEW_GATE",
  "UNKNOWN_FIELD",
  "VALIDATION_ERROR",
  "AUTH_EXPIRED",
  "OTP_2FA",
  "CAPTCHA",
  "DOMAIN_BLOCKED",
  "EMERGENCY_STOP",
  "PERMISSION_DENIED",
  "NONE",
]);
export type BrowserFormPauseReason = z.infer<typeof browserFormPauseReasonSchema>;

export const fillBrowserFormInputSchema = z.object({
  platform: z.enum(["browser_mock", "browser_ats"]).default("browser_mock"),
  targetUrl: optionalUrlString,
  submit: z.boolean().default(false),
  headless: z.boolean().default(true),
  maxSteps: z.number().int().min(1).max(10).default(5),
});
export type FillBrowserFormInput = z.infer<typeof fillBrowserFormInputSchema>;

export const filledFormFieldSummarySchema = z.object({
  step: z.number().int().min(1),
  fieldName: z.string(),
  fieldType: z.string(),
  valuePreview: z.string(),
  sourceFact: z.string(),
});
export type FilledFormFieldSummary = z.infer<typeof filledFormFieldSummarySchema>;

export const browserFormFillResultSchema = z.object({
  applicationId: z.string(),
  internalApplicationId: z.string(),
  platform: z.enum(["browser_mock", "browser_ats"]),
  targetUrl: z.string(),
  status: z.enum(["PausedForReview", "PausedNeedsHandoff", "ValidationFailed", "Submitted"]),
  pauseReason: browserFormPauseReasonSchema,
  stepsCompleted: z.number().int().min(0),
  filledFields: z.array(filledFormFieldSummarySchema),
  unknownFields: z.array(z.string()),
  validationErrors: z.array(z.string()),
  receiptId: z.string().nullable(),
  submitted: z.boolean(),
  detail: z.string(),
});
export type BrowserFormFillResult = z.infer<typeof browserFormFillResultSchema>;

// --- Phase 11: Gmail Integration (Drafts Only via gmail.compose) ---

export const draftChannelSchema = z.enum(["gmail", "whatsapp"]);
export type DraftChannel = z.infer<typeof draftChannelSchema>;

export const draftStatusSchema = z.enum([
  "Prepared",
  "Created in Gmail",
  "Ready to Open",
  "Failed",
]);
export type DraftStatus = z.infer<typeof draftStatusSchema>;

export const draftSentStatusSchema = z.enum(["Not Sent", "User Marked Sent"]);
export type DraftSentStatus = z.infer<typeof draftSentStatusSchema>;

export const communicationDraftDtoSchema = z.object({
  _id: z.string(),
  internalDraftId: z.string(),
  channel: draftChannelSchema,
  jobId: z.string(),
  internalJobId: z.string(),
  companyName: z.string(),
  jobTitle: z.string(),
  applicationId: z.string().nullable(),
  recruiterContactId: z.string().nullable(),
  recruiterName: z.string(),
  recipientAddressOrPhone: z.string(),
  subject: z.string(),
  bodyText: z.string(),
  resumeVersionLabel: z.string(),
  resumeAttached: z.boolean(),
  gmailDraftId: z.string().nullable(),
  whatsappClickToChatUrl: z.string().nullable(),
  draftStatus: draftStatusSchema,
  sentStatus: draftSentStatusSchema,
  contactedAt: z.string().nullable(),
  responseStatus: z.string(),
  followUpDate: z.string().nullable(),
  notes: z.string(),
  lastError: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CommunicationDraftDto = z.infer<typeof communicationDraftDtoSchema>;

export const generateGmailDraftInputSchema = z.object({
  recipientEmail: optionalEmailString,
  recruiterContactId: z.string().trim().optional(),
  customSubject: z.string().trim().min(3).max(200).optional(),
  customBody: z.string().trim().min(20).max(12000).optional(),
  attachResume: z.boolean().default(true),
  createInGmail: z.boolean().default(true),
  notes: z.string().max(4000).default(""),
});
export type GenerateGmailDraftInput = z.infer<typeof generateGmailDraftInputSchema>;

// --- Phase 12: WhatsApp Integration (Click-to-Chat URLs Only) ---

export const generateWhatsappDraftInputSchema = z.object({
  recipientPhone: z.string().trim().max(40).optional(),
  recruiterContactId: z.string().trim().optional(),
  customMessage: z.string().trim().min(10).max(4000).optional(),
  notes: z.string().max(4000).default(""),
});
export type GenerateWhatsappDraftInput = z.infer<typeof generateWhatsappDraftInputSchema>;

export const updateDraftStatusInputSchema = z.object({
  sentStatus: draftSentStatusSchema.optional(),
  responseStatus: z.string().trim().max(120).optional(),
  followUpDate: z.string().trim().max(40).nullable().optional(),
  notes: z.string().max(4000).optional(),
});
export type UpdateDraftStatusInput = z.infer<typeof updateDraftStatusInputSchema>;

// Phase 13 — Agent Orchestration, Approvals & Execution Logs
export const agentRunStatusSchema = z.enum(["Running", "Paused", "Completed", "Failed", "Aborted"]);
export type AgentRunStatus = z.infer<typeof agentRunStatusSchema>;

export const agentTriggerTypeSchema = z.enum(["Manual", "Scheduled"]);
export type AgentTriggerType = z.infer<typeof agentTriggerTypeSchema>;

export const orchestratorStateSchema = z.enum([
  "ValidateContext",
  "DiscoverJobs",
  "ResearchAndContacts",
  "ScoreMatches",
  "PrepareApplications",
  "AwaitUserReview",
  "CreateCommsDrafts",
  "BrowserFormAssist",
  "SyncSheets",
  "Completed",
  "Paused",
  "Blocked",
  "Failed",
  "Aborted",
]);
export type OrchestratorState = z.infer<typeof orchestratorStateSchema>;

export const agentRunStepSchema = z.object({
  step: orchestratorStateSchema,
  agentName: z.string(),
  status: z.enum(["completed", "skipped", "paused", "failed", "blocked"]),
  summary: z.string(),
  startedAt: z.string(),
  finishedAt: z.string(),
});
export type AgentRunStep = z.infer<typeof agentRunStepSchema>;

export const agentRunMetricsSchema = z.object({
  jobsDiscovered: z.number().int().min(0).default(0),
  jobsAnalyzed: z.number().int().min(0).default(0),
  companiesResearched: z.number().int().min(0).default(0),
  applicationsPrepared: z.number().int().min(0).default(0),
  applicationsConfirmed: z.number().int().min(0).default(0),
  emailDraftsCreated: z.number().int().min(0).default(0),
  whatsappDraftsCreated: z.number().int().min(0).default(0),
  browserFormsFilled: z.number().int().min(0).default(0),
});
export type AgentRunMetrics = z.infer<typeof agentRunMetricsSchema>;

export const agentRunDtoSchema = z.object({
  _id: z.string(),
  executionId: z.string(),
  agentName: z.string(),
  platform: z.string(),
  taskName: z.string(),
  triggerType: agentTriggerTypeSchema,
  currentState: orchestratorStateSchema,
  startTime: z.string(),
  endTime: z.string().nullable(),
  metrics: agentRunMetricsSchema,
  steps: z.array(agentRunStepSchema),
  pendingApprovalIds: z.array(z.string()),
  sheetsSyncStatus: z.string(),
  executionStatus: agentRunStatusSchema,
  sanitizedErrorSummary: z.string(),
  notes: z.string(),
});
export type AgentRunDto = z.infer<typeof agentRunDtoSchema>;

export const orchestratorRunInputSchema = z.object({
  triggerType: agentTriggerTypeSchema.default("Manual"),
  taskName: z.string().trim().min(1).max(120).default("Full Pipeline Run"),
  greenhouseBoards: z.array(z.string().trim().min(1).max(80)).max(10).default([]),
  leverSites: z.array(z.string().trim().min(1).max(80)).max(10).default([]),
  manualAlertText: z.string().max(30000).optional(),
  maxJobsToDiscover: z.number().int().min(1).max(200).optional(),
  maxApplicationsToPrepare: z.number().int().min(0).max(50).default(3),
  createGmailDrafts: z.boolean().default(false),
  createWhatsappDrafts: z.boolean().default(false),
  fillBrowserForms: z.boolean().default(false),
  browserPlatform: browserPlatformSchema.optional(),
  syncSheets: z.boolean().default(true),
  notes: z.string().max(2000).default(""),
});
export type OrchestratorRunInput = z.infer<typeof orchestratorRunInputSchema>;

export const approvalDtoSchema = z.object({
  _id: z.string(),
  actionType: approvalActionTypeSchema,
  targetEntityType: z.string(),
  targetEntityId: z.string(),
  status: approvalStatusSchema,
  requestedAt: z.string(),
  decidedAt: z.string().nullable(),
  decisionNotes: z.string(),
  expiresAt: z.string().nullable(),
});
export type ApprovalDto = z.infer<typeof approvalDtoSchema>;

export const decideApprovalInputSchema = z.object({
  decision: z.enum(["Approved", "Rejected"]),
  decisionNotes: z.string().trim().max(1000).default(""),
});
export type DecideApprovalInput = z.infer<typeof decideApprovalInputSchema>;

export const auditLogDtoSchema = z.object({
  _id: z.string(),
  timestamp: z.string(),
  actor: z.enum(["User", "Orchestrator", "Scheduler", "System"]),
  action: z.string(),
  resourceType: z.string(),
  resourceId: z.string(),
  outcome: z.enum(["Allowed", "Blocked", "Success", "Error"]),
  metadata: z.record(z.unknown()),
});
export type AuditLogDto = z.infer<typeof auditLogDtoSchema>;

// Phase 14 — Scheduling, Interviews & Follow-ups
export const interviewModeSchema = z.enum(["Video", "Phone", "Onsite"]);
export type InterviewMode = z.infer<typeof interviewModeSchema>;

export const interviewStatusSchema = z.enum(["Scheduled", "Completed", "Rescheduled", "Cancelled"]);
export type InterviewStatus = z.infer<typeof interviewStatusSchema>;

export const createInterviewInputSchema = z.object({
  applicationId: z.string().trim().min(1, "Application is required"),
  interviewDate: z.string().trim().min(1, "Interview date is required").max(40),
  interviewTime: z.string().trim().max(40).default("10:00"),
  timeZone: z.string().trim().max(60).default("IST"),
  interviewMode: interviewModeSchema.default("Video"),
  interviewRound: z.string().trim().min(1).max(120).default("Technical Round 1"),
  locationOrAddress: z.string().trim().max(300).default(""),
  meetingLink: optionalUrlString,
  recruiterName: z.string().trim().max(120).optional(),
  notes: z.string().max(4000).default(""),
  generatePrepTopics: z.boolean().default(true),
});
export type CreateInterviewInput = z.infer<typeof createInterviewInputSchema>;

export const updateInterviewInputSchema = z.object({
  interviewDate: z.string().trim().max(40).optional(),
  interviewTime: z.string().trim().max(40).optional(),
  timeZone: z.string().trim().max(60).optional(),
  interviewMode: interviewModeSchema.optional(),
  interviewRound: z.string().trim().min(1).max(120).optional(),
  locationOrAddress: z.string().trim().max(300).optional(),
  meetingLink: optionalUrlString,
  interviewStatus: interviewStatusSchema.optional(),
  preparationTopics: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
  feedback: z.string().max(4000).optional(),
  nextRound: z.string().max(300).optional(),
  finalResult: z.string().max(200).optional(),
  notes: z.string().max(4000).optional(),
});
export type UpdateInterviewInput = z.infer<typeof updateInterviewInputSchema>;

export const interviewDtoSchema = z.object({
  _id: z.string(),
  internalInterviewId: z.string(),
  applicationId: z.string(),
  internalApplicationId: z.string(),
  jobId: z.string(),
  internalJobId: z.string(),
  companyName: z.string(),
  jobTitle: z.string(),
  recruiterContactId: z.string().nullable(),
  recruiterName: z.string(),
  interviewDate: z.string(),
  interviewTime: z.string(),
  timeZone: z.string(),
  interviewMode: interviewModeSchema,
  interviewRound: z.string(),
  locationOrAddress: z.string(),
  meetingLink: z.string().nullable(),
  interviewStatus: interviewStatusSchema,
  preparationTopics: z.array(z.string()),
  feedback: z.string(),
  nextRound: z.string(),
  finalResult: z.string(),
  notes: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type InterviewDto = z.infer<typeof interviewDtoSchema>;

export const followUpMethodSchema = z.enum(["Email", "WhatsApp", "Portal"]);
export type FollowUpMethod = z.infer<typeof followUpMethodSchema>;

export const followUpStatusSchema = z.enum([
  "Scheduled",
  "Due",
  "Draft Ready",
  "Completed",
  "Stopped",
]);
export type FollowUpStatus = z.infer<typeof followUpStatusSchema>;

export const createFollowUpInputSchema = z.object({
  applicationId: z.string().trim().min(1, "Application is required"),
  nextFollowUpDate: z.string().trim().min(1, "Next follow-up date is required").max(40),
  followUpMethod: followUpMethodSchema.default("Email"),
  notes: z.string().max(4000).default(""),
});
export type CreateFollowUpInput = z.infer<typeof createFollowUpInputSchema>;

export const updateFollowUpInputSchema = z.object({
  nextFollowUpDate: z.string().trim().max(40).optional(),
  followUpMethod: followUpMethodSchema.optional(),
  followUpStatus: followUpStatusSchema.optional(),
  followUpDraft: z.string().max(6000).optional(),
  recruiterResponse: z.string().max(2000).optional(),
  notes: z.string().max(4000).optional(),
});
export type UpdateFollowUpInput = z.infer<typeof updateFollowUpInputSchema>;

export const generateFollowUpDraftInputSchema = z.object({
  customAngle: z.string().trim().max(400).optional(),
  notes: z.string().max(4000).optional(),
});
export type GenerateFollowUpDraftInput = z.infer<typeof generateFollowUpDraftInputSchema>;

export const followUpDtoSchema = z.object({
  _id: z.string(),
  internalFollowUpId: z.string(),
  applicationId: z.string(),
  internalApplicationId: z.string(),
  jobId: z.string(),
  internalJobId: z.string(),
  companyName: z.string(),
  jobTitle: z.string(),
  recruiterContactId: z.string().nullable(),
  recruiterName: z.string(),
  applicationDate: z.string(),
  lastContactDate: z.string(),
  nextFollowUpDate: z.string(),
  followUpMethod: followUpMethodSchema,
  followUpDraft: z.string(),
  followUpStatus: followUpStatusSchema,
  stopReason: z.string(),
  recruiterResponse: z.string(),
  notes: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type FollowUpDto = z.infer<typeof followUpDtoSchema>;

export const scheduleTaskKeySchema = z.enum([
  "daily_discovery",
  "sheets_sync",
  "follow_up_reminders",
  "daily_summary",
]);
export type ScheduleTaskKey = z.infer<typeof scheduleTaskKeySchema>;

export const scheduledJobDtoSchema = z.object({
  _id: z.string(),
  taskKey: scheduleTaskKeySchema,
  label: z.string(),
  cronExpression: z.string(),
  enabled: z.boolean(),
  paused: z.boolean(),
  maxJobsPerRun: z.number().int().min(1).max(200),
  maxAttempts: z.number().int().min(1).max(10),
  greenhouseBoards: z.array(z.string()),
  leverSites: z.array(z.string()),
  lastRunAt: z.string().nullable(),
  nextRunAt: z.string().nullable(),
  lastStatus: z.enum(["Idle", "Running", "Succeeded", "Failed", "Paused", "Skipped"]),
  lastError: z.string(),
  lastSummary: z.string(),
  attemptCount: z.number().int().min(0),
});
export type ScheduledJobDto = z.infer<typeof scheduledJobDtoSchema>;

export const updateScheduleItemInputSchema = z.object({
  taskKey: scheduleTaskKeySchema,
  cronExpression: z.string().trim().min(5).max(80).optional(),
  enabled: z.boolean().optional(),
  paused: z.boolean().optional(),
  maxJobsPerRun: z.number().int().min(1).max(200).optional(),
  maxAttempts: z.number().int().min(1).max(10).optional(),
  greenhouseBoards: z.array(z.string().trim().min(1).max(80)).max(10).optional(),
  leverSites: z.array(z.string().trim().min(1).max(80)).max(10).optional(),
});

export const updateSchedulesInputSchema = z.object({
  schedules: z.array(updateScheduleItemInputSchema).min(1).max(10),
});
export type UpdateSchedulesInput = z.infer<typeof updateSchedulesInputSchema>;

export const dailySummaryDtoSchema = z.object({
  generatedAt: z.string(),
  totalJobs: z.number().int().min(0),
  newJobsLast24h: z.number().int().min(0),
  applicationsReadyForReview: z.number().int().min(0),
  applicationsSubmitted: z.number().int().min(0),
  interviewsScheduled: z.number().int().min(0),
  followUpsDue: z.number().int().min(0),
  followUpsStopped: z.number().int().min(0),
  sheetsConflicts: z.number().int().min(0),
});
export type DailySummaryDto = z.infer<typeof dailySummaryDtoSchema>;

export const schedulerOverviewDtoSchema = z.object({
  redisStatus: z.enum(["connected", "disconnected", "not_configured"]),
  workerOnline: z.boolean(),
  activeEngine: z.enum(["bullmq", "node-cron", "offline-fallback"]),
  lastHealthCheckAt: z.string(),
  workerError: z.string().nullable(),
  schedules: z.array(scheduledJobDtoSchema),
  dailySummary: dailySummaryDtoSchema,
});
export type SchedulerOverviewDto = z.infer<typeof schedulerOverviewDtoSchema>;

export const updateResumeSchema = z.object({
  versionLabel: z.string().trim().min(1).max(80).optional(),
  structuredData: resumeStructuredDataSchema.optional(),
  verificationStatus: resumeVerificationStatusSchema.optional(),
});

export type UpdateResumeInput = z.infer<typeof updateResumeSchema>;

export const ctcSchema = z.object({
  amount: z.number().min(0).nullable().default(null),
  currency: z.string().trim().min(1).max(10).default("INR"),
  display: z.string().trim().max(60).default("Not Disclosed"),
});

export const candidateProfileInputSchema = z.object({
  fullName: z.string().trim().min(1, "Full name is required").max(120),
  email: z.string().trim().email("Valid email is required"),
  mobileNumber: z.string().trim().max(30).default(""),
  currentLocation: z.string().trim().max(120).default(""),
  totalProfessionalExperienceYears: z.number().min(0).max(60).default(0),
  skills: categorizedSkillsSchema,
  currentCtc: ctcSchema,
  expectedCtc: ctcSchema,
  noticePeriodDays: z.number().int().min(0).max(365).default(0),
  availability: z.string().trim().max(120).default("Immediate"),
  portfolioUrl: z.string().trim().max(300).default(""),
  linkedinUrl: z.string().trim().max(300).default(""),
  githubUrl: z.string().trim().max(300).default(""),
  workAuthorization: z.string().trim().max(120).default(""),
});

export type CandidateProfileInput = z.infer<typeof candidateProfileInputSchema>;

export const candidateProfileDtoSchema = candidateProfileInputSchema.extend({
  _id: z.string(),
  verifiedAt: z.string().nullable(),
  updatedAt: z.string(),
});

export type CandidateProfileDto = z.infer<typeof candidateProfileDtoSchema>;

export const workModeSchema = z.enum(["Remote", "Hybrid", "Onsite"]);
export const employmentTypeSchema = z.enum(["Full-time", "Contract", "Part-time", "Internship"]);

export const matchingWeightsSchema = z
  .object({
    skills: z.number().min(0).max(100),
    experience: z.number().min(0).max(100),
    location: z.number().min(0).max(100),
    role: z.number().min(0).max(100),
    salary: z.number().min(0).max(100),
  })
  .refine((w) => w.skills + w.experience + w.location + w.role + w.salary === 100, {
    message: "Matching weights must sum to exactly 100%.",
  });

export const permissionsConfigSchema = z.object({
  readAnalyze: z.boolean().default(true),
  prepareApplication: z.boolean().default(true),
  fillForm: z.boolean().default(false),
  submitApplication: z.boolean().default(false),
  createGmailDraft: z.boolean().default(true),
  createWhatsappDraft: z.boolean().default(true),
  syncSheets: z.boolean().default(true),
  runScheduledSearch: z.boolean().default(false),
});

export const preferencesInputSchema = z.object({
  preferredRoles: z.array(z.string()).default([]),
  preferredIndustries: z.array(z.string()).default([]),
  preferredLocations: z.array(z.string()).default([]),
  workModes: z.array(workModeSchema).default(["Remote", "Hybrid"]),
  relocationWilling: z.boolean().default(false),
  employmentTypes: z.array(employmentTypeSchema).default(["Full-time"]),
  preferredCompanies: z.array(z.string()).default([]),
  excludedCompanies: z.array(z.string()).default([]),
  minimumMatchingScore: z.number().int().min(0).max(100).default(65),
  maxJobsDaily: z.number().int().min(1).max(200).default(25),
  matchingWeights: matchingWeightsSchema.default({
    skills: 40,
    experience: 25,
    location: 15,
    role: 10,
    salary: 10,
  }),
  permissions: permissionsConfigSchema.default({
    readAnalyze: true,
    prepareApplication: true,
    fillForm: false,
    submitApplication: false,
    createGmailDraft: true,
    createWhatsappDraft: true,
    syncSheets: true,
    runScheduledSearch: false,
  }),
});

export type PreferencesInput = z.infer<typeof preferencesInputSchema>;

export const preferencesDtoSchema = preferencesInputSchema.extend({
  _id: z.string(),
  updatedAt: z.string(),
});

export type PreferencesDto = z.infer<typeof preferencesDtoSchema>;

export const DASHBOARD_MODULES: ModuleReadiness[] = [
  {
    id: "dashboard",
    title: "Dashboard",
    path: "/",
    targetPhase: 1,
    status: "active",
    summary: "System health, MongoDB connectivity, and phased capability readiness.",
  },
  {
    id: "job-search",
    title: "Job Search",
    path: "/job-search",
    targetPhase: 4,
    status: "active",
    summary: "Authorized ATS discovery (Greenhouse, Lever) and job alert/manual imports.",
  },
  {
    id: "all-jobs",
    title: "All Jobs",
    path: "/jobs",
    targetPhase: 4,
    status: "active",
    summary: "Normalized, deduplicated job database with filters and availability status.",
  },
  {
    id: "job-details",
    title: "Job Details",
    path: "/jobs/details",
    targetPhase: 4,
    status: "active",
    summary: "Full job specification, match breakdown, and application actions.",
  },
  {
    id: "company-research",
    title: "Company Research",
    path: "/companies",
    targetPhase: 6,
    status: "active",
    summary: "Verified public company intelligence and suspicious-employer alerts.",
  },
  {
    id: "hr-contacts",
    title: "HR Contacts",
    path: "/contacts",
    targetPhase: 6,
    status: "active",
    summary: "Verified public recruitment contacts with anti-guessing safeguards.",
  },
  {
    id: "application-queue",
    title: "Application Queue",
    path: "/applications/queue",
    targetPhase: 9,
    status: "active",
    summary: "Prepared cover letters, screening answers, and human review packages.",
  },
  {
    id: "applied-jobs",
    title: "Applied Jobs",
    path: "/applications/applied",
    targetPhase: 10,
    status: "active",
    summary: "Confirmed submitted applications and recruiter outcome tracking.",
  },
  {
    id: "resume-manager",
    title: "Resume Manager",
    path: "/resumes",
    targetPhase: 2,
    status: "active",
    summary: "PDF resume upload, local extraction, versioning, and approval gate.",
  },
  {
    id: "candidate-profile",
    title: "Candidate Profile",
    path: "/profile",
    targetPhase: 2,
    status: "active",
    summary: "Editable canonical candidate details, CTC, notice period, and job preferences.",
  },
  {
    id: "gmail-drafts",
    title: "Gmail Drafts",
    path: "/drafts/gmail",
    targetPhase: 11,
    status: "active",
    summary: "Personalized Gmail drafts (gmail.compose) with resume attachments.",
  },
  {
    id: "whatsapp-drafts",
    title: "WhatsApp Drafts",
    path: "/drafts/whatsapp",
    targetPhase: 12,
    status: "active",
    summary: "Verified recruitment phone drafts with official wa.me click-to-chat links.",
  },
  {
    id: "interview-tracker",
    title: "Interview Tracker",
    path: "/interviews",
    targetPhase: 14,
    status: "active",
    summary: "Interview schedule, round tracking, and AI-generated prep topics.",
  },
  {
    id: "follow-up-tracker",
    title: "Follow-up Tracker",
    path: "/follow-ups",
    targetPhase: 14,
    status: "active",
    summary: "Due follow-up reminders with auto-stop on rejected/withdrawn roles.",
  },
  {
    id: "google-sheets",
    title: "Google Sheets Integration",
    path: "/integrations/google-sheets",
    targetPhase: 5,
    status: "active",
    summary: "OAuth connection, 10-tab tracker creation, and Mongo-to-Sheets sync.",
  },
  {
    id: "browser-connections",
    title: "Browser Connections",
    path: "/integrations/browser",
    targetPhase: 8,
    status: "active",
    summary: "Dedicated Playwright profiles, manual logins, and domain allowlists.",
  },
  {
    id: "agent-permissions",
    title: "Agent Permissions",
    path: "/permissions",
    targetPhase: 8,
    status: "active",
    summary: "Backend capability toggles, Review Mode defaults, and approval rules.",
  },
  {
    id: "execution-logs",
    title: "Execution Logs",
    path: "/logs",
    targetPhase: 13,
    status: "active",
    summary: "Agent run history, sanitized error summaries, and security audit trail.",
  },
  {
    id: "analytics",
    title: "Analytics",
    path: "/analytics",
    targetPhase: 15,
    status: "planned",
    summary: "Conversion funnel, match distributions, and source performance charts.",
  },
  {
    id: "settings",
    title: "Settings",
    path: "/settings",
    targetPhase: 15,
    status: "planned",
    summary: "Workspace preferences, schedules, integration readiness, and data deletion.",
  },
];
