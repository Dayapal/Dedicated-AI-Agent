# Development Plan & Phase Roadmap — CareerPilot AI

CareerPilot AI is built strictly **phase by phase** (Phases 0–16). No phase begins until the previous phase passes verification and receives explicit user approval.

---

## Phase Summary Matrix

| Phase | Title | Primary Outcome |
| :--- | :--- | :--- |
| **0** | Requirements & Architecture | Complete 16-document planning, schema, API, policy & security baseline |
| **1** | Project Initialization | TypeScript monorepo, React/Vite/Tailwind shell, Express, MongoDB, Zod env |
| **2** | Resume Intelligence | PDF upload/validation, local text extraction, resume versions, profile CRUD |
| **3** | AI Integration | `@google/genai` client, structured outputs, tool calling, prompt-injection guards |
| **4** | Job Discovery | Manual import, Greenhouse/Lever adapters, job alert parser, deduplication |
| **5** | Google Sheets Foundation | Google OAuth 2.0, 10-tab workbook creation, formatting, Mongo-to-Sheets sync |
| **6** | Company & Recruiter Research | Public company research, verified HR contacts, suspicious-employer flags |
| **7** | Job Matching | Configurable weighted scoring (40/25/15/10/10), explanations, Sheets sync |
| **8** | Browser Authorization | Dedicated Playwright profile, domain allowlist, manual login, emergency stop |
| **9** | Application Preparation | Cover letters, screening answers, review packages, unanswered-question flow |
| **10** | Browser Form Assistance | Local mock job portal + Playwright form filler + permitted external adapters |
| **11** | Gmail Integration | Gmail Drafts (`gmail.compose`) with resume attachment & Sheets logging |
| **12** | WhatsApp Integration | Personalized `wa.me` click-to-chat draft links & Sheets logging |
| **13** | Agent Orchestration | End-to-end 14-agent deterministic pipeline, approval gates, activity logs |
| **14** | Scheduling & Follow-ups | Redis + BullMQ + `node-cron` workers, interviews, follow-up reminders |
| **15** | Dashboard & Analytics | All 20 frontend pages, Recharts analytics, Sheets dashboard formulas/charts |
| **16** | Production Readiness | Full test suite, security audit, Docker Compose, deployment runbooks |

---

## Detailed Phase Objectives & Acceptance Criteria

### Phase 0 — Requirements and Architecture (Current)
- **Objective:** Establish complete specifications before writing application code.
- **Deliverables:** `AGENTS.md`, `README.md`, and all 14 `docs/*.md` files.
- **Acceptance Criteria:**
  1. All 16 required files exist and are internally consistent.
  2. All 18 MongoDB collections, 10 Google Sheets tabs (including all 50 `All Jobs` columns), REST endpoints, OAuth scopes, and platform ToS boundaries are fully documented.
  3. Architectural trade-offs are explained in plain language and approved by the user.

### Phase 1 — Project Initialization
- **Objective:** Bootstrap the TypeScript workspace (`shared/`, `backend/`, `frontend/`), Express health API, MongoDB connection, Zod environment validation, single-user auth foundation, and React dashboard shell with navigation and global Emergency Stop banner.
- **Acceptance Criteria:**
  1. `npm run typecheck` and `npm run build` pass across `shared`, `backend`, and `frontend`.
  2. Backend validates `.env` via Zod at startup and fails fast on missing/invalid secrets.
  3. `GET /api/v1/health` returns MongoDB connectivity status.
  4. Frontend renders the responsive layout with React Router routes for all 20 planned views (clearly labeling unimplemented future-phase pages).

### Phase 2 — Resume Intelligence
- **Objective:** Implement PDF upload (strict MIME + `%PDF-` magic-byte check + size limit), local PDF text extraction, resume versioning, manual verification/editing UI, active-resume selection, and the Candidate Profile & Job Preferences pages.
- **Acceptance Criteria:**
  1. Invalid or oversized non-PDF files are rejected with clear validation errors.
  2. Uploaded PDF text is extracted locally and saved as a versioned `resumes` document.
  3. User can review, edit, approve, and switch between multiple resume versions.
  4. Candidate Profile and Preferences forms persist to MongoDB via Zod-validated endpoints.

