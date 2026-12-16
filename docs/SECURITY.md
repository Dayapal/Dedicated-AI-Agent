# Security & Privacy Architecture — CareerPilot AI

## 1. Threat Model & Core Protections

| Threat | Mitigation Strategy |
| :--- | :--- |
| **OAuth Token / Secret Theft** | Google OAuth tokens encrypted at rest using **AES-256-GCM** (`ENCRYPTION_KEY` 32-byte env secret); never returned to frontend, logged, or passed to Gemini. |
| **Prompt Injection in JDs / PDFs / Webpages** | All external text treated as untrusted data inside strict delimiters; Gemini responses validated via `responseSchema` + **Zod**; LLM cannot directly call privileged actions without backend permission checks. |
| **Spreadsheet Formula Injection** | Any string starting with `=`, `+`, `-`, `@`, `\t`, or `\r` is prefixed with `'` before writing to Google Sheets; `HYPERLINK` formulas only generated server-side from validated `https://` URLs. |
| **Malicious Resume PDF Upload** | Enforce max size (5 MB), MIME type (`application/pdf`), `%PDF-` magic-byte header check, SHA-256 hashing, and local non-executing text extraction. |
| **Unauthorized Submission or Outreach** | Backend middleware enforces `preferences.permissions` + per-item `approvals`; Gmail uses `gmail.compose` drafts only; WhatsApp uses `wa.me` links only; browser submit disabled by default. |
| **SSRF on Manual URL Import / Company Research** | Validate URLs (`http:`/`https:` only), block private/loopback/link-local IP ranges (`127.0.0.0/8`, `10.0.0.0/8`, `169.254.0.0/16`, `::1`) during server-side fetches (except explicit `mock-portal` in dev/test). |
| **API Abuse / Brute Force** | `express-rate-limit` on auth and AI-triggering routes; `helmet` security headers; strict CORS origin allowlist; HTTP-only `SameSite=Lax` auth cookies. |
| **Uncontrolled Agent Runaway** | Daily job processing caps, BullMQ retry limits, and instant global **Emergency Stop**. |
| **Data Exposure in Logs** | Structured logger redacts `authorization`, `cookie`, `access_token`, `refresh_token`, `password`, `GEMINI_API_KEY`, and `ENCRYPTION_KEY`; `Agent Activity Logs` sheet stores only sanitized summaries. |

---

## 2. Environment Variable Validation

At server startup, `config/env.ts` validates all environment variables via **Zod**:
- **Strictly Required at Boot (Phase 1+):** `NODE_ENV`, `PORT`, `MONGO_URI`, `FRONTEND_URL`, `JWT_SECRET` (min 32 chars), `ENCRYPTION_KEY` (64 hex chars / 32 bytes). Missing or malformed core keys cause an immediate fail-fast exit with a clear diagnostic message (never printing secret values).
- **Phase-Scoped Integration Secrets (Optional at Boot, Required When Activated):** `GEMINI_API_KEY` (Phase 3+), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` (Phase 5+), and `REDIS_URL` (Phase 14+). Readiness checks report unconfigured integrations clearly without blocking early-phase startup.

---

## 3. Data Deletion & Integration Revocation

- Users can delete individual resume versions, jobs, drafts, or reset their entire workspace cleanly.
- Revoking Google OAuth triggers token revocation at Google, removes encrypted tokens from `integrations`, and preserves local MongoDB data unless the user deletes it.
- Revoking a Browser Connection deletes its dedicated `./data/browser-profiles/<platform>` directory and clears its allowlist configuration.
