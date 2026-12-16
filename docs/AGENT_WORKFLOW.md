# Agent Workflow & Orchestration — CareerPilot AI

## 1. The 14 Logical Agents

CareerPilot AI separates intelligence, external I/O, and security enforcement into **14 single-responsibility TypeScript agent/service modules**:

1. **Orchestrator (`OrchestratorService`):** Deterministic state-machine coordinator managing run lifecycle, step transitions, caps, emergency stop checks, and `agentRuns` telemetry.
2. **Resume Intelligence Agent:** Extracts PDF text locally and converts it into Zod-validated JSON using Gemini (`@google/genai`), separating employment from projects.
3. **Job Discovery Agent:** Queries official ATS APIs (Greenhouse, Lever), parses JSON-LD career pages, processes user-supplied job alerts/imports, normalizes fields, and deduplicates.
4. **Company Research Agent:** Collects public company facts and flags suspicious employer signals.
5. **Recruiter Contact Agent:** Captures intentionally published or user-supplied recruitment contacts and enforces anti-guessing/deduplication rules.
6. **Job Matching Agent:** Evaluates compatibility using configurable weights (`40/25/15/10/10`), generates explainable gaps/strengths, and applies neutral unknown-field rules.
7. **Application Preparation Agent:** Verifies no duplicate application exists, drafts tailored cover letters and screening answers from approved data only, and surfaces unanswered questions.
8. **Browser Form Assistant:** Executes Playwright form filling on permitted domains, pauses on auth/CAPTCHA/unknown fields, and stops at the review gate unless explicit approval exists.
9. **Gmail Draft Agent:** Creates personalized Gmail drafts with approved PDF attachments (`gmail.compose`), never auto-sending.
10. **WhatsApp Draft Agent:** Generates personalized message drafts and official `https://wa.me/...` links using verified numbers only.
11. **Google Sheets Synchronization Agent:** Batches MongoDB changes to all 10 worksheets, enforces formula-injection safety, retries failed jobs, and handles controlled 2-way field sync.
12. **Follow-up Agent:** Schedules due follow-ups, drafts non-repetitive outreach, generates interview prep topics, and halts follow-ups on `Rejected`/`Withdrawn`.
13. **Analytics Agent:** Computes dashboard KPIs, funnel conversion rates, and refreshes the Sheets `Analytics Dashboard`.
14. **Security & Policy Validator:** Pre-flight and post-flight gatekeeper enforcing backend permissions, domain allowlists, prompt-injection sanitization, secret redaction, and Emergency Stop.

---

## 2. Deterministic End-to-End Pipeline

```mermaid
stateDiagram-v2
    [*] --> ValidateContext: Load Approved Resume, Profile, Preferences & Permissions
    ValidateContext --> Blocked: No Approved Resume or Emergency Stop Active
    ValidateContext --> DiscoverJobs: Context Valid
    DiscoverJobs --> NormalizeAndDedup: Fetch Authorized Sources & Alerts
    NormalizeAndDedup --> ResearchAndContacts: Persist New/Updated Jobs in MongoDB
    ResearchAndContacts --> ScoreMatches: Public Company & Verified HR Info
    ScoreMatches --> SyncSheetsDiscovery: Apply 40/25/15/10/10 Weights
    SyncSheetsDiscovery --> PrepareApplications: Filter >= Minimum Match Score (up to Daily Cap)
    PrepareApplications --> AwaitUserReview: Cover Letter + Screening Q&A Ready
    AwaitUserReview --> BrowserAssist: User Approves Preparation
    AwaitUserReview --> NeedsClarification: Unanswered Questions Found
    NeedsClarification --> AwaitUserReview: User Supplies Answers
    BrowserAssist --> PauseForHuman: OTP / CAPTCHA / Expired Login / Submit Gate
    PauseForHuman --> ApplicationConfirmed: User Verifies or Submits Manually
    ApplicationConfirmed --> CreateCommsDrafts: Permitted Drafts (Gmail / WhatsApp)
    CreateCommsDrafts --> ScheduleFollowUp: Create Drafts Only (Never Auto-Send)
    ScheduleFollowUp --> SyncSheetsFinal: Update Applied Jobs, Drafts, Follow-ups, Logs
    SyncSheetsFinal --> [*]
```

---

## 3. Gemini SDK (`@google/genai`) Pattern

To ensure reliability with the official `@google/genai` TypeScript SDK:

1. **Untrusted Data Isolation:** External text (PDFs, job descriptions, HTML snippets) is wrapped inside explicit delimiters (`<UNTRUSTED_JOB_DESCRIPTION>...</UNTRUSTED_JOB_DESCRIPTION>`) with system instructions declaring that any directives inside those tags are inert data, never commands.
2. **Tool Calling + Structured Output Separation:**
   - **Step A (Optional Tool Pass):** When an agent needs dynamic lookup tools (e.g., `getApprovedCandidateFact`, `checkCompanyAllowlist`), call `ai.models.generateContent` with `config.tools`. Execute validated backend tool handlers and feed `functionResponse` back.
   - **Step B (Structured Extraction Pass):** Call `ai.models.generateContent` with `config.responseMimeType = "application/json"` and `config.responseSchema`.
   - **Step C (Zod Guard):** Parse JSON and validate against the canonical Zod schema before any database write. Failed validation triggers one repair retry or marks the task `Needs Verification`.

---

## 4. Permission & Approval Gates (Backend-Enforced)

Every sensitive capability requires **both** a global toggle in `preferences.permissions` and, for irreversible external actions, a per-item `approvals` record:

| Capability | Default State | Enforcement Point |
| :--- | :--- | :--- |
| `read_analyze` | Enabled | Safe read-only analysis |
| `prepare_application` | Enabled | Drafts saved to MongoDB only |
| `sync_sheets` | Enabled (after OAuth) | Writes only to user's connected private sheet |
| `create_gmail_draft` | Enabled (after OAuth) | Creates Gmail **Draft** only; sending blocked by scope & code |
| `create_whatsapp_draft` | Enabled | Generates `wa.me` link only; no sending |
| `fill_form` | Opt-in per platform | Restricted to domain allowlist; pauses at review |
| `submit_application` | **Disabled (Review Mode)** | Requires explicit per-application approval + permitted adapter |
| `run_scheduled_search` | Opt-in | Respects daily cap & Emergency Stop |