### Phase 3 — AI Integration
- **Objective:** Integrate `@google/genai` with structured JSON outputs (`responseSchema` + Zod double-validation), tool/function calling, untrusted-input delimiter templates, AI-assisted resume parsing (strictly separating employment vs. projects), and AI error/retry handling.
- **Acceptance Criteria:**
  1. Resume JSON parser populates personal details, categorized skills, employment history, projects, certifications, and links without inventing data.
  2. Malformed or policy-violating AI outputs fail Zod validation cleanly and never corrupt database records.
  3. Automated Vitest tests verify structured response validation and prompt-injection resilience using mocked Gemini responses.

### Phase 4 — Job Discovery
- **Objective:** Implement manual job URL/JD import, user-supplied job alert text/EML import, Greenhouse (`boards-api.greenhouse.io`) and Lever (`api.lever.co`) adapters, JSON-LD `JobPosting` parser for permitted career pages, normalization, composite deduplication, and vacancy availability checks.
- **Acceptance Criteria:**
  1. Greenhouse and Lever adapters fetch and normalize real public job boards into MongoDB `jobs` documents.
  2. Duplicate jobs (same URL, external ID, or normalized company+title+location) are merged/updated rather than duplicated.
  3. Missing fields default to `Not Disclosed` / `Not Available` / `Needs Verification`.
  4. `All Jobs` and `Job Search` frontend pages list, filter, import, and inspect jobs cleanly.

### Phase 5 — Google Sheets Foundation
- **Objective:** Implement Google OAuth 2.0 (`spreadsheets`, `drive.file`, `gmail.compose`), encrypted token storage, creating or connecting **CareerPilot AI — Personal Job Application Tracker**, generating all 10 worksheets with frozen headers, filters, banding, dropdowns, conditional formatting, formula-injection sanitization, and persistent retry-queued MongoDB-to-Sheets synchronization.
- **Acceptance Criteria:**
  1. Google OAuth connect/disconnect works end-to-end with encrypted refresh/access tokens in `integrations`.
  2. Clicking **Create Spreadsheet** generates all 10 worksheets with exact columns and formatting rules.
  3. Clicking **Sync Now** pushes jobs without duplicate rows and tracks status in `spreadsheetSyncRecords` and `synchronizationJobs`.
  4. Formula-injection payloads (`=CMD(...)`, `+1`, `@SUM`) are safely neutralized before writing to Sheets.

### Phase 6 — Company and Recruiter Research
- **Objective:** Implement Company Research and Recruiter Contact agents for public company info and intentionally published/user-supplied recruitment contacts, suspicious-employer flagging, deduplicated HR contacts, and syncing `Company Research` and `HR and Recruiter Contacts` worksheets.
- **Acceptance Criteria:**
  1. Company records store verified source URLs and verification timestamps.
  2. Duplicate recruiter contacts (same email or company+profile URL) are prevented.
  3. Suspicious job/contact signals (fees, unverified domains) raise a `Needs Verification` / suspicious flag.
  4. `Company Research` and `HR Contacts` pages and Sheets tabs stay in sync.

### Phase 7 — Job Matching
- **Objective:** Implement the Job Matching & Eligibility Agent using configurable weights (40/25/15/10/10), explainable breakdowns, neutral handling of `Not Disclosed` fields, classification labels, and syncing matching scores + colors to Sheets.
- **Acceptance Criteria:**
  1. Match score is computed deterministically/explainably and validated via Zod.
  2. Missing/unknown salary or optional fields do not automatically assign a 0 penalty.
  3. Scores and eligibility concerns appear in the UI and update columns 35–39 in `All Jobs` with conditional color formatting.

### Phase 8 — Browser Authorization
- **Objective:** Implement dedicated Playwright profile management, platform permission controls, domain allowlists, manual login handoffs, session expiration detection, OTP/CAPTCHA pause states, and global Emergency Stop.
- **Acceptance Criteria:**
  1. User can launch a dedicated Playwright browser window to log in manually and save authorized session state locally.
  2. Navigating outside allowlisted domains is blocked at the backend/Playwright route layer.
  3. Emergency Stop immediately aborts active browser contexts and logs an audit event.

