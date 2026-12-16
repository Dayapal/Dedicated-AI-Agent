# System Architecture — CareerPilot AI

## 1. High-Level Architecture Overview

CareerPilot AI follows a **modular monolith + isolated worker** architecture written in TypeScript. MongoDB is the single authoritative database; Redis + BullMQ (introduced in Phase 14, with a MongoDB-backed sync queue starting in Phase 5) handles durable background scheduling; Playwright runs in a dedicated, permission-gated browser worker; and the React dashboard communicates over a Zod-validated REST API.

```mermaid
flowchart TB
    User["User (Web Browser)"] --> FE["React + Vite + Tailwind + Zustand Frontend"]
    FE -->|"REST JSON + Auth Cookie/JWT"| API["Express.js + TypeScript API Server"]

    subgraph BackendCore["Backend Core & Security Layer"]
        API --> Auth["Auth, Rate Limit & Permission Middleware"]
        Auth --> Orch["Deterministic Agent Orchestrator"]
        Orch --> Validator["Security & Policy Validator"]
        Orch --> Agents["Logical Agent Services (Resume, Discovery, Match, Prep, Follow-up, Analytics)"]
    end

    subgraph DataLayer["Authoritative Storage & Queues"]
        Agents --> Mongo[("MongoDB (18 Collections)")]
        Orch --> SyncQ["Sheets Sync Queue (MongoDB -> BullMQ/Redis Phase 14)"]
    end

    subgraph ExternalIntegrations["Controlled External & Local Integrations"]
        Agents -->|"@google/genai SDK"| Gemini["Gemini API (Untrusted Input Isolated)"]
        Agents -->|"Official OAuth 2.0"| GWorkspace["Google Sheets v4 & Gmail v1 APIs"]
        Agents -->|"Official HTTPS REST"| ATS["Greenhouse & Lever Public APIs"]
        Orch -->|"Domain-Allowlisted Headful/Controlled"| PW["Playwright Browser Worker (Dedicated Profile)"]
        FE -->|"User-Clicked URL"| WA["Official WhatsApp wa.me Click-to-Chat"]
    end
```

---

## 2. Technology Stack & Architectural Rationale

| Layer | Chosen Technology | Why It Fits CareerPilot AI |
| :--- | :--- | :--- |
| **Frontend** | React, TypeScript, Vite, Tailwind CSS, React Router, **Zustand**, **Recharts** | Fast local builds, type-safe API contracts, low boilerplate state management, declarative charts. |
| **Backend** | Node.js (v22+ LTS), Express.js, TypeScript, Mongoose, **Zod** | Single language across stack, mature Google/Playwright SDKs, runtime schema validation for inputs & LLM JSON. |
| **AI SDK** | **`@google/genai`** (official unified SDK) | Current official Gemini SDK supporting `ai.models.generateContent`, `responseSchema`, and `tools` (function calling). |
| **Browser** | **Playwright** | Reliable cross-browser automation, built-in auto-waiting, persistent browser contexts for manual login reuse, first-class test runner. |
| **Queues & Cron** | MongoDB job queue (Phase 5) -> **Node-cron + Redis + BullMQ** (Phase 14) | Keeps Phase 1–13 infrastructure light (no Redis required until Phase 14) while delivering persistent retries, pause/resume, and deduplication for production scheduling. |
| **Testing** | **Vitest** + **Playwright Test** | Fast TypeScript unit/integration tests and real browser form-filling verification against a local mock portal. |

---

## 3. Architectural Decisions & Trade-Offs (Explained Simply)

### Decision 1: Deterministic TypeScript Orchestrator vs. Heavy Multi-Agent Frameworks
- **Choice:** Build the 14 logical agents as clean, typed TypeScript service modules coordinated by an explicit deterministic state-machine Orchestrator, using `@google/genai` structured outputs and function calling directly.
- **Why (Simple Terms):** Instead of letting AI agents freely chat with each other and decide when to click buttons or send data, our backend code strictly controls *what step runs next* and checks backend database permissions before any action happens.
- **Trade-offs:**
  - *Pros:* Predictable state transitions, easy debugging, strict enforcement of approval gates outside the LLM, zero framework lock-in.
  - *Cons:* Less "autonomous open-ended planning" for unusual edge cases, which is actually desirable for a security-sensitive job assistant. MCP or RAG can be added cleanly in Phase 13+ behind service interfaces if cross-resume/company semantic retrieval grows large.

### Decision 2: Sequential Tool Calling + Structured Output Pattern in `@google/genai`
- **Choice:** Separate tool-calling turns (where Gemini requests data lookups like `getApprovedProfile` or `searchCompanyJobs`) from final JSON extraction turns (`responseMimeType: "application/json"` + `responseSchema` + Zod verification).
- **Why (Simple Terms):** Current Gemini API behavior restricts combining `responseSchema` JSON mode and `tools` function declarations in the exact same single request. Running a tool-gathering loop first and then a structured JSON formatting pass guarantees valid, schema-checked outputs every time.
- **Trade-offs:** Slightly higher latency (one extra model call on multi-step tasks) in exchange for 100% deterministic Zod-validated JSON parsing.

