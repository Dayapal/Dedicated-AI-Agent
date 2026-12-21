# CareerPilot AI

**CareerPilot AI** is a dedicated, privacy-first personal AI job search and application assistant built with TypeScript, React, Express, MongoDB, Gemini (`@google/genai`), Playwright, and the official Google Workspace APIs (Google Sheets, Gmail, and OAuth 2.0).

> **Current Status:** **Phase 13 (Agent Orchestration)** — Deterministic 14-agent `OrchestratorService` state machine connecting profile validation, ATS discovery/dedup, company research, 40/25/15/10/10 matching, application prep, Review Mode `approvals`, Gmail/WhatsApp drafting, optional Playwright form assistance, sanitized `auditLogs`, `Agent Activity Logs` (`A`–`Q`) Google Sheets sync, and `/logs` execution UI are active.

---

## Local Setup & Quick Start (Phase 1)

### 1. Prerequisites
- **Node.js:** v22+ LTS (`node -v`)
- **npm:** v10+ (`npm -v`)
- **MongoDB:** Running locally on `mongodb://127.0.0.1:27017`

### 2. Install Dependencies
```bash
npm install
npm run build:shared
```

### 3. Configure Environment Variables
Copy the example environment files and replace the placeholder secrets with your own 32+ character `JWT_SECRET` and 64-hex-character `ENCRYPTION_KEY`:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

*(On Windows PowerShell, use `Copy-Item backend/.env.example backend/.env` and `Copy-Item frontend/.env.example frontend/.env`.)*

### 4. Run in Development Mode
```bash
npm run dev
```
- **Frontend:** http://localhost:5173
- **Backend API:** http://localhost:4000/api/v1/health

### 5. Verification Commands
```bash
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
```

---

## Core Capabilities

- **Personal Resume Intelligence:** Upload PDF resumes, extract text locally, parse into validated structured JSON via Gemini, manage multiple versions, and enforce human verification before use.
- **Candidate Profile & Preferences:** Store verified experience, skills, CTC expectations, notice period, preferred roles/locations, and company allow/exclude rules.
- **Policy-Compliant Job Discovery:** Fetch jobs from official public ATS APIs (Greenhouse, Lever), process user-supplied job alerts and manual URL/JD imports, normalize fields, deduplicate records, and track vacancy availability.
- **Company & HR Contact Research:** Gather verified public company profiles and intentionally published recruitment contact details without guessing or bypassing access controls.
- **Explainable Job Matching:** Score opportunities using configurable weights (Skills 40%, Experience 25%, Location 15%, Role 10%, Salary 10%) with transparent strengths, gaps, and eligibility flags.
- **Centralized Google Sheets Tracker (10 Worksheets):** Automatically create, format, and synchronize a private Google Spreadsheet (**CareerPilot AI — Personal Job Application Tracker**) backed by MongoDB as the authoritative source of truth.
- **Application Preparation & Permitted Form Assistance:** Draft tailored cover letters and screening answers; assist with Playwright form filling on a local mock portal and permitted platforms with manual checkpoints for login, OTP, CAPTCHA, and final submission approval.
- **Gmail & WhatsApp Drafts (Never Auto-Sent):** Generate personalized Gmail drafts (`gmail.compose`) with resume attachments and official WhatsApp click-to-chat links (`wa.me`) for user review and manual sending.
- **Scheduling, Follow-ups & Analytics:** Run configurable background schedules, track interviews and due follow-ups, and view conversion analytics in both the web dashboard and Google Sheets.

---

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React, TypeScript, Vite, Tailwind CSS, React Router, Zustand, Recharts |
| **Backend** | Node.js (v22+ LTS), Express.js, TypeScript, Mongoose, MongoDB, Zod |
| **AI & Agents** | `@google/genai` (Gemini API), Structured Outputs, Function Calling, Deterministic TS Orchestrator |
| **Automation & Queues** | Playwright (dedicated profile), `node-cron`, Redis + BullMQ (Phase 14) |
| **Google Integrations** | Official `googleapis` SDK (OAuth 2.0, Sheets v4, Gmail v1, Drive `drive.file`) |
| **Testing & Infra** | Vitest, Playwright Test, Docker & Docker Compose |

---

## Project Structure (Planned)

```text
Dedicated-AI-Agent/
├── AGENTS.md                 # Engineering rules & phase-gated workflow
├── README.md                 # Project overview
├── docs/                     # Phase 0 architecture & specification suite
├── shared/                   # Shared Zod schemas & TypeScript contracts (Phase 1+)
├── backend/                  # Express API, Mongoose models, agents, workers (Phase 1+)
├── frontend/                 # Vite + React + Tailwind dashboard (Phase 1+)
├── mock-portal/              # Local test job application portal for Playwright (Phase 10)
└── docker-compose.yml        # MongoDB, Redis, backend, frontend services (Phase 16)
```

---

## Documentation Index

Start with [AGENTS.md](./AGENTS.md) and explore the full specification suite:

- **Product & Architecture:** [PRD](./docs/PRD.md) · [Architecture](./docs/ARCHITECTURE.md) · [Development Plan](./docs/DEVELOPMENT_PLAN.md)
- **Data & APIs:** [Database Design](./docs/DATABASE_DESIGN.md) · [API Design](./docs/API_DESIGN.md) · [Agent Workflow](./docs/AGENT_WORKFLOW.md)
- **AI & Gemini:** [AI Integration](./docs/AI_INTEGRATION.md) · [Gemini Setup](./docs/GEMINI_SETUP.md) · [Prompt Engineering](./docs/PROMPT_ENGINEERING.md) · [AI Tool Registry](./docs/AI_TOOL_REGISTRY.md)
- **Google Workspace:** [Google Sheets Schema](./docs/GOOGLE_SHEETS_SCHEMA.md) · [Google Sheets Sync](./docs/GOOGLE_SHEETS_SYNC.md) · [Google OAuth Setup](./docs/GOOGLE_OAUTH_SETUP.md)
- **Compliance & Security:** [Portal Policies](./docs/PORTAL_POLICIES.md) · [Browser Permissions](./docs/BROWSER_PERMISSIONS.md) · [Security](./docs/SECURITY.md)
- **Quality & Ops:** [Testing Strategy](./docs/TESTING_STRATEGY.md) · [Deployment](./docs/DEPLOYMENT.md)
