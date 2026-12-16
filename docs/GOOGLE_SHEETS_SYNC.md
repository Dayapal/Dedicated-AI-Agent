# Google Sheets Synchronization Architecture — CareerPilot AI

## 1. Source of Truth & Identity Model

- **Authoritative Source:** MongoDB (`jobs`, `companies`, `applications`, `recruiterContacts`, `communicationDrafts`, `interviews`, `followUps`, `agentRuns`).
- **Stable Keys:** Every row in Sheets stores its immutable MongoDB internal ID (`JOB-...`, `CMP-...`, `APP-...`, `HRC-...`, `EML-...`, `WAD-...`, `INT-...`, `FUP-...`, `RUN-...`) in Column A.
- **No Row-Number Coupling:** Row numbers (`lastKnownRowNumber`) are treated purely as cache hints. Before updating, the sync worker reads Column A of the target worksheet and builds an `id -> rowIndex` lookup map so manual row sorting or deletion never corrupts another record.

---

## 2. Batching, Quotas & Retry Strategy

Official Google Sheets v4 API limits: **300 write requests/min per project** and **60 write requests/min per user** (same for reads), with recommended payload sizes **< 2 MB** and 180s timeout.

1. **Batching:**
   - Read Column A + editable columns via a single `spreadsheets.values.batchGet` across the active tabs.
   - Group all row updates into `spreadsheets.values.batchUpdate` (`ValueRange[]`) and all new rows into one `spreadsheets.values.append` per worksheet.
   - Bundle formatting/conditional rules into `spreadsheets.batchUpdate` only on sheet creation or explicit schema repair.
2. **Persistent Retry Queue (`synchronizationJobs`):**
   - Every mutation enqueues or coalesces a sync job in MongoDB (and BullMQ in Phase 14).
   - On `HTTP 429` (rate limit), `500`, `503`, or network timeout, retry with exponential backoff + jitter: `2s -> 4s -> 8s -> 16s -> 32s` (up to `maxAttempts = 5`), then move to `DeadLetter` and surface the exact sanitized error on the Google Sheets Integration page.
3. **Telemetry:**
   - Tracks `lastSyncedAt`, `pendingCount`, `failedCount`, and per-job execution logs.
   - Manual **Sync Now** button triggers an immediate cycle and returns live progress/errors.

---

## 3. Controlled Two-Way Sync & Conflict Resolution

### Allowed Sheet-to-Mongo Editable Fields
Only explicitly safe metadata fields may flow from Google Sheets back to MongoDB:
- `All Jobs`: `Priority`, `Application Status` (manual status updates/confirmations only), `Application Date`, `Follow-up Date`, `Notes`
- `Company Research`: `Notes`
- `Applied Jobs`: `Follow-up Date`, `Recruiter Response`, `Final Outcome`, `Notes`
- `HR and Recruiter Contacts`: `Last Contacted Date`, `Response Status`, `Next Follow-up Date`, `Notes`
- `Email Drafts` / `WhatsApp Drafts`: `Sent Status` (Email only), `Contacted Date` (WhatsApp), `Response Status`, `Follow-up Date`, `Notes`
- `Interview Tracker`: `Interview Date`, `Interview Time`, `Interview Time Zone`, `Feedback`, `Next Round`, `Final Result`, `Notes`
- `Follow-up Tracker`: `Next Follow-up Date`, `Recruiter Response`, `Notes`

### Strict Guardrails
- Sheet edits **cannot** alter verified candidate profile facts, matching scores, resume versions, or trigger emails/WhatsApp messages/browser submissions.
- **Conflict Detection:** `spreadsheetSyncRecords` stores `lastPushedHash` and `lastPulledEditableValues`. During a sync cycle:
  - If **only Sheet changed** since last sync -> apply allowed field change to MongoDB and audit-log it.
  - If **only MongoDB changed** -> push MongoDB value to Sheet.
  - If **both MongoDB and Sheet changed** on the same editable field since `lastSyncedAt` -> mark `syncStatus = "Conflict"`, keep MongoDB intact, and surface the conflict in the UI (`POST /sheets/conflicts/:id/resolve`) for explicit user choice (`keep_mongo` vs `accept_sheet`).

---

## 4. Formula Injection Prevention

Untrusted text (job descriptions, company names, recruiter notes, external URLs) can contain spreadsheet formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`).

- Because Google Sheets API v4 `spreadsheets.values.batchUpdate` accepts a single top-level `valueInputOption` per batch request, CareerPilot AI separates writes into:
  1. **`RAW` batch:** All untrusted plain-text columns (company names, job descriptions, HR names, notes), additionally prefixed with `'` via `sanitizeSheetCell(value)` whenever a value matches `/^[=+\-@\t\r]/` (defense-in-depth).
  2. **`USER_ENTERED` batch:** Strictly server-constructed `=HYPERLINK("https://...", "Label")` cells (built only after `new URL(u)` validates `http:`/`https:` and strips `"`), numeric values, and ISO dates.
