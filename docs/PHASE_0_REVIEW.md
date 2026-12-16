# Phase 0 Architecture & Security Review Report

**Review Date:** 2026-12-16  
**Reviewer Role:** Independent Senior Software Architect & Security Engineer  
**Scope:** Full architectural, Google Sheets, security, external integration, and internal consistency audit of all 16 Phase 0 documents prior to Phase 1 initialization.

---

## 1. Reviewed Documents

1. `AGENTS.md`
2. `README.md`
3. `docs/PRD.md`
4. `docs/ARCHITECTURE.md`
5. `docs/DEVELOPMENT_PLAN.md`
6. `docs/DATABASE_DESIGN.md`
7. `docs/API_DESIGN.md`
8. `docs/API_DESIGN.md` & `docs/AGENT_WORKFLOW.md`
9. `docs/GOOGLE_SHEETS_SCHEMA.md`
10. `docs/GOOGLE_SHEETS_SYNC.md`
11. `docs/GOOGLE_OAUTH_SETUP.md`
12. `docs/BROWSER_PERMISSIONS.md`
13. `docs/PORTAL_POLICIES.md`
14. `docs/SECURITY.md`
15. `docs/TESTING_STRATEGY.md`
16. `docs/DEPLOYMENT.md`

---

## 2. Architecture Findings

- **Full Functional Coverage:** All 12 core functional areas (resume intelligence, authorized job discovery, company/HR research, explainable matching, browser authorization, form assistance, Gmail drafts, WhatsApp drafts, Google Sheets sync, application tracking, background scheduling, and human approval gates) map cleanly to distinct modules and collections without circular dependencies.
- **Modular Monolith + Isolated Worker:** Keeping a deterministic TypeScript state-machine Orchestrator instead of an autonomous multi-agent framework eliminates non-deterministic control flow and keeps permission enforcement inside Express middleware and backend services.
- **Phased Infrastructure:** Deferring Redis + BullMQ to Phase 14 while using MongoDB `synchronizationJobs` in Phase 5 avoids unnecessary early complexity while preserving durable retry semantics.
- **Google Sheets Design:** All 10 worksheet tabs, all 50 `All Jobs` columns, stable Column A IDs, batching, backoff retries, formatting rules, and controlled 2-way sync boundaries are fully specified with MongoDB retained as the authoritative source of truth.

---

## 3. Security Findings

- **OAuth Least Privilege & Encryption:** Scopes are scoped strictly to `spreadsheets`, `drive.file`, and `gmail.compose` (no `mail.google.com` or full `drive` access). Tokens are encrypted at rest with AES-256-GCM and redacted from logs and AI calls.
- **Browser Isolation:** Dedicated Playwright profiles (`./data/browser-profiles/`), domain allowlisting, mandatory pause gates (login expiry, OTP, CAPTCHA, unknown fields, submit approval), and global Emergency Stop protect user accounts.
- **Injection Defenses:** External job descriptions, PDFs, and web content are treated as untrusted data inside delimited prompts and validated via Gemini `responseSchema` + Zod. Spreadsheet writes neutralize leading formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`).
- **SSRF & Upload Guards:** Manual URL fetches block loopback/private IP ranges; PDF uploads validate MIME type, `%PDF-` magic bytes, and 5 MB size limits.

---

## 4. Integration Limitations & Verification Matrix

Verified against current official documentation and platform Terms of Service:

| Integration | Status | Auth / Mechanism | Technical Limitations & Approved Approach |
| :--- | :--- | :--- | :--- |
| **Gemini API (`@google/genai`)** | Confirmed Official SDK | `GEMINI_API_KEY` | Combining `tools` (function calling) and `responseSchema` in a single request is restricted; mitigated by sequential tool-pass followed by structured JSON pass + Zod validation. |
| **Google Sheets API v4** | Confirmed Official API | OAuth 2.0 (`spreadsheets`, `drive.file`) | Quota limits: 300 req/min/project, 60 req/min/user; `values.batchUpdate` uses one top-level `valueInputOption`. Mitigated via separate `RAW` vs `USER_ENTERED` batches and persistent exponential backoff queue. |
| **Gmail API v1** | Confirmed Official API | OAuth 2.0 (`gmail.compose`) | Draft creation only; cannot read inbox emails without `gmail.readonly`. Testing-mode refresh tokens expire after 7 days; handled via `Expired` state & reconnect UI. |
| **WhatsApp Click-to-Chat** | Confirmed Official Format | `https://wa.me/<intl_digits>?text=...` | Unofficial WhatsApp Web bots violate ToS and risk bans; strictly user-clicked prefilled URLs only. |
| **Greenhouse Job Board API** | Confirmed Official Public API | Public GET (`boards-api.greenhouse.io/v1/boards/{token}/jobs`) | Application POST requires employer-issued board API key; discovery uses public GET, applications use Playwright/manual handoff. |
| **Lever Postings API** | Confirmed Official Public API | Public GET (`api.lever.co/v0/postings/{company}`) | Public GET supported cleanly; no unofficial bypasses for application submission. |
| **Company Career Pages** | Conditional (Permitted Public Only) | HTTP GET JSON-LD `JobPosting` / Manual Import | Respect `robots.txt`; block private IPs (SSRF); pause/handoff if auth/CAPTCHA present. |
| **LinkedIn, Naukri, Instahyre, WorkIndia** | Unsupported for Automated Scraping | User-supplied job alerts / Manual URL & JD import | Terms of Service explicitly prohibit automated scraping/bots. Handled strictly via user-supplied alerts, manual import, and manual application handoff. |
| **Google Job Search** | Unsupported for Automated Scraping | Native Google Job Alerts -> User Import | No public Google Jobs API; SERP scraping violates Google ToS. Users forward/import native Google Job Alerts. |