### Decision 3: Policy-Compliant Job Discovery (Official ATS APIs + Alerts/Imports) vs. Portal Scraping
- **Choice:** Query official public APIs (`boards-api.greenhouse.io`, `api.lever.co`), parse structured JSON-LD (`JobPosting`) from permitted company career pages, and ingest user-supplied job alerts/URLs/JDs—while explicitly **not** scraping LinkedIn, Naukri, Instahyre, WorkIndia, or Google Search.
- **Why (Simple Terms):** Platforms like LinkedIn and Naukri ban accounts that run automated scrapers, and Google Search blocks automated bots. Using official APIs and your own job alert emails/URLs keeps your accounts safe, stays 100% legal/compliant, and prevents brittle scraper breakage.
- **Trade-offs:** Discovery on closed portals relies on user-forwarded alerts or manual URL/JD imports rather than background crawling, which trades full automation for account safety and reliability.

### Decision 4: Minimal OAuth Scopes (`gmail.compose` + `spreadsheets` + `drive.file`) vs. Broad Inbox/Drive Access
- **Choice:** Request only `https://www.googleapis.com/auth/gmail.compose`, `https://www.googleapis.com/auth/spreadsheets`, and `https://www.googleapis.com/auth/drive.file` by default.
- **Why (Simple Terms):** `gmail.compose` lets CareerPilot create Gmail drafts without letting the app read your private emails. `drive.file` limits access strictly to the spreadsheet CareerPilot creates or that you explicitly select—protecting the rest of your Google Drive.
- **Trade-offs:** Because `gmail.compose` cannot *read* incoming job alert emails automatically, MVP job alerts are imported by pasting/uploading `.eml`/text or via an optional future opt-in `gmail.readonly` toggle if you explicitly choose to enable it in Google Cloud Testing mode.

### Decision 5: Zustand + Recharts vs. Redux Toolkit + Chart.js
- **Choice:** Use **Zustand** for client state and **Recharts** for dashboard charts.
- **Why (Simple Terms):** Zustand requires a fraction of the setup code compared to Redux Toolkit while still supporting clean slices (`authStore`, `jobsStore`, `syncStore`, `emergencyStopStore`). Recharts renders responsive React SVG components natively without canvas lifecycle boilerplate.
- **Trade-offs:** Easy to swap or extend per-page because API fetching lives in typed service hooks rather than tightly coupled Redux middleware.

### Decision 6: Phased Queue Evolution (MongoDB Retry Queue in Phase 5 -> BullMQ + Redis in Phase 14)
- **Choice:** Use MongoDB's `synchronizationJobs` collection for reliable Google Sheets batching and retries starting in Phase 5, and introduce Redis + BullMQ in Phase 14 for cron schedules, pause/resume, and background workers.
- **Why (Simple Terms):** You get reliable, crash-safe Google Sheets syncing in Phase 5 without needing to install and manage Redis on day one. When we reach Phase 14's full background scheduler, Redis + BullMQ plugs in cleanly.

### Decision 7: Local PDF Text Extraction First
- **Choice:** Extract PDF text locally on the backend (`pdf-parse` / `pdfjs-dist`) before sending sanitized text to Gemini for structured JSON conversion.
- **Why (Simple Terms):** Local extraction is fast, free, inspectable, and lets us validate file magic bytes and strip unwanted metadata before calling Gemini. (Scanned image-only PDFs can be flagged clearly for OCR or optional user-approved multimodal parsing.)

---

## 4. Repository Structure (Target Layout)

```text
Dedicated-AI-Agent/
├── AGENTS.md
├── README.md
├── docs/                           # Phase 0 specifications
├── package.json                    # Workspace root scripts
├── shared/                         # Shared Zod schemas, enums, DTO types
├── backend/
│   ├── src/
│   │   ├── config/                 # Env validation (Zod), DB, encryption keys
│   │   ├── models/                 # 18 Mongoose models + indexes
│   │   ├── middleware/             # Auth, rate-limit, RBAC/permissions, error handler
│   │   ├── routes/                 # Express REST controllers
│   │   ├── agents/                 # 14 logical agent modules + orchestrator
│   │   ├── integrations/           # Gemini, Google OAuth/Sheets/Gmail, ATS adapters, Playwright
│   │   ├── queues/                 # Sync queue (Phase 5) & BullMQ workers (Phase 14)
│   │   └── utils/                  # Sanitization, formula-injection guard, logger
│   └── tests/                      # Vitest unit & integration suites
├── frontend/
│   ├── src/
│   │   ├── pages/                  # 20 dashboard pages
│   │   ├── components/             # Reusable UI, approval modals, status badges
│   │   ├── stores/                 # Zustand stores
│   │   ├── services/               # Typed API client
│   │   └── charts/                 # Recharts analytics components
│   └── tests/                      # Vitest + Playwright E2E tests
└── mock-portal/                    # Local mock job application website (Phase 10)
```
