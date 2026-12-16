import crypto from "node:crypto";
import { z } from "zod";
import {
  categorizedSkillsSchema,
  preferencesInputSchema,
  resumeStructuredDataSchema,
} from "@careerpilot/shared";
import { CandidateProfileModel } from "../../../models/CandidateProfile.js";
import { PreferencesModel } from "../../../models/Preferences.js";
import { ResumeModel } from "../../../models/Resume.js";
import { getOrCreateLocalOwner } from "../../../models/User.js";
import { aiService, AiService } from "../aiExecutor.js";
import { getToolAssistantPrompt, PROMPT_VERSIONS } from "../promptManager.js";
import { AiToolRegistry, type PermissionKey } from "./toolRegistry.js";

const emptyObjectInputSchema = z.object({}).strict();

const getCandidateProfileOutputSchema = z.object({
  found: z.boolean(),
  profile: z
    .object({
      fullName: z.string(),
      currentLocation: z.string(),
      totalProfessionalExperienceYears: z.number(),
      skills: categorizedSkillsSchema,
      noticePeriodDays: z.number(),
      availability: z.string(),
      workAuthorization: z.string(),
      portfolioUrl: z.string(),
      linkedinUrl: z.string(),
      githubUrl: z.string(),
      verifiedAt: z.string().nullable(),
    })
    .nullable(),
});

const getApprovedResumeInputSchema = z
  .object({
    includeHighlights: z.boolean().default(true),
  })
  .strict();

const getApprovedResumeOutputSchema = z.object({
  found: z.boolean(),
  resume: z
    .object({
      versionLabel: z.string(),
      approvedAt: z.string().nullable(),
      parseSource: z.enum(["local-deterministic", "gemini-ai"]),
      structuredData: resumeStructuredDataSchema,
    })
    .nullable(),
});

const plannedToolInputSchema = z.object({}).passthrough();
const plannedToolOutputSchema = z.object({
  implemented: z.literal(false),
  message: z.string(),
});

function createPlannedToolDescriptor(options: {
  name: string;
  description: string;
  permissionRequirement: PermissionKey;
  targetPhase: number;
  readOnly: boolean;
  category: string;
}) {
  return {
    name: options.name,
    description: options.description,
    inputSchema: plannedToolInputSchema,
    outputSchema: plannedToolOutputSchema,
    parametersJsonSchema: { type: "object", properties: {}, additionalProperties: false },
    permissionRequirement: options.permissionRequirement,
    errorHandlingStrategy: "fail_closed" as const,
    auditMetadata: {
      readOnly: options.readOnly,
      category: options.category,
      targetPhase: options.targetPhase,
      status: "planned" as const,
    },
    execute: async () => ({
      implemented: false as const,
      message: `${options.name} activates in Phase ${options.targetPhase}.`,
    }),
  };
}

