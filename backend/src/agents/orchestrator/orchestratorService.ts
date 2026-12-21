import {
  createAndResearchCompanyInputSchema,
  generateGmailDraftInputSchema,
  generateWhatsappDraftInputSchema,
  fillBrowserFormInputSchema,
  preferencesInputSchema,
  prepareApplicationInputSchema,
  type AgentRunDto,
  type AgentRunStep,
  type ApprovalDto,
  type DecideApprovalInput,
  type OrchestratorRunInput,
  type OrchestratorState,
} from "@careerpilot/shared";
import mongoose, { type Types } from "mongoose";
import { fillBrowserApplicationForm } from "../../integrations/browser/browserFormAssistant.js";
import { generateGmailDraftForJob } from "../../integrations/google/gmailDraftAgent.js";
import { synchronizeJobsWithSheets } from "../../integrations/google/sheetsSyncService.js";
import {
  AgentRunModel,
  generateNextExecutionId,
  toAgentRunDto,
  type AgentRunDocument,
} from "../../models/AgentRun.js";
import { ApplicationModel } from "../../models/Application.js";
import { ApprovalModel, type ApprovalDocument } from "../../models/Approval.js";
import { recordAuditLog } from "../../models/AuditLog.js";
import { CandidateProfileModel } from "../../models/CandidateProfile.js";
import { CompanyModel } from "../../models/Company.js";
import { IntegrationModel } from "../../models/Integration.js";
import { JobModel } from "../../models/Job.js";
import { JobMatchModel } from "../../models/JobMatch.js";
import { PreferencesModel } from "../../models/Preferences.js";
import { ResumeModel } from "../../models/Resume.js";
import { UserModel } from "../../models/User.js";
import { AppError } from "../../utils/AppError.js";
import type { SafeFetchOptions } from "../../utils/urlSecurity.js";
import { discoverJobsFromSources, importJobAlert } from "../discovery/jobDiscoveryService.js";
import { evaluateJobMatchesBatch } from "../matching/jobMatchingAgent.js";
import { generateWhatsappDraftForJob } from "../outreach/whatsappDraftAgent.js";
import { prepareApplicationPackage } from "../preparation/applicationPrepAgent.js";
import { createOrResearchCompany, runCompanyResearch } from "../research/companyResearchAgent.js";

let fetchOptionsOverrideForTests: SafeFetchOptions | undefined;

export function setOrchestratorFetchOptionsForTests(options?: SafeFetchOptions): void {
  fetchOptionsOverrideForTests = options;
}

/**
 * Strips bearer tokens, Google/Gemini API keys, passwords, cookies, and OAuth strings
 * from error summaries before persistence or display.
 */
export function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "Unknown error");
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "[REDACTED_API_KEY]")
    .replace(/ya29\.[0-9A-Za-z_-]{10,}/g, "[REDACTED_OAUTH_TOKEN]")
    .replace(/(password|secret|token|cookie|api[_-]?key)\s*[:=]\s*\S+/gi, "$1=[REDACTED]")
    .slice(0, 400);
}

export function toApprovalDto(doc: ApprovalDocument): ApprovalDto {
  return {
    _id: String(doc._id),
    actionType: doc.actionType,
    targetEntityType: doc.targetEntityType,
    targetEntityId: doc.targetEntityId,
    status: doc.status,
    requestedAt: doc.requestedAt.toISOString(),
    decidedAt: doc.decidedAt ? doc.decidedAt.toISOString() : null,
    decisionNotes: doc.decisionNotes ?? "",
    expiresAt: doc.expiresAt ? doc.expiresAt.toISOString() : null,
  };
}

async function isEmergencyStopped(userId: Types.ObjectId): Promise<boolean> {
  const user = await UserModel.findById(userId).select("emergencyStopActive").lean();
  return Boolean(user?.emergencyStopActive);
}

function pushStep(
  run: AgentRunDocument,
  step: OrchestratorState,
  agentName: string,
  status: AgentRunStep["status"],
  summary: string,
  startedAt: Date,
): void {
  run.currentState = step;
  run.steps.push({
    step,
    agentName,
    status,
    summary: sanitizeErrorMessage(summary),
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
  });
}

