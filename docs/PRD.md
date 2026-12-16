# Product Requirements Document (PRD) — CareerPilot AI

## 1. Product Vision & Scope

**CareerPilot AI** is a dedicated, single-user personal AI job search and application assistant designed for a full-stack developer. It unifies resume intelligence, policy-compliant job discovery, company and recruiter research, explainable job matching, tailored application preparation, human-supervised Playwright browser assistance, Gmail/WhatsApp drafting, follow-up tracking, and real-time synchronization with a centralized Google Spreadsheet.

### Target User
- **Role:** Full-Stack Software Developer (personal job search).
- **Expectations:** Full transparency, zero fabricated claims, strict respect for platform Terms of Service, complete human control over external actions (submissions, emails, messages), and dual visibility via both the Web Dashboard and Google Sheets.

---

## 2. Core Functional Requirements

### FR-1: Personal Resume Intelligence
- Upload PDF resumes (size/MIME/magic-byte validated).
- Extract raw text locally in Node.js and parse into validated structured JSON via Gemini (`@google/genai`).
- Separate **professional employment experience** from **personal/academic projects**.
- Extract personal details, categorized skills (`frontend`, `backend`, `database`, `deployment`, `other`), projects & achievements, qualifications & certifications, and links (Portfolio, LinkedIn, GitHub).
- Support human verification/editing, multiple named resume versions, and selecting one **active approved resume** for downstream agents.

### FR-2: Candidate Profile & Job Preferences
- Fully editable profile: full name, email, mobile number, current location, years of professional experience, technical skills, current CTC, expected CTC, notice period, availability date.
- Search preferences: preferred roles, industries, locations, work modes (remote/hybrid/onsite), relocation willingness, employment types, preferred companies, excluded companies, minimum match score threshold, daily processing cap.
- All preparation agents must read the verified profile and approved resume before generating content.

### FR-3: Secure Browser Authorization & Controls
- Dedicated Playwright user-data directory (`./data/browser-profiles/<platform>`).
- Support manual user login inside a visible headful browser session and reuse authorized sessions where permitted.
- Platform/domain allowlist, per-platform permission toggles, and one-click permission revocation.
- Automatic pause on expired session, OTP, CAPTCHA, 2FA, or unknown form fields.
- Global **Emergency Stop** button that immediately halts active Playwright tasks, queues, and agent runs.
- Never transmit cookies, passwords, or session tokens to Gemini or third-party services.

### FR-4: Job Discovery & Deduplication
- Official public ATS adapters: Greenhouse Job Board API and Lever Postings API.
- Authorized user-driven inputs: manual job URL/description import, structured JSON-LD `JobPosting` extraction from permitted public company career pages, and user-supplied job alert emails/digests (e.g., Naukri, LinkedIn, Instahyre, WorkIndia, Google Job Alerts).
- Extract all 27+ required job attributes; populate missing fields honestly as `Not Disclosed`, `Not Available`, or `Needs Verification`.
- Normalize and deduplicate jobs using canonical URL + external job ID + `(normalizedCompany, normalizedTitle, normalizedLocation)` composite fingerprint.
- Track vacancy availability (`Active`, `Closed`, `Expired`, `Needs Verification`) with `lastVerifiedAt`.

### FR-5: Company Research & Recruiter Contact Verification
- Gather official company website, careers page, LinkedIn URL, industry, size, office location, public address, brief description, and relevant openings from public authorized sources.
- Record intentionally published or user-supplied HR/recruiter details (name, designation, official recruitment email, public recruitment phone, profile URL, source URL, verification status, last verified date).
- Never guess emails/phones or harvest private personal numbers.
- Flag suspicious indicators (upfront fees, unverified domains, requests for sensitive documents/bank details) for manual review.

### FR-6: Explainable Job Matching & Eligibility
- Configurable scoring weights summing to 100%: Technical Skills (40%), Professional Experience (25%), Location Compatibility (15%), Job Role Relevance (10%), Salary Compatibility (10%).
- Output matched skills, missing skills, relevant projects, mandatory eligibility checks, experience gaps, salary concerns, strengths, reasons to apply, and reasons to skip.
- Classify into: `Strong Match`, `Moderate Match`, `Low Match`, `Needs More Information`, `Mandatory Requirement Not Met`.
- Unknown fields (e.g., `Not Disclosed` salary) are treated neutrally rather than automatically penalized, while clearly lowering confidence or triggering `Needs More Information` if critical.
- Explicitly label the score as an internal CareerPilot AI compatibility score—never as an employer ATS score.

### FR-7: Centralized Google Sheets Integration (10 Worksheets)
- Spreadsheet Title: **CareerPilot AI — Personal Job Application Tracker** (private by default).
- Create new spreadsheet or connect existing spreadsheet via Google OAuth 2.0 (`spreadsheets`, `drive.file`, `gmail.compose`).
- Maintain 10 formatted worksheets: `All Jobs` (50 columns), `Company Research`, `Applied Jobs`, `HR and Recruiter Contacts`, `Email Drafts`, `WhatsApp Drafts`, `Interview Tracker`, `Follow-up Tracker`, `Agent Activity Logs`, and `Analytics Dashboard`.
- MongoDB remains authoritative; Sheets provides batch-updated reporting plus controlled two-way sync for approved user-editable columns (notes, manual status confirmations, interview dates, follow-up dates).
- Persistent retry queue with exponential backoff, manual **Sync Now**, sync health metrics, and formula-injection sanitization.

### FR-8: Application Preparation & Browser Form Assistant
- Deduplicate against prior applications, assemble tailored cover letters and screening answers using only verified facts, flag unanswered questions for user input, and generate a review package.
- Build and test Playwright form filling against a **local mock job application portal** first covering all 11 required field types (text, email, phone, number, dropdown, radio, checkbox, textarea, date, file upload, multi-step forms).
- Enforce backend permission levels (`read_analyze`, `prepare_application`, `fill_form`, `submit_application`, `create_gmail_draft`, `create_whatsapp_draft`, `sync_sheets`, `run_scheduled_search`), defaulting to **Review Mode**.
- Record an application as `Applied` only after verified submission confirmation or explicit manual confirmation by the user.

### FR-9: Gmail & WhatsApp Drafts
- **Gmail Draft Agent:** Create drafts in Gmail Drafts (`gmail.compose`) with tailored subject/body and approved PDF resume attachment; save `gmailDraftId`; never auto-send.
- **WhatsApp Draft Agent:** Generate tailored message + official `https://wa.me/<number>?text=<encoded>` link using verified recruitment numbers only; open on user click; never auto-send or use unofficial WhatsApp automation.

### FR-10: Follow-ups, Interviews, Scheduling & Dashboard
- Track interview rounds, preparation topics, recruiter responses, and due follow-ups; stop follow-ups automatically for `Rejected` or `Withdrawn` applications.
- Scheduled background runs (daily discovery, sync, follow-up reminders, daily summary) with pause/resume, retry caps, deduplication, and offline worker detection.
- Full 20-page React dashboard where every button performs its real backend action.

---

## 3. Explicit Non-Goals

- **No multi-tenant SaaS auth/billing** in MVP (built cleanly for single-user personal operation with secure login).
- **No ToS-violating scraping, stealth automation, or CAPTCHA solving** on LinkedIn, Naukri, Instahyre, WorkIndia, or Google Search.
- **No automatic email sending, automatic WhatsApp messaging, or unapproved application submission.**
- **No fabricated candidate claims or speculative recruiter contact guessing.**
