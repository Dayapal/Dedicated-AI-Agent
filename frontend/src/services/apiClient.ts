import type {
  AcceptAiProposalInput,
  AgentRunDto,
  AiExecutionMeta,
  AiStatusDto,
  AiToolDescriptorDto,
  ApiResponse,
  ApplicationDto,
  ApplicationQueueStatus,
  ApprovalDto,
  ApproveApplicationInput,
  AuditLogDto,
  AuthorizeBrowserInput,
  BatchEvaluateSummary,
  BrowserFormFillResult,
  BrowserNavigationCheckResult,
  BrowserPlatform,
  BrowserSessionDto,
  CandidateProfileDto,
  CandidateProfileInput,
  CheckBrowserNavigationInput,
  ClarifyApplicationInput,
  CommunicationDraftDto,
  CompanyDto,
  ConfirmSubmittedApplicationInput,
  CreateAndResearchCompanyInput,
  CreateFollowUpInput,
  CreateInterviewInput,
  CreateRecruiterContactInput,
  DecideApprovalInput,
  EmergencyStatusDto,
  EvaluateBatchMatchesInput,
  EvaluateMatchInput,
  FillBrowserFormInput,
  FollowUpDto,
  GenerateFollowUpDraftInput,
  GenerateGmailDraftInput,
  GenerateWhatsappDraftInput,
  HealthResponseData,
  InterviewDto,
  JobAlertImportInput,
  JobDiscoverInput,
  JobDto,
  JobIngestionSummary,
  JobListQuery,
  JobMatchDto,
  ManualJobImportInput,
  OrchestratorRunInput,
  PreferencesDto,
  PreferencesInput,
  PrepareApplicationInput,
  RecruiterContactDto,
  ResearchCompanyInput,
  ResolveSheetConflictInput,
  ResumeAiProposal,
  ResumeDto,
  ScheduledJobDto,
  SchedulerOverviewDto,
  SheetSyncConflictDto,
  SheetsStatusDto,
  SheetsSyncResultDto,
  SystemOverviewData,
  UpdateApplicationInput,
  UpdateBrowserPolicyInput,
  UpdateDraftStatusInput,
  UpdateFollowUpInput,
  UpdateInterviewInput,
  UpdateJobInput,
  UpdateResumeInput,
  UpdateSchedulesInput,
  VerifyBrowserInput,
  VerifyRecruiterContactInput,
} from "@careerpilot/shared";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

async function requestEnvelope<T>(
  path: string,
  init?: RequestInit,
): Promise<{ data: T; meta?: Record<string, unknown> }> {
  const isFormData = init?.body instanceof FormData;
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers ?? {}),
    },
    credentials: "include",
  });

  const payload = (await response.json()) as ApiResponse<T>;
  if (!payload.success) {
    throw new Error(payload.error.message || `API request failed (${response.status})`);
  }

  return { data: payload.data, meta: payload.meta };
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const { data } = await requestEnvelope<T>(path, init);
  return data;
}