async function abortIfEmergencyStopped(run: AgentRunDocument): Promise<boolean> {
  if (!(await isEmergencyStopped(run.userId))) {
    return false;
  }
  const now = new Date();
  pushStep(
    run,
    "Aborted",
    "SecurityPolicyValidator",
    "blocked",
    "Emergency Stop active — orchestrator run aborted immediately.",
    now,
  );
  run.executionStatus = "Aborted";
  run.sanitizedErrorSummary = "Aborted by Emergency Stop.";
  run.endTime = now;
  await run.save();

  await recordAuditLog({
    actor: "Orchestrator",
    action: "ORCHESTRATOR_RUN_ABORTED",
    resourceType: "agentRun",
    resourceId: run.executionId,
    outcome: "Blocked",
    metadata: { reason: "Emergency Stop active" },
  });
  return true;
}

export async function runOrchestratorPipeline(
  userId: Types.ObjectId,
  input: OrchestratorRunInput,
): Promise<AgentRunDto> {
  const executionId = await generateNextExecutionId();
  const fetchOptions = fetchOptionsOverrideForTests;
  const startTime = new Date();

  const platformLabel =
    input.greenhouseBoards.length > 0 || input.leverSites.length > 0
      ? [
          input.greenhouseBoards.length > 0 ? "Greenhouse" : null,
          input.leverSites.length > 0 ? "Lever" : null,
          input.manualAlertText ? "JobAlert" : null,
        ]
          .filter(Boolean)
          .join(", ")
      : input.manualAlertText
        ? "JobAlert"
        : (input.browserPlatform ?? "Workspace Pipeline");

  const run = await AgentRunModel.create({
    userId,
    executionId,
    agentName: "OrchestratorService",
    platform: platformLabel,
    taskName: input.taskName,
    triggerType: input.triggerType,
    currentState: "ValidateContext",
    startTime,
    executionStatus: "Running",
    sheetsSyncStatus: input.syncSheets ? "Pending" : "Skipped",
    notes: input.notes,
  });

  await recordAuditLog({
    actor: input.triggerType === "Scheduled" ? "Scheduler" : "Orchestrator",
    action: "ORCHESTRATOR_RUN_STARTED",
    resourceType: "agentRun",
    resourceId: executionId,
    outcome: "Allowed",
    metadata: {
      triggerType: input.triggerType,
      taskName: input.taskName,
      platform: platformLabel,
    },
  });

  const errorNotes: string[] = [];

  try {
    // Stage 1: Validate Context (Approved Resume, Profile, Preferences, Emergency Stop)
    const stage1Start = new Date();
    if (await abortIfEmergencyStopped(run)) {
      return toAgentRunDto(run);
    }

    const [resume, profile, prefsDoc] = await Promise.all([
      ResumeModel.findOne({ userId, isActiveApproved: true, verificationStatus: "Approved" }),
      CandidateProfileModel.findOne({ userId }),
      PreferencesModel.findOne({ userId }),
    ]);

    const prefs = prefsDoc ?? (await PreferencesModel.create({ userId }));
    const permissions = prefs.permissions ?? preferencesInputSchema.parse({}).permissions;

    if (!resume || !profile) {
      pushStep(
        run,
        "Blocked",
        "SecurityPolicyValidator",
        "blocked",
        !resume
          ? "Blocked: An active approved resume is required before orchestrated runs."
          : "Blocked: Candidate profile must exist before orchestrated runs.",
        stage1Start,
      );
      run.executionStatus = "Failed";
      run.currentState = "Blocked";
      run.sanitizedErrorSummary = !resume
        ? "Missing active approved resume."
        : "Missing verified candidate profile.";
      run.endTime = new Date();
      await run.save();

      await recordAuditLog({
        actor: "Orchestrator",
        action: "ORCHESTRATOR_RUN_BLOCKED",
        resourceType: "agentRun",
        resourceId: executionId,
        outcome: "Blocked",
        metadata: { reason: run.sanitizedErrorSummary },
      });
      return toAgentRunDto(run);
    }

    pushStep(
      run,
      "ValidateContext",
      "SecurityPolicyValidator",
      "completed",
      `Validated approved resume ${resume.versionLabel}, profile for ${profile.fullName}, Review Mode active.`,
      stage1Start,
    );
    await run.save();

    // Stage 2: Job Discovery & Deduplication
    const stage2Start = new Date();
    if (await abortIfEmergencyStopped(run)) return toAgentRunDto(run);

    let discoveredCreated = 0;
    let discoveredUpdated = 0;
    const discoveryErrors: string[] = [];

    const hasAtsSources = input.greenhouseBoards.length > 0 || input.leverSites.length > 0;
    if (hasAtsSources) {
      const atsSummary = await discoverJobsFromSources(
        userId,
        {
          greenhouseBoards: input.greenhouseBoards,
          leverCompanies: input.leverSites.map((handle) => ({ handle, region: "us" as const })),
          careerPageUrls: [],
          maxJobs: input.maxJobsToDiscover ?? prefs.maxJobsDaily,
        },
        fetchOptions,
      );
      discoveredCreated += atsSummary.created;
      discoveredUpdated += atsSummary.updated;
      discoveryErrors.push(...atsSummary.errors);
    }

    if (input.manualAlertText && input.manualAlertText.trim().length >= 10) {
      const alertSummary = await importJobAlert(userId, {
        source: "JobAlert",
        content: input.manualAlertText,
      });
      discoveredCreated += alertSummary.created;
      discoveredUpdated += alertSummary.updated;
      discoveryErrors.push(...alertSummary.errors);
    }

    run.metrics.jobsDiscovered = discoveredCreated;
    if (discoveryErrors.length > 0) {
      errorNotes.push(...discoveryErrors.map((e) => sanitizeErrorMessage(e)));
    }

    pushStep(
      run,
      "DiscoverJobs",
      "JobDiscoveryAgent",
      hasAtsSources || Boolean(input.manualAlertText?.trim()) ? "completed" : "skipped",
      hasAtsSources || Boolean(input.manualAlertText?.trim())
        ? `Created ${discoveredCreated} new job(s), updated ${discoveredUpdated} duplicate(s).`
        : "No external ATS boards or job alert text supplied; proceeding with existing backlog.",
      stage2Start,
    );
    await run.save();

    // Stage 3: Public Company Research (create/link unlinked discovered jobs + research existing pending)
    const stage3Start = new Date();
    if (await abortIfEmergencyStopped(run)) return toAgentRunDto(run);

    const researchedCompanyIds = new Set<string>();
    let researchedCount = 0;

    const unlinkedJobs = await JobModel.find({
      userId,
      companyId: null,
    })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();

    const seenCompanyNames = new Set<string>();
    for (const job of unlinkedJobs) {
      if (researchedCount >= 10) break;
      const trimmedName = job.companyName?.trim();
      if (!trimmedName || seenCompanyNames.has(trimmedName.toLowerCase())) continue;
      seenCompanyNames.add(trimmedName.toLowerCase());

      if (await abortIfEmergencyStopped(run)) return toAgentRunDto(run);
      try {
        const companyDto = await createOrResearchCompany(
          userId,
          createAndResearchCompanyInputSchema.parse({
            companyName: trimmedName,
            officialWebsite:
              job.companyWebsite && job.companyWebsite !== "Not Available"
                ? job.companyWebsite
                : undefined,
            careersPage:
              job.companyCareersPage && job.companyCareersPage !== "Not Available"
                ? job.companyCareersPage
                : undefined,
            runPublicResearch: true,
          }),
          fetchOptions,
        );
        researchedCompanyIds.add(companyDto._id);
        researchedCount += 1;
      } catch (err) {
        errorNotes.push(`Research(${trimmedName}): ${sanitizeErrorMessage(err)}`);
      }
    }

    if (researchedCount < 10) {
      const companiesToResearch = await CompanyModel.find({
        userId,
        verificationStatus: { $in: ["Needs Verification", "Insufficient Data"] },
      })
        .sort({ createdAt: -1 })
        .limit(10);

      for (const company of companiesToResearch) {
        if (researchedCount >= 10) break;
        if (researchedCompanyIds.has(String(company._id))) continue;
        if (await abortIfEmergencyStopped(run)) return toAgentRunDto(run);
        try {
          await runCompanyResearch(userId, String(company._id), {}, fetchOptions);
          researchedCompanyIds.add(String(company._id));
          researchedCount += 1;
        } catch (err) {
          errorNotes.push(`Research(${company.companyName}): ${sanitizeErrorMessage(err)}`);
        }
      }
    }
    run.metrics.companiesResearched = researchedCount;

    pushStep(
      run,
      "ResearchAndContacts",
      "CompanyResearchAgent",
      researchedCount > 0 ? "completed" : "skipped",
      researchedCount > 0
        ? `Researched ${researchedCount} company record(s).`
        : "All existing companies already researched.",
      stage3Start,
    );
    await run.save();

    // Stage 4: Job Matching (40/25/15/10/10 weights)
    const stage4Start = new Date();
    if (await abortIfEmergencyStopped(run)) return toAgentRunDto(run);

    if (!permissions.readAnalyze) {
      pushStep(
        run,
        "ScoreMatches",
        "JobMatchingAgent",
        "blocked",
        "Skipped scoring: readAnalyze permission is disabled.",
        stage4Start,
      );
    } else {
      const matchSummary = await evaluateJobMatchesBatch(userId, {
        onlyUnscored: true,
        limit: Math.min(prefs.maxJobsDaily, 50),
        useAiInsights: false,
      });
      run.metrics.jobsAnalyzed = matchSummary.evaluated;
      if (matchSummary.errors.length > 0) {
        errorNotes.push(...matchSummary.errors.map((e) => sanitizeErrorMessage(e)));
      }
      pushStep(
        run,
        "ScoreMatches",
        "JobMatchingAgent",
        "completed",
        `Scored ${matchSummary.evaluated} unscored job(s) (${matchSummary.skipped} already scored).`,
        stage4Start,
      );
    }
    await run.save();

    // Stage 5: Application Preparation (respecting minimumMatchingScore, daily cap & permissions)
    const stage5Start = new Date();
    if (await abortIfEmergencyStopped(run)) return toAgentRunDto(run);

    const preparedApplicationIds: string[] = [];
    const preparedJobIds: string[] = [];

    if (!permissions.prepareApplication || input.maxApplicationsToPrepare === 0) {
      pushStep(
        run,
        "PrepareApplications",
        "ApplicationPreparationAgent",
        permissions.prepareApplication ? "skipped" : "blocked",
        permissions.prepareApplication
          ? "Application preparation skipped (maxApplicationsToPrepare=0)."
          : "Blocked: prepareApplication permission is disabled.",
        stage5Start,
      );
    } else {
      const prepCap = Math.min(input.maxApplicationsToPrepare, prefs.maxJobsDaily);
      const existingApps = await ApplicationModel.find({
        userId,
        applicationStatus: { $ne: "Withdrawn" },
      })
        .select("jobId")
        .lean();
      const alreadyPreppedJobIds = new Set(existingApps.map((a) => String(a.jobId)));

      const eligibleMatches = await JobMatchModel.find({
        userId,
        resumeId: resume._id,
        overallScore: { $gte: prefs.minimumMatchingScore },
        eligibilityStatus: { $ne: "Excluded" },
      })
        .sort({ overallScore: -1, evaluatedAt: -1 })
        .limit(prepCap * 3)
        .lean();

      for (const match of eligibleMatches) {
        if (preparedApplicationIds.length >= prepCap) break;
        if (alreadyPreppedJobIds.has(String(match.jobId))) continue;
        if (await abortIfEmergencyStopped(run)) return toAgentRunDto(run);

        const job = await JobModel.findOne({
          _id: match.jobId,
          userId,
          jobAvailability: { $ne: "Closed" },
        }).lean();
        if (!job) continue;

        try {
          const appDto = await prepareApplicationPackage(
            userId,
            String(job._id),
            prepareApplicationInputSchema.parse({ useAiDraft: false }),
          );
          preparedApplicationIds.push(appDto._id);
          preparedJobIds.push(String(job._id));
          alreadyPreppedJobIds.add(String(job._id));
        } catch (err) {
          errorNotes.push(`Prep(${job.internalJobId}): ${sanitizeErrorMessage(err)}`);
        }
      }

      run.metrics.applicationsPrepared = preparedApplicationIds.length;
      pushStep(
        run,
        "PrepareApplications",
        "ApplicationPreparationAgent",
        preparedApplicationIds.length > 0 ? "completed" : "skipped",
        `Prepared ${preparedApplicationIds.length} application package(s) meeting >= ${prefs.minimumMatchingScore}% match threshold.`,
        stage5Start,
      );
    }
    await run.save();

    // Stage 6: Human Review & Approval Pause Gate
    const stage6Start = new Date();
    if (await abortIfEmergencyStopped(run)) return toAgentRunDto(run);

    const pendingApps = await ApplicationModel.find({
      userId,
      applicationStatus: { $in: ["Ready for Review", "Needs Clarification"] },
    }).lean();

    const approvalIds: string[] = [];
    for (const app of pendingApps) {
      let approval = await ApprovalModel.findOne({
        userId,
        actionType: "SubmitApplication",
        targetEntityType: "application",
        targetEntityId: String(app._id),
        status: { $in: ["Pending", "Approved"] },
      });

      if (!approval && app.applicationStatus === "Ready for Review") {
        approval = await ApprovalModel.create({
          userId,
          actionType: "SubmitApplication",
          targetEntityType: "application",
          targetEntityId: String(app._id),
          status: "Pending",
          requestedAt: new Date(),
        });
      }

      if (approval && approval.status === "Pending") {
        approvalIds.push(String(approval._id));
      }
    }

    run.pendingApprovalIds = approvalIds;
    const pausedForHumanReview = approvalIds.length > 0 || pendingApps.length > 0;

    pushStep(
      run,
      "AwaitUserReview",
      "SecurityPolicyValidator",
      pausedForHumanReview ? "paused" : "completed",
      pausedForHumanReview
        ? `Paused in Review Mode with ${approvalIds.length} pending human approval(s); external auto-submission blocked.`
        : "No pending review packages awaiting approval.",
      stage6Start,
    );
    await run.save();

    // Stage 7: Optional Communication Drafts (Gmail & WhatsApp — never auto-sent)
    const stage7Start = new Date();
    if (await abortIfEmergencyStopped(run)) return toAgentRunDto(run);

    let emailDraftCount = 0;
    let waDraftCount = 0;
    const targetDraftJobs = preparedJobIds.slice(0, 5);

    if (input.createGmailDrafts && permissions.createGmailDraft && targetDraftJobs.length > 0) {
      for (const jobId of targetDraftJobs) {
        if (await abortIfEmergencyStopped(run)) return toAgentRunDto(run);
        try {
          await generateGmailDraftForJob(
            userId,
            jobId,
            generateGmailDraftInputSchema.parse({
              attachResume: true,
              createInGmail: true,
            }),
          );
          emailDraftCount += 1;
        } catch (err) {
          errorNotes.push(`GmailDraft: ${sanitizeErrorMessage(err)}`);
        }
      }
    }

    if (
      input.createWhatsappDrafts &&
      permissions.createWhatsappDraft &&
      targetDraftJobs.length > 0
    ) {
      for (const jobId of targetDraftJobs) {
        if (await abortIfEmergencyStopped(run)) return toAgentRunDto(run);
        try {
          await generateWhatsappDraftForJob(
            userId,
            jobId,
            generateWhatsappDraftInputSchema.parse({}),
          );
          waDraftCount += 1;
        } catch (err) {
          errorNotes.push(`WhatsAppDraft: ${sanitizeErrorMessage(err)}`);
        }
      }
    }

    run.metrics.emailDraftsCreated = emailDraftCount;
    run.metrics.whatsappDraftsCreated = waDraftCount;

    const draftsRequested = input.createGmailDrafts || input.createWhatsappDrafts;
    pushStep(
      run,
      "CreateCommsDrafts",
      "CommunicationDraftAgents",
      draftsRequested && (emailDraftCount > 0 || waDraftCount > 0) ? "completed" : "skipped",
      draftsRequested
        ? `Created ${emailDraftCount} Gmail draft(s) and ${waDraftCount} WhatsApp wa.me draft(s) (never auto-sent).`
        : "Outreach drafting not enabled for this run.",
      stage7Start,
    );
    await run.save();

    // Stage 8: Optional Browser Form Assistance (pauses before final submit)
    const stage8Start = new Date();
    if (await abortIfEmergencyStopped(run)) return toAgentRunDto(run);

    let browserFilledCount = 0;
    if (input.fillBrowserForms && input.browserPlatform && preparedApplicationIds.length > 0) {
      if (!permissions.fillForm) {
        pushStep(
          run,
          "BrowserFormAssist",
          "BrowserFormAssistant",
          "blocked",
          "Blocked: fillForm permission is disabled.",
          stage8Start,
        );
      } else if (
        input.browserPlatform !== "browser_mock" &&
        input.browserPlatform !== "browser_ats"
      ) {
        pushStep(
          run,
          "BrowserFormAssist",
          "BrowserFormAssistant",
          "blocked",
          `Blocked: "${input.browserPlatform}" does not permit automated form filling.`,
          stage8Start,
        );
      } else {
        const permittedPlatform = input.browserPlatform;
        for (const appId of preparedApplicationIds.slice(0, 3)) {
          if (await abortIfEmergencyStopped(run)) return toAgentRunDto(run);
          try {
            const fillResult = await fillBrowserApplicationForm(
              userId,
              appId,
              fillBrowserFormInputSchema.parse({
                platform: permittedPlatform,
                submit: false,
                headless: true,
              }),
            );
            if (fillResult.filledFields.length > 0) {
              browserFilledCount += 1;
            }
          } catch (err) {
            errorNotes.push(`BrowserAssist: ${sanitizeErrorMessage(err)}`);
          }
        }
        run.metrics.browserFormsFilled = browserFilledCount;
        pushStep(
          run,
          "BrowserFormAssist",
          "BrowserFormAssistant",
          browserFilledCount > 0 ? "completed" : "paused",
          `Assisted ${browserFilledCount} form fill(s) on ${input.browserPlatform} (paused at Review Gate).`,
          stage8Start,
        );
      }
    } else {
      pushStep(
        run,
        "BrowserFormAssist",
        "BrowserFormAssistant",
        "skipped",
        "Browser form assistance not requested for this run.",
        stage8Start,
      );
    }
    await run.save();

    // Stage 9: Finalize Run State + Google Sheets Synchronization
    const stage9Start = new Date();
    if (await abortIfEmergencyStopped(run)) return toAgentRunDto(run);

    run.executionStatus = pausedForHumanReview ? "Paused" : "Completed";
    run.currentState = pausedForHumanReview ? "Paused" : "Completed";
    run.endTime = new Date();
    run.sanitizedErrorSummary = sanitizeErrorMessage(errorNotes.slice(0, 4).join(" | "));
    await run.save();

    if (input.syncSheets && permissions.syncSheets) {
      const googleInt = await IntegrationModel.findOne({ userId, provider: "google" }).lean();
      if (googleInt?.status === "Connected" && googleInt.spreadsheetConfig?.spreadsheetId) {
        try {
          run.sheetsSyncStatus = "Synced";
          await run.save();
          const syncRes = await synchronizeJobsWithSheets(userId);
          run.sheetsSyncStatus = syncRes.conflictsDetected > 0 ? "Conflicts" : "Synced";
          pushStep(
            run,
            "SyncSheets",
            "GoogleSheetsSyncAgent",
            "completed",
            `Synced tracker (${syncRes.pushedCreated} created, ${syncRes.pushedUpdated} updated).`,
            stage9Start,
          );
        } catch (err) {
          const cleanErr = sanitizeErrorMessage(err);
          run.sheetsSyncStatus = "Failed";
          errorNotes.push(`SheetsSync: ${cleanErr}`);
          run.sanitizedErrorSummary = sanitizeErrorMessage(errorNotes.slice(0, 4).join(" | "));
          pushStep(
            run,
            "SyncSheets",
            "GoogleSheetsSyncAgent",
            "failed",
            `Sheets sync deferred: ${cleanErr}`,
            stage9Start,
          );
        }
      } else {
        run.sheetsSyncStatus = "Not Connected";
        pushStep(
          run,
          "SyncSheets",
          "GoogleSheetsSyncAgent",
          "skipped",
          "Google Sheets not connected; skipped sync.",
          stage9Start,
        );
      }
    } else {
      run.sheetsSyncStatus = "Skipped";
      pushStep(
        run,
        "SyncSheets",
        "GoogleSheetsSyncAgent",
        "skipped",
        "Sheets sync disabled or skipped by request.",
        stage9Start,
      );
    }

    run.currentState = pausedForHumanReview ? "Paused" : "Completed";
    await run.save();

    await recordAuditLog({
      actor: input.triggerType === "Scheduled" ? "Scheduler" : "Orchestrator",
      action: pausedForHumanReview
        ? "ORCHESTRATOR_RUN_PAUSED_REVIEW"
        : "ORCHESTRATOR_RUN_COMPLETED",
      resourceType: "agentRun",
      resourceId: executionId,
      outcome: "Success",
      metadata: {
        executionStatus: run.executionStatus,
        metrics: run.metrics,
        sheetsSyncStatus: run.sheetsSyncStatus,
        pendingApprovals: approvalIds.length,
      },
    });

    return toAgentRunDto(run);
  } catch (err) {
    const cleanErr = sanitizeErrorMessage(err);
    const now = new Date();
    run.executionStatus = "Failed";
    run.currentState = "Failed";
    run.endTime = now;
    run.sanitizedErrorSummary = cleanErr;
    pushStep(run, "Failed", "OrchestratorService", "failed", cleanErr, now);
    await run.save();

    await recordAuditLog({
      actor: "Orchestrator",
      action: "ORCHESTRATOR_RUN_FAILED",
      resourceType: "agentRun",
      resourceId: executionId,
      outcome: "Error",
      metadata: { error: cleanErr },
    });

    return toAgentRunDto(run);
  }
}

