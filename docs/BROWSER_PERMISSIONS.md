# Browser Authorization & Permission Controls — CareerPilot AI

## 1. Dedicated Browser Profile Architecture

- CareerPilot AI uses Playwright's `launchPersistentContext` stored locally under `./data/browser-profiles/<platform>` (excluded from Git via `.gitignore`).
- It **never** reads or hijacks your daily personal Chrome profile, avoiding cross-site cookie exposure.
- Manual login happens in a visible headful browser launched by the user via `POST /api/v1/browser/authorize/:platform`. Once the user logs in and closes/confirms the session, the persistent profile reuses the authorized session only for explicitly permitted actions.

---

## 2. Domain Allowlist & Website-Specific Controls

Each browser integration record in `integrations` defines:
- `allowedDomains[]`: Exact hostnames permitted for navigation (e.g., `localhost` for `mock-portal`, or specific company ATS domains like `boards.greenhouse.io`, `jobs.lever.co`).
- `permittedActions[]`: Granular flags (`view_posting`, `fill_form`, `upload_resume`, `submit_with_approval`).
- Playwright attaches a `page.route('**/*', ...)` / navigation guard that **aborts** top-level navigation to any hostname outside the active `allowedDomains[]` allowlist.

---

## 3. Mandatory Pause Conditions

The Browser Form Assistant **must immediately pause** and hand control back to the user whenever any of the following occur:
1. **Authentication Expired / Login Wall:** Redirect to login page or HTTP `401`/`403`.
2. **OTP / 2FA / Email Verification Prompt:** Any verification code input detected.
3. **CAPTCHA / Anti-Bot Challenge:** Any reCAPTCHA, hCaptcha, Cloudflare Turnstile, or human-verification widget detected (never solved or bypassed).
4. **Unknown / Unanswered Screening Field:** Any required field with no high-confidence verified match in `candidateProfiles` or `applications.screeningAnswers`.
5. **Final Submission Gate:** Always pauses before clicking Submit unless **both** global `submit_application` permission is enabled **and** an active per-application `approvals` record exists.

---

## 4. Credential Isolation & Emergency Stop

- **Credential Isolation:** Browser cookies, localStorage, and session tokens stay strictly inside `./data/browser-profiles/` on disk. They are never serialized into API responses, logs, Google Sheets, or Gemini prompts.
- **Permission Revocation:** Clicking **Revoke** on `Browser Connections` closes active contexts for that platform, wipes its `./data/browser-profiles/<platform>` directory, and marks the integration `Disconnected`.
- **Emergency Stop:** Clicking the persistent **Emergency Stop** button sets `users.emergencyStopActive = true`, closes all active Playwright browser contexts immediately, aborts running Orchestrator tasks, pauses BullMQ queues, and writes an `auditLogs` record.