export function createCareerPilotToolRegistry(): AiToolRegistry {
  const registry = new AiToolRegistry();

  registry.register({
    name: "getCandidateProfile",
    description:
      "Read-only lookup of the candidate's verified profile (location, experience years, skills, availability, and links).",
    inputSchema: emptyObjectInputSchema,
    outputSchema: getCandidateProfileOutputSchema,
    parametersJsonSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    permissionRequirement: "readAnalyze",
    errorHandlingStrategy: "fail_closed",
    auditMetadata: {
      readOnly: true,
      category: "candidate_read",
      targetPhase: 3,
      status: "active",
    },
    execute: async (_args, context) => {
      const profile = await CandidateProfileModel.findOne({ userId: context.userId }).lean();
      if (!profile) {
        return { found: false, profile: null };
      }

      return {
        found: true,
        profile: {
          fullName: profile.fullName,
          currentLocation: profile.currentLocation,
          totalProfessionalExperienceYears: profile.totalProfessionalExperienceYears,
          skills: profile.skills,
          noticePeriodDays: profile.noticePeriodDays,
          availability: profile.availability,
          workAuthorization: profile.workAuthorization,
          portfolioUrl: profile.portfolioUrl,
          linkedinUrl: profile.linkedinUrl,
          githubUrl: profile.githubUrl,
          verifiedAt: profile.verifiedAt ? profile.verifiedAt.toISOString() : null,
        },
      };
    },
  });

  registry.register({
    name: "getApprovedResume",
    description:
      "Read-only lookup of the candidate's single Active Approved resume structured data (never returns unapproved drafts).",
    inputSchema: getApprovedResumeInputSchema,
    outputSchema: getApprovedResumeOutputSchema,
    parametersJsonSchema: {
      type: "object",
      properties: {
        includeHighlights: {
          type: "boolean",
          description: "Whether to include bullet highlights for experience and projects.",
        },
      },
      additionalProperties: false,
    },
    permissionRequirement: "readAnalyze",
    errorHandlingStrategy: "fail_closed",
    auditMetadata: {
      readOnly: true,
      category: "resume_read",
      targetPhase: 3,
      status: "active",
    },
    execute: async (args, context) => {
      const resume = await ResumeModel.findOne({
        userId: context.userId,
        isActiveApproved: true,
        verificationStatus: "Approved",
      }).lean();

      if (!resume) {
        return { found: false, resume: null };
      }

      const structuredData = args.includeHighlights
        ? resume.structuredData
        : {
            ...resume.structuredData,
            professionalExperience: resume.structuredData.professionalExperience.map((e) => ({
              ...e,
              highlights: [],
            })),
            projectsAndAchievements: resume.structuredData.projectsAndAchievements.map((p) => ({
              ...p,
              highlights: [],
            })),
          };

      return {
        found: true,
        resume: {
          versionLabel: resume.versionLabel,
          approvedAt: resume.approvedAt ? resume.approvedAt.toISOString() : null,
          parseSource: resume.parseSource,
          structuredData,
        },
      };
    },
  });

  // Future-phase tool descriptors registered explicitly as planned (fail-closed in Phase 3)
  registry.register(
    createPlannedToolDescriptor({
      name: "searchJobs",
      description: "Search permitted public ATS boards (Greenhouse, Lever) and imported jobs.",
      permissionRequirement: "readAnalyze",
      targetPhase: 4,
      readOnly: true,
      category: "job_discovery",
    }),
  );
  registry.register(
    createPlannedToolDescriptor({
      name: "syncGoogleSheets",
      description: "Synchronize MongoDB job records to the user's Google Sheets tracker.",
      permissionRequirement: "syncSheets",
      targetPhase: 5,
      readOnly: false,
      category: "sheets_sync",
    }),
  );
  registry.register(
    createPlannedToolDescriptor({
      name: "analyzeJob",
      description: "Compute explainable 40/25/15/10/10 compatibility score for a job.",
      permissionRequirement: "readAnalyze",
      targetPhase: 7,
      readOnly: true,
      category: "job_matching",
    }),
  );
  registry.register(
    createPlannedToolDescriptor({
      name: "prepareApplication",
      description: "Prepare tailored cover letter and screening Q&A package for review.",
      permissionRequirement: "prepareApplication",
      targetPhase: 9,
      readOnly: false,
      category: "application_prep",
    }),
  );
  registry.register(
    createPlannedToolDescriptor({
      name: "createEmailDraft",
      description: "Create a Gmail draft via gmail.compose without sending.",
      permissionRequirement: "createGmailDraft",
      targetPhase: 11,
      readOnly: false,
      category: "communication_draft",
    }),
  );
  registry.register(
    createPlannedToolDescriptor({
      name: "prepareWhatsAppDraft",
      description: "Generate an official wa.me click-to-chat draft URL for verified contacts.",
      permissionRequirement: "createWhatsappDraft",
      targetPhase: 12,
      readOnly: false,
      category: "communication_draft",
    }),
  );

  return registry;
}

export const defaultAiToolRegistry = createCareerPilotToolRegistry();

export async function runReadOnlyCandidateAssistant(
  question: string,
  options?: {
    service?: AiService;
    registry?: AiToolRegistry;
  },
) {
  const service = options?.service ?? aiService;
  const registry = options?.registry ?? defaultAiToolRegistry;
  const owner = await getOrCreateLocalOwner();
  const prefsDoc = await PreferencesModel.findOne({ userId: owner._id }).lean();
  const permissions = prefsDoc?.permissions ?? preferencesInputSchema.parse({}).permissions;

  const requestId = crypto.randomUUID();
  const activeToolNames = ["getCandidateProfile", "getApprovedResume"];
  const declarations = registry.toGeminiFunctionDeclarations(activeToolNames);
  const prompt = getToolAssistantPrompt();

  return service.executeWithTools({
    operationName: "assistant.read_only_tools",
    promptVersion: PROMPT_VERSIONS.TOOL_ASSISTANT ?? prompt.version,
    systemInstruction: prompt.systemInstruction,
    contents: question,
    functionDeclarations: declarations,
    allowedFunctionNames: activeToolNames,
    onToolCall: async (name, args) => {
      const result = await registry.executeToolCall(name, args, {
        userId: String(owner._id),
        permissions,
        requestId,
      });
      return { response: result };
    },
  });
}