### Phase 9 — Application Preparation
- **Objective:** Implement the Application Preparation Agent to check duplicate applications, assemble tailored cover letters and screening answers from approved resume/profile data, surface unanswered questions for user clarification, and build review packages synced to `Application Queue`.
- **Acceptance Criteria:**
  1. Duplicate applications for the same job are blocked.
  2. Unanswered required questions pause preparation in `Needs Clarification` until the user answers.
  3. Approved packages transition cleanly through Review Mode states and sync to Sheets.

### Phase 10 — Browser Form Assistance
- **Objective:** Create `mock-portal/` (a full local test job site with all 11 input types + multi-step form + confirmation page), build and test Playwright form assistance on it, and add permitted external ATS form-fill adapters with strict human-approval submission gates.
- **Acceptance Criteria:**
  1. Playwright fills text, email, phone, number, dropdown, radio, checkbox, textarea, date, file upload, and multi-step forms on `mock-portal/`.
  2. Unknown fields pause for manual user handoff; validation errors are detected and surfaced.
  3. Unauthorized submission attempts are blocked by backend permission checks (`403 Forbidden`) and tested automatically.

### Phase 11 — Gmail Integration
- **Objective:** Implement the Gmail Draft Agent using `gmail.compose` to create personalized Gmail drafts with the approved PDF resume attached, store `gmailDraftId`, display previews on the `Gmail Drafts` page, and sync `Email Drafts` + `All Jobs` in Sheets.
- **Acceptance Criteria:**
  1. Drafts appear in the user's real Gmail Drafts folder with valid MIME attachment.
  2. `sentStatus` never changes to `Sent` automatically upon draft creation.
  3. OAuth expiry triggers clean token refresh or user re-auth prompt.

### Phase 12 — WhatsApp Integration
- **Objective:** Implement the WhatsApp Draft Agent to generate personalized messages using verified recruitment phone numbers, produce compliant `https://wa.me/...` URLs, preview/open from the `WhatsApp Drafts` page, and sync `WhatsApp Drafts` in Sheets.
- **Acceptance Criteria:**
  1. Generated `wa.me` URLs strip `+`, spaces, and punctuation from phone numbers and properly URL-encode message text.
  2. Unverified or missing phone numbers prevent draft URL generation.
  3. No automated sending occurs.

### Phase 13 — Agent Orchestration
- **Objective:** Connect all 14 logical agents into a cohesive, state-machine-driven Orchestrator with persistent `agentRuns`, `approvals`, `auditLogs`, and `Agent Activity Logs` synchronization.
- **Acceptance Criteria:**
  1. End-to-end run processes: profile load -> discovery -> dedup -> research -> match -> prep -> approval pause -> drafts/form fill -> Sheets sync.
  2. Every run records start/end times, counts, sanitized errors, and execution status without leaking secrets.

### Phase 14 — Scheduling and Follow-ups
- **Objective:** Introduce Redis + BullMQ + `node-cron` for configurable daily discovery, sync intervals, follow-up reminders, interview tracking/prep topics, daily summaries, pause/resume, worker-offline health detection, and controlled 2-way Google Sheets sync (notes, manual status confirmations, interview/follow-up dates) with explicit conflict handling.
- **Acceptance Criteria:**
  1. Schedules persist across restarts and respect max-jobs-per-run and retry limits.
  2. Follow-ups automatically stop when an application is marked `Rejected` or `Withdrawn`.
  3. Controlled 2-way sync detects conflicting edits between MongoDB and Sheets and records them for explicit resolution without overwriting verified candidate facts.

### Phase 15 — Dashboard and Analytics
- **Objective:** Complete all 20 frontend pages, Recharts visualizations, Google Sheets `Analytics Dashboard` live formulas and charts, and full operational controls.
- **Acceptance Criteria:**
  1. Every one of the 20 pages is functional, responsive, and backed by live API endpoints.
  2. Google Sheets `Analytics Dashboard` displays live calculated KPIs and charts matching MongoDB counts.

### Phase 16 — Production Readiness
- **Objective:** Finalize full unit/integration/E2E/security test coverage, performance checks, Docker & Docker Compose setup, and complete deployment/backup documentation.
- **Acceptance Criteria:**
  1. All Vitest unit/integration tests and Playwright E2E tests pass after final edits.
  2. Security checklist (encryption, formula injection, prompt injection, rate limiting, secret redaction) passes verification.
  3. `docker compose up --build` launches frontend, backend, MongoDB, and Redis cleanly.