export async function decideApprovalRecord(
  userId: Types.ObjectId,
  approvalId: string,
  input: DecideApprovalInput,
): Promise<ApprovalDto> {
  if (!mongoose.Types.ObjectId.isValid(approvalId)) {
    throw new AppError(400, "INVALID_APPROVAL_ID", "Invalid approval record identifier.");
  }

  const approval = await ApprovalModel.findOne({ _id: approvalId, userId });
  if (!approval) {
    throw new AppError(404, "APPROVAL_NOT_FOUND", "Approval record not found.");
  }

  approval.status = input.decision;
  approval.decidedAt = new Date();
  approval.decisionNotes = input.decisionNotes;
  await approval.save();

  if (approval.targetEntityType === "application") {
    const app = await ApplicationModel.findOne({ _id: approval.targetEntityId, userId });
    if (app) {
      app.approvalId = approval._id;
      await app.save();
    }
  }

  await recordAuditLog({
    actor: "User",
    action: input.decision === "Approved" ? "APPROVAL_GRANTED" : "APPROVAL_REJECTED",
    resourceType: "approval",
    resourceId: String(approval._id),
    outcome: input.decision === "Approved" ? "Allowed" : "Blocked",
    metadata: {
      actionType: approval.actionType,
      targetEntityType: approval.targetEntityType,
      targetEntityId: approval.targetEntityId,
    },
  });

  return toApprovalDto(approval);
}
