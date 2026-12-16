import type {
  AcceptAiProposalInput,
  AiExecutionMeta,
  AiStatusDto,
  AiToolDescriptorDto,
  ApiResponse,
  CandidateProfileDto,
  CandidateProfileInput,
  HealthResponseData,
  PreferencesDto,
  PreferencesInput,
  ResumeAiProposal,
  ResumeDto,
  SystemOverviewData,
  UpdateResumeInput,
} from "@careerpilot/shared";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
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

  return payload.data;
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
};
