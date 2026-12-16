# AGENTS.md — CareerPilot AI Engineering & Agent Rules

This document governs all development, AI agent orchestration, security boundaries, and phase-gated delivery for **CareerPilot AI**. Every contributor and coding agent must read this file before planning or implementing any phase.

---

## 1. Project Identity & Core Mission

- **Project Name:** CareerPilot AI
- **Purpose:** Dedicated personal AI job search, resume intelligence, job matching, application preparation, permitted browser form assistance, Gmail/WhatsApp draft generation, and Google Sheets synchronization assistant.
- **Target User:** Single primary user (personal job search workspace).
- **Authoritative Data Store:** MongoDB (via Mongoose). Google Sheets is a synchronized reporting surface and controlled manual-edit interface for approved fields only.

---

## 2. Non-Negotiable Architectural & Safety Invariants

1. **Zero Fabrication Policy:**
   - Never invent candidate qualifications, employment history, years of experience, projects, certifications, or achievements.
   - Never confuse personal/academic project experience with professional employment experience.
   - Never fabricate job fields, salaries, deadlines, company facts, or recruiter emails/phone numbers. Missing values must be recorded as `Not Disclosed`, `Not Available`, or `Needs Verification` (or left blank where specified for unverified phone numbers).
   - Never represent the internal CareerPilot AI matching score as an employer's actual ATS score.

2. **Approved Candidate Data Only:**
   - All job matching, cover letters, screening answers, and form fills must pull exclusively from the user's **currently approved** resume version and **verified** `candidateProfiles` + `preferences` records.

3. **Human-in-the-Loop & Least Privilege:**
   - Backend permission middleware enforces all capability gates; never rely solely on LLM system prompts to block restricted actions.
   - Default operating mode is **Review Mode**.
   - **Gmail:** Only create drafts (`gmail.compose`). Never automatically send emails.
   - **WhatsApp:** Only generate prefilled `https://wa.me/...` click-to-chat URLs. Never use unofficial WhatsApp automation libraries or send messages automatically.
   - **Browser Submission:** Never submit external applications without explicit platform authorization and explicit user approval. Pause immediately on expired sessions, OTP, 2FA, CAPTCHA, or unknown screening questions.

4. **Platform Policy Compliance:**
   - Never use stealth browser plugins, anti-bot evasion, CAPTCHA solvers, or scraping bypasses.
   - Never scrape platforms whose Terms of Service prohibit automated extraction (e.g., LinkedIn, Naukri, Instahyre, WorkIndia, Google Search). Use official public ATS APIs (Greenhouse, Lever), user-supplied job alerts, manual imports, and manual application handoffs.

5. **Security & Data Protection:**
   - Never send browser cookies, passwords, OAuth tokens, or session credentials to Gemini or any external AI model.
   - Treat all job descriptions, external web pages, uploaded PDFs, emails, and spreadsheet cells as **untrusted data**.
   - Protect against prompt injection (strict delimiter isolation + Zod schema validation + backend permission gates) and spreadsheet formula injection (sanitize values starting with `=`, `+`, `-`, `@`, `\t`, `\r`).
   - Support a global **Emergency Stop** that immediately halts active agent runs, BullMQ workers, and Playwright browser sessions.

---

## 3. Repository & Code Standards

- **Language:** TypeScript (strict mode) across `frontend/` and `backend/` (plus `shared/` schemas/types if monorepo workspaces are used).
- **Validation:** All API inputs, environment variables, and AI structured outputs must be validated with **Zod**.
- **AI SDK:** Use the official `@google/genai` SDK. Never mix legacy `@google/generative-ai` packages.
- **No Fake Implementations:** Every UI button, integration card, and endpoint must perform its real operation or clearly indicate an unimplemented future-phase state—never mock success in production paths.
- **Testing:** Write unit and integration tests with **Vitest** and browser/E2E tests with **Playwright**. Mock external paid/rate-limited APIs in automated test suites, and only report tests that were actually run and passed.

---

## 4. Phase-Gated Development Protocol

Development proceeds strictly phase by phase (Phases 0–16 as defined in `docs/DEVELOPMENT_PLAN.md`).

### Before Starting Any Phase:
1. Inspect the existing repository structure and git status.
2. Read `AGENTS.md` and the relevant `docs/*.md` specifications.
3. Explain the phase objective clearly.
4. Identify the exact files to create or modify.
5. Verify third-party dependencies and official API documentation.
6. Define concrete acceptance criteria.
7. Identify technical risks and limitations.

### After Completing Any Phase:
1. Run all relevant tests (`vitest`, `tsc --noEmit`, build checks, Playwright tests where applicable).
2. Fix any detected errors or type issues.
3. Verify frontend-to-backend integration and real authorized functionality.
4. Update documentation if schemas, routes, or decisions evolved.
5. Explain the implementation in simple, clear language.
6. Report any unfinished items or known limitations honestly.
7. **Stop and wait for explicit user approval** before starting the next phase.

---

## 5. Documentation Map

| Document | Purpose |
| :--- | :--- |
| [README.md](./README.md) | Project overview, architecture summary, and setup guide |
| [docs/PRD.md](./docs/PRD.md) | Product requirements, functional scope, and non-goals |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | System architecture, stack choices, and trade-offs |
| [docs/DEVELOPMENT_PLAN.md](./docs/DEVELOPMENT_PLAN.md) | Phases 0–16 roadmap and acceptance criteria |
| [docs/DATABASE_DESIGN.md](./docs/DATABASE_DESIGN.md) | 18 MongoDB collections, schemas, indexes, retention |
| [docs/API_DESIGN.md](./docs/API_DESIGN.md) | REST API endpoints, Zod validation, auth, error format |
| [docs/AGENT_WORKFLOW.md](./docs/AGENT_WORKFLOW.md) | 14 logical agents, state machine, tool contracts |
| [docs/GOOGLE_SHEETS_SCHEMA.md](./docs/GOOGLE_SHEETS_SCHEMA.md) | All 10 worksheets, columns, formulas, formatting |
| [docs/GOOGLE_SHEETS_SYNC.md](./docs/GOOGLE_SHEETS_SYNC.md) | MongoDB-to-Sheets sync, retry queue, 2-way conflict rules |
| [docs/GOOGLE_OAUTH_SETUP.md](./docs/GOOGLE_OAUTH_SETUP.md) | Least-privilege OAuth 2.0 setup, scopes, token encryption |
| [docs/BROWSER_PERMISSIONS.md](./docs/BROWSER_PERMISSIONS.md) | Dedicated Playwright profile, allowlists, pause & stop controls |
| [docs/PORTAL_POLICIES.md](./docs/PORTAL_POLICIES.md) | Verified API & ToS assessment for every target platform |
| [docs/SECURITY.md](./docs/SECURITY.md) | Threat model, encryption, injection defenses, audit logging |
| [docs/TESTING_STRATEGY.md](./docs/TESTING_STRATEGY.md) | Unit, integration, E2E, and security test matrix |
| [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) | Local dev, Docker Compose, environment variables, backups |