export const apiClient = {
  getHealth: () => requestJson<HealthResponseData>("/health"),
  getSystemOverview: () => requestJson<SystemOverviewData>("/system/overview"),
  getAiStatus: () => requestJson<AiStatusDto>("/ai/status"),
  getAiTools: () => requestJson<AiToolDescriptorDto[]>("/ai/tools"),

  listResumes: () => requestJson<ResumeDto[]>("/resumes"),
  uploadResume: (file: File, versionLabel?: string) => {
    const form = new FormData();
    form.append("resume", file);
    if (versionLabel && versionLabel.trim()) {
      form.append("versionLabel", versionLabel.trim());
    }
    return requestJson<ResumeDto>("/resumes/upload", {
      method: "POST",
      body: form,
    });
  },
  parseResumeWithAi: (id: string) =>
    requestJson<{
      resume: ResumeDto;
      proposal: ResumeAiProposal;
      executionMeta: AiExecutionMeta;
    }>(`/resumes/${id}/parse`, {
      method: "POST",
      body: JSON.stringify({ acknowledgeExternalAi: true }),
    }),
  acceptResumeAiProposal: (id: string, input: AcceptAiProposalInput) =>
    requestJson<ResumeDto>(`/resumes/${id}/proposal/accept`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  rejectResumeAiProposal: (id: string) =>
    requestJson<ResumeDto>(`/resumes/${id}/proposal/reject`, {
      method: "POST",
    }),
  updateResume: (id: string, input: UpdateResumeInput) =>
    requestJson<ResumeDto>(`/resumes/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  activateResume: (id: string) =>
    requestJson<ResumeDto>(`/resumes/${id}/activate`, {
      method: "POST",
    }),
  deleteResume: (id: string) =>
    requestJson<{ deletedId: string }>(`/resumes/${id}`, {
      method: "DELETE",
    }),

  getProfile: () => requestJson<CandidateProfileDto | null>("/profile"),
  saveProfile: (input: CandidateProfileInput) =>
    requestJson<CandidateProfileDto>("/profile", {
      method: "PUT",
      body: JSON.stringify(input),
    }),

  getPreferences: () => requestJson<PreferencesDto>("/preferences"),
  savePreferences: (input: PreferencesInput) =>
    requestJson<PreferencesDto>("/preferences", {
      method: "PUT",
      body: JSON.stringify(input),
    }),

  listJobs: async (query: Partial<JobListQuery> = {}) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== "") {
        params.set(key, String(value));
      }
    }
    const qs = params.toString();
    const { data, meta } = await requestEnvelope<JobDto[]>(`/jobs${qs ? `?${qs}` : ""}`);
    return {
      jobs: data,
      meta: {
        page: Number(meta?.page ?? 1),
        limit: Number(meta?.limit ?? 20),
        total: Number(meta?.total ?? data.length),
        totalPages: Number(meta?.totalPages ?? 1),
      },
    };
  },
  getJob: (id: string) => requestJson<JobDto>(`/jobs/${encodeURIComponent(id)}`),
  discoverJobs: (input: JobDiscoverInput) =>
    requestJson<JobIngestionSummary>("/jobs/discover", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  importManualJob: (input: ManualJobImportInput) =>
    requestJson<{ job: JobDto; outcome: "created" | "updated"; warnings: string[] }>(
      "/jobs/import-manual",
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    ),
  importJobAlert: (input: JobAlertImportInput) =>
    requestJson<JobIngestionSummary>("/jobs/import-alert", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  verifyJobAvailability: (id: string) =>
    requestJson<{ job: JobDto; reason: string }>(
      `/jobs/${encodeURIComponent(id)}/verify-availability`,
      {
        method: "POST",
      },
    ),
  updateJob: (id: string, input: UpdateJobInput) =>
    requestJson<JobDto>(`/jobs/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  deleteJob: (id: string) =>
    requestJson<{ deletedId: string }>(`/jobs/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  getGoogleAuthUrl: () => requestJson<{ authUrl: string }>("/google/auth-url"),
  disconnectGoogle: () =>
    requestJson<{ disconnected: boolean }>("/google/disconnect", { method: "POST" }),
  getSheetsStatus: () => requestJson<SheetsStatusDto>("/sheets/status"),
  createTrackerSpreadsheet: () =>
    requestJson<{
      spreadsheetId: string;
      spreadsheetUrl: string;
      spreadsheetTitle: string;
      connectedAt: string;
    }>("/sheets/create", { method: "POST" }),
  connectExistingSpreadsheet: (spreadsheetId: string) =>
    requestJson<{
      spreadsheetId: string;
      spreadsheetUrl: string;
      spreadsheetTitle: string;
      connectedAt: string;
    }>("/sheets/connect", {
      method: "POST",
      body: JSON.stringify({ spreadsheetId }),
    }),
  syncSheetsNow: () => requestJson<SheetsSyncResultDto>("/sheets/sync-now", { method: "POST" }),
  listSheetsConflicts: () => requestJson<SheetSyncConflictDto[]>("/sheets/conflicts"),
  resolveSheetsConflict: (id: string, input: ResolveSheetConflictInput) =>
    requestJson<{ resolvedId: string; resolution: "keep_mongo" | "accept_sheet" }>(
      `/sheets/conflicts/${encodeURIComponent(id)}/resolve`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    ),

  listCompanies: (params?: { search?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set("search", params.search);
    if (params?.status) qs.set("status", params.status);
    const suffix = qs.toString();
    return requestJson<CompanyDto[]>(`/companies${suffix ? `?${suffix}` : ""}`);
  },
  createOrResearchCompany: (input: CreateAndResearchCompanyInput) =>
    requestJson<CompanyDto>("/companies", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  researchCompanyById: (id: string, input: ResearchCompanyInput = {}) =>
    requestJson<CompanyDto>(`/companies/${encodeURIComponent(id)}/research`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  deleteCompany: (id: string) =>
    requestJson<{ deletedId: string }>(`/companies/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  listContacts: (params?: { search?: string; status?: string; companyId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set("search", params.search);
    if (params?.status) qs.set("status", params.status);
    if (params?.companyId) qs.set("companyId", params.companyId);
    const suffix = qs.toString();
    return requestJson<RecruiterContactDto[]>(`/contacts${suffix ? `?${suffix}` : ""}`);
  },
  createOrUpdateContact: (input: CreateRecruiterContactInput) =>
    requestJson<{ contact: RecruiterContactDto; outcome: "created" | "updated" }>("/contacts", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  verifyContact: (id: string, input: VerifyRecruiterContactInput) =>
    requestJson<RecruiterContactDto>(`/contacts/${encodeURIComponent(id)}/verify`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  deleteContact: (id: string) =>
    requestJson<{ deletedId: string }>(`/contacts/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  listMatches: (params?: { classification?: string; minScore?: number }) => {
    const qs = new URLSearchParams();
    if (params?.classification) qs.set("classification", params.classification);
    if (params?.minScore !== undefined) qs.set("minScore", String(params.minScore));
    const suffix = qs.toString();
    return requestJson<JobMatchDto[]>(`/matches${suffix ? `?${suffix}` : ""}`);
  },
  getJobMatch: (jobId: string) => requestJson<JobMatchDto>(`/matches/${encodeURIComponent(jobId)}`),
  evaluateJobMatch: (jobId: string, input: Partial<EvaluateMatchInput> = {}) =>
    requestJson<JobMatchDto>(`/matches/evaluate/${encodeURIComponent(jobId)}`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  evaluateBatchMatches: (input: Partial<EvaluateBatchMatchesInput> = {}) =>
    requestJson<BatchEvaluateSummary>("/matches/evaluate-batch", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  updatePermissions: (permissions: Partial<PreferencesInput["permissions"]>) =>
    requestJson<PreferencesDto>("/preferences/permissions", {
      method: "PATCH",
      body: JSON.stringify(permissions),
    }),

  listBrowserSessions: () => requestJson<BrowserSessionDto[]>("/browser/sessions"),
  authorizeBrowser: (platform: BrowserPlatform, input: Partial<AuthorizeBrowserInput> = {}) =>
    requestJson<BrowserSessionDto>(`/browser/authorize/${encodeURIComponent(platform)}`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  verifyBrowserSession: (platform: BrowserPlatform, input: Partial<VerifyBrowserInput> = {}) =>
    requestJson<BrowserSessionDto>(`/browser/verify/${encodeURIComponent(platform)}`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateBrowserPolicy: (platform: BrowserPlatform, input: UpdateBrowserPolicyInput) =>
    requestJson<BrowserSessionDto>(`/browser/policy/${encodeURIComponent(platform)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  checkBrowserNavigation: (
    platform: BrowserPlatform,
    input: Partial<CheckBrowserNavigationInput>,
  ) =>
    requestJson<BrowserNavigationCheckResult>(
      `/browser/check-navigation/${encodeURIComponent(platform)}`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    ),
  revokeBrowserSession: (platform: BrowserPlatform) =>
    requestJson<BrowserSessionDto>(`/browser/revoke/${encodeURIComponent(platform)}`, {
      method: "POST",
    }),
  fillBrowserForm: (applicationId: string, input: Partial<FillBrowserFormInput> = {}) =>
    requestJson<BrowserFormFillResult>(`/browser/fill/${encodeURIComponent(applicationId)}`, {
      method: "POST",
      body: JSON.stringify(input),
    }),

  getEmergencyStatus: () => requestJson<EmergencyStatusDto>("/system/emergency-status"),
  triggerEmergencyStop: () =>
    requestJson<EmergencyStatusDto>("/system/emergency-stop", { method: "POST" }),
  resumeEmergencyStop: () =>
    requestJson<EmergencyStatusDto>("/system/emergency-resume", { method: "POST" }),

  listApplications: (params?: { status?: ApplicationQueueStatus; jobId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set("status", params.status);
    if (params?.jobId) qs.set("jobId", params.jobId);
    const suffix = qs.toString();
    return requestJson<ApplicationDto[]>(`/applications${suffix ? `?${suffix}` : ""}`);
  },
  prepareApplication: (jobId: string, input: Partial<PrepareApplicationInput> = {}) =>
    requestJson<ApplicationDto>(`/applications/prepare/${encodeURIComponent(jobId)}`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateApplication: (id: string, input: UpdateApplicationInput) =>
    requestJson<ApplicationDto>(`/applications/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  clarifyApplication: (id: string, input: ClarifyApplicationInput) =>
    requestJson<ApplicationDto>(`/applications/${encodeURIComponent(id)}/clarify`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  approveApplication: (id: string, input: Partial<ApproveApplicationInput> = {}) =>
    requestJson<ApplicationDto>(`/applications/${encodeURIComponent(id)}/approve`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  confirmApplicationSubmitted: (
    id: string,
    input: Partial<ConfirmSubmittedApplicationInput> = {},
  ) =>
    requestJson<ApplicationDto>(`/applications/${encodeURIComponent(id)}/confirm-submitted`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  deleteApplication: (id: string) =>
    requestJson<{ deletedId: string }>(`/applications/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  listGmailDrafts: () => requestJson<CommunicationDraftDto[]>("/drafts/gmail"),
  generateGmailDraft: (jobId: string, input: Partial<GenerateGmailDraftInput> = {}) =>
    requestJson<CommunicationDraftDto>(`/drafts/gmail/generate/${encodeURIComponent(jobId)}`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  pushGmailDraftRemote: (id: string) =>
    requestJson<CommunicationDraftDto>(`/drafts/gmail/${encodeURIComponent(id)}/create-remote`, {
      method: "POST",
    }),
  updateDraftStatus: (id: string, input: UpdateDraftStatusInput) =>
    requestJson<CommunicationDraftDto>(`/drafts/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  deleteDraft: (id: string) =>
    requestJson<{ deletedId: string }>(`/drafts/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  listWhatsappDrafts: () => requestJson<CommunicationDraftDto[]>("/drafts/whatsapp"),
  generateWhatsappDraft: (jobId: string, input: Partial<GenerateWhatsappDraftInput> = {}) =>
    requestJson<CommunicationDraftDto>(`/drafts/whatsapp/generate/${encodeURIComponent(jobId)}`, {
      method: "POST",
      body: JSON.stringify(input),
    }),

  runOrchestrator: (input: Partial<OrchestratorRunInput> = {}) =>
    requestJson<AgentRunDto>("/agents/run", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  listAgentRuns: (limit = 50) => requestJson<AgentRunDto[]>(`/agents/runs?limit=${limit}`),
  getAgentRun: (id: string) => requestJson<AgentRunDto>(`/agents/runs/${encodeURIComponent(id)}`),
  listApprovals: () => requestJson<ApprovalDto[]>("/agents/approvals"),
  decideApproval: (id: string, input: DecideApprovalInput) =>
    requestJson<ApprovalDto>(`/agents/approvals/${encodeURIComponent(id)}/decide`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  listAuditLogs: (params?: { outcome?: string; action?: string; limit?: number }) => {
    const sp = new URLSearchParams();
    if (params?.outcome) sp.set("outcome", params.outcome);
    if (params?.action) sp.set("action", params.action);
    if (params?.limit) sp.set("limit", String(params.limit));
    const q = sp.toString();
    return requestJson<AuditLogDto[]>(`/logs/audit${q ? `?${q}` : ""}`);
  },

  listInterviews: () => requestJson<InterviewDto[]>("/interviews"),
  createInterview: (
    input: Partial<CreateInterviewInput> & { applicationId: string; interviewDate: string },
  ) =>
    requestJson<InterviewDto>("/interviews", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateInterview: (id: string, input: UpdateInterviewInput) =>
    requestJson<InterviewDto>(`/interviews/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  deleteInterview: (id: string) =>
    requestJson<{ deletedId: string }>(`/interviews/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  listFollowUps: () => requestJson<FollowUpDto[]>("/follow-ups"),
  createFollowUp: (
    input: Partial<CreateFollowUpInput> & { applicationId: string; nextFollowUpDate: string },
  ) =>
    requestJson<FollowUpDto>("/follow-ups", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  generateFollowUpDraft: (id: string, input: Partial<GenerateFollowUpDraftInput> = {}) =>
    requestJson<FollowUpDto>(`/follow-ups/${encodeURIComponent(id)}/generate-draft`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateFollowUp: (id: string, input: UpdateFollowUpInput) =>
    requestJson<FollowUpDto>(`/follow-ups/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  deleteFollowUp: (id: string) =>
    requestJson<{ deletedId: string }>(`/follow-ups/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  getSchedulerOverview: () => requestJson<SchedulerOverviewDto>("/schedules"),
  updateSchedules: (input: UpdateSchedulesInput) =>
    requestJson<ScheduledJobDto[]>("/schedules", {
      method: "PUT",
      body: JSON.stringify(input),
    }),
  pauseSchedule: (idOrKey: string) =>
    requestJson<ScheduledJobDto>(`/schedules/${encodeURIComponent(idOrKey)}/pause`, {
      method: "POST",
    }),
  resumeSchedule: (idOrKey: string) =>
    requestJson<ScheduledJobDto>(`/schedules/${encodeURIComponent(idOrKey)}/resume`, {
      method: "POST",
    }),
  triggerSchedule: (idOrKey: string) =>
    requestJson<ScheduledJobDto>(`/schedules/${encodeURIComponent(idOrKey)}/trigger`, {
      method: "POST",
    }),
};