---

## 5. Identified Issues & Corrections Made

During the independent Phase 0 review, 5 concrete specification flaws were identified and fixed directly in the Phase 0 documentation:

1. **Duplicate Null Collision on `jobs.originalJobUrl` Index ([DATABASE_DESIGN.md](file:///d:/My%20work/My-Sass-Products/Dedicated-AI-Agent/docs/DATABASE_DESIGN.md)):**
   - *Issue:* A standard sparse unique index would fail if multiple manually pasted job descriptions without URLs stored the string `"Not Available"`.
   - *Correction:* Changed to a partial unique index (`partialFilterExpression: { originalJobUrl: { $type: "string" } }`) with missing URLs stored as `null`/`undefined` in MongoDB and formatted as `Not Available` at serialization time.
2. **Blank-Row Inflation in `Analytics Dashboard` Formulas ([GOOGLE_SHEETS_SCHEMA.md](file:///d:/My%20work/My-Sass-Products/Dedicated-AI-Agent/docs/GOOGLE_SHEETS_SCHEMA.md)):**
   - *Issue:* `COUNTIF('All Jobs'!AL2:AL, "")` would count ~999 empty trailing rows; `COUNTIF('Applied Jobs'!R2:R, "<>") - COUNTIF(..., "No Response")` could overcount `"Pending"`.
   - *Correction:* Updated both formulas to `COUNTIFS` anchored on `'All Jobs'!A2:A, "<>"` and `'Applied Jobs'!A2:A, "<>"` while excluding `"No Response"` and `"Pending"`.
3. **Single `valueInputOption` Constraint in `values.batchUpdate` ([GOOGLE_SHEETS_SYNC.md](file:///d:/My%20work/My-Sass-Products/Dedicated-AI-Agent/docs/GOOGLE_SHEETS_SYNC.md)):**
   - *Issue:* Google Sheets `spreadsheets.values.batchUpdate` applies one `valueInputOption` to the entire batch payload, which must be accounted for when mixing plain untrusted text with `=HYPERLINK(...)` formulas.
   - *Correction:* Specified separate `RAW` batches (for untrusted text, plus `'` prefixing as defense-in-depth) and `USER_ENTERED` batches (strictly for server-validated `HYPERLINK`, numeric, and date cells).
4. **Missing Settings & Data Deletion Endpoints ([API_DESIGN.md](file:///d:/My%20work/My-Sass-Products/Dedicated-AI-Agent/docs/API_DESIGN.md)):**
   - *Issue:* Section 21/22 required a `Settings` page and explicit `Data deletion` capability, which lacked explicit API routes.
   - *Correction:* Added `GET /settings`, `PUT /settings`, and `DELETE /system/data` endpoints and clarified atomic single-owner locking on `POST /auth/register`.
5. **Over-Strict Boot Env Validation for Early Phases ([SECURITY.md](file:///d:/My%20work/My-Sass-Products/Dedicated-AI-Agent/docs/SECURITY.md)):**
   - *Issue:* Requiring `GEMINI_API_KEY`, `GOOGLE_CLIENT_*`, and `REDIS_URL` at server boot in Phase 1 would block Phase 1 initialization before those integrations exist.
   - *Correction:* Split `env.ts` validation into strictly required core variables (`NODE_ENV`, `PORT`, `MONGO_URI`, `FRONTEND_URL`, `JWT_SECRET`, `ENCRYPTION_KEY`) and phase-scoped optional integration secrets validated upon activation.

---

## 6. Remaining Blockers

**None.** Local environment prerequisites verified on 2026-12-16:
- Node.js `v22.21.1`, npm `10.9.4`, Git `2.48.1`
- MongoDB Server running locally and reachable on `localhost:27017`

---

## 7. Phase 1 Acceptance Criteria

Phase 1 (**Project Initialization**) is complete when all 12 items pass:
1. React frontend runs successfully (`vite` dev + production build).
2. Express backend runs successfully (`tsx` dev + `tsc` build).
3. MongoDB connects successfully via Mongoose.
4. `GET /api/v1/health` returns a successful JSON response including MongoDB status.
5. Frontend communicates with the backend and displays live health/system status.
6. Tailwind CSS renders and styles the responsive dashboard shell cleanly.
7. `tsc --noEmit` passes with zero TypeScript errors across `shared/`, `backend/`, and `frontend/`.
8. Environment variables are validated via Zod and `.env` is excluded via `.gitignore` (with `.env.example` files provided).
9. Clean modular folder structure matches `docs/ARCHITECTURE.md` (with no premature AI/browser/Google integrations implemented).
10. Initial automated Vitest tests pass across backend/frontend/shared.
11. `README.md` contains complete local setup and run instructions.
12. `docs/PHASE_1_REPORT.md` is generated with actual verified outputs and remaining limitations.

---

## 8. Final Phase 0 Status

**APPROVED FOR PHASE 1** — All critical architectural, Google Sheets, security, and external policy reviews passed after applying the 5 corrections above. Proceeding to **Phase 1 — Project Initialization** only.
