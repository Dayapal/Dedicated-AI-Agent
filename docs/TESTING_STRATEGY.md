# Testing Strategy — CareerPilot AI

Automated testing uses **Vitest** (unit & API/service integration tests with mocked external APIs) and **Playwright Test** (browser form assistance against `mock-portal/` and dashboard E2E checks). Only executed, passing tests are reported after each phase.

---

## 1. Required Test Coverage Matrix (All 25 Scenarios)

| # | Test Scenario | Test Type | Target Phase | Mock / Verification Strategy |
| :--- | :--- | :--- | :--- | :--- |
| 1 | Resume extraction accuracy (employment vs. projects) | Unit + Integration | Phase 2–3 | Fixture PDFs + mocked Gemini JSON response |
| 2 | Structured AI response validation (malformed JSON rejection) | Unit | Phase 3 | Invalid Gemini outputs rejected by Zod |
| 3 | Job deduplication (URL, external ID, composite key) | Integration | Phase 4 | In-memory / test MongoDB duplicate insert assertions |
| 4 | Company information verification & suspicious flags | Unit + Integration | Phase 6 | Fixture public pages + fee/scam heuristics |
| 5 | Recruiter contact verification & anti-guessing | Unit + Integration | Phase 6 | Unverified phones remain blank; duplicate contacts blocked |
| 6 | Job matching (40/25/15/10/10 weights, neutral unknowns) | Unit | Phase 7 | Deterministic scoring assertions |
| 7 | Application state transitions & duplicate app guard | Integration | Phase 9 | Valid vs. invalid state transition checks |
| 8 | Browser form filling (all 11 field types + multi-step) | E2E (Playwright) | Phase 10 | Real Chromium against local `mock-portal/` |
| 9 | Unanswered screening questions pause flow | Integration + E2E | Phase 9–10 | Missing answer triggers `Needs Clarification` / pause |
| 10 | OAuth token expiration & refresh/re-auth handling | Integration | Phase 5, 11 | Mocked `invalid_grant` / 401 OAuth client |
| 11 | Gmail draft creation & never auto-sending | Integration | Phase 11 | Mocked `googleapis` Gmail `drafts.create` |
| 12 | WhatsApp click-to-chat URL generation & encoding | Unit | Phase 12 | Phone sanitization & URL encoding assertions |
| 13 | Google Sheets creation (10 tabs) | Integration | Phase 5 | Mocked Sheets API `spreadsheets.create` |
| 14 | Spreadsheet column generation (exact 50 `All Jobs` cols) | Unit + Integration | Phase 5 | Header row payload verification |
| 15 | Spreadsheet row insertion | Integration | Phase 5 | Mocked `values.append` batch payload |
| 16 | Existing row updates by stable Column A ID | Integration | Phase 5 | Reordered sheet rows still update correct ID |
| 17 | Duplicate spreadsheet row prevention | Integration | Phase 5 | Repeated sync updates rather than appends |
| 18 | Sheet formatting (freeze, filters, banding, rules) | Unit + Integration | Phase 5 | Verify `spreadsheets.batchUpdate` request shapes |
| 19 | Two-way synchronization conflict detection & resolution | Integration | Phase 14 | Simultaneous Mongo & Sheet edit marks `Conflict` |
| 20 | Formula injection prevention (`=`, `+`, `-`, `@`, `\t`, `\r`) | Unit | Phase 5 | Adversarial strings safely prefixed with `'` |
| 21 | API rate limits (`HTTP 429`) & exponential backoff | Unit + Integration | Phase 5 | Mocked 429 triggers backoff + retry queue |
| 22 | Network failures & persistent retry queue recovery | Integration | Phase 5, 14 | Simulated ECONNRESET -> `synchronizationJobs` recovery |
| 23 | Unauthorized submission attempt blocked (`403`) | Integration | Phase 10 | Review Mode blocks `submit` endpoint & Playwright submit |
| 24 | Unauthorized communication attempt blocked | Integration | Phase 11–12 | Disabled permission blocks draft creation |
| 25 | Emergency stop halts runs, queues, & browser contexts | Integration + E2E | Phase 8, 13 | Triggering stop aborts active run and browser session |
