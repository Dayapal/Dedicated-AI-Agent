# REST API Design — CareerPilot AI

- **Base URL:** `/api/v1`
- **Content Type:** `application/json` (except `multipart/form-data` for PDF resume uploads)
- **Validation:** Every `POST`, `PUT`, and `PATCH` request body, route param, and query param is validated using **Zod** middleware.
- **Auth & Security:** HTTP-only signed session/JWT cookie (`SameSite=Lax`, `HttpOnly`), CSRF protection for state-changing requests, Express rate limiting, and backend permission middleware (`requirePermission(permissionKey)`).

---

## 1. Standard Response & Error Format

```json
// Success
{ "success": true, "data": { ... }, "meta": { "page": 1, "limit": 20, "total": 142 } }

// Error
{
  "success": false,
  "error": {
    "code": "PERMISSION_DENIED",
    "message": "Programmatic submission is disabled in Review Mode.",
    "details": []
  }
}
```

---

## 2. Endpoint Groups

### Auth & Emergency Controls
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/auth/register` | One-time owner setup (atomically disabled once an owner exists) |
| `POST` | `/auth/login` | Authenticate user, set HTTP-only session cookie |
| `POST` | `/auth/logout` | Clear session |
| `GET` | `/auth/me` | Current user & emergency stop status |
| `GET` | `/settings` | Get application settings & readiness status of integrations |
| `PUT` | `/settings` | Update general workspace settings |
| `DELETE` | `/system/data` | Selective or full workspace data deletion (requires explicit confirmation) |
| `POST` | `/system/emergency-stop` | Immediately halt all active agent runs, workers, & Playwright contexts |
| `POST` | `/system/emergency-resume` | Clear emergency stop flag after manual verification |
| `GET` | `/health` | DB, Redis (Phase 14+), and worker health check |

### Resume Intelligence (`/resumes`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/resumes` | List all resume versions |
| `POST` | `/resumes/upload` | Upload PDF, validate magic bytes, extract text locally |
| `POST` | `/resumes/:id/parse` | Run Gemini structured extraction on extracted text |
| `PATCH` | `/resumes/:id` | Edit extracted fields & mark `Approved` |
| `POST` | `/resumes/:id/activate` | Set as the single active approved resume |
| `DELETE` | `/resumes/:id` | Delete non-active resume version |

### Candidate Profile & Preferences (`/profile`, `/preferences`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/profile` | Fetch verified candidate profile |
| `PUT` | `/profile` | Update candidate profile (Zod validated) |
| `GET` | `/preferences` | Fetch search preferences, weights, permissions, schedules |
| `PUT` | `/preferences` | Update preferences (enforces weights sum = 100) |
| `PATCH` | `/preferences/permissions` | Update backend permission toggles |

### Job Discovery & Management (`/jobs`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/jobs` | Paginated, filterable job list (source, status, match score, search) |
| `GET` | `/jobs/:id` | Full job details + company + match analysis + application state |
| `POST` | `/jobs/import-manual` | Import job from URL and/or pasted job description |
| `POST` | `/jobs/import-alert` | Parse user-supplied job alert text or `.eml` content |
| `POST` | `/jobs/discover` | Trigger discovery agent for enabled ATS/source adapters |
| `POST` | `/jobs/:id/verify-availability` | Re-check if posting is still open |
| `PATCH` | `/jobs/:id` | Update editable notes/priority/manual status |

### Company & HR Contacts (`/companies`, `/contacts`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/companies` | List researched companies |
| `POST` | `/companies/:id/research` | Run public Company Research agent |
| `GET` | `/contacts` | List deduplicated HR/recruiter contacts |
| `POST` | `/contacts` | Manually add or save verified public HR contact |
| `PATCH` | `/contacts/:id/verify` | Update contact verification status or flag suspicious entry |

### Job Matching (`/matches`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/matches/evaluate/:jobId` | Score a specific job against active approved resume + profile |
| `POST` | `/matches/evaluate-batch` | Score newly discovered unscored jobs |
| `GET` | `/matches/:jobId` | Fetch explainable match report |

### Applications & Browser Form Assistance (`/applications`, `/browser`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/applications` | List prepared, queued, and submitted applications |
| `POST` | `/applications/prepare/:jobId` | Run Application Preparation agent (cover letter + screening Q&A) |
| `PATCH` | `/applications/:id/clarify` | Submit user answers to unanswered screening questions |
| `POST` | `/applications/:id/approve` | Grant explicit approval for next allowed step |
| `POST` | `/applications/:id/confirm-submitted` | Record user-confirmed manual submission as `Applied` |
| `GET` | `/browser/sessions` | List platform browser profiles, domains, and session status |
| `POST` | `/browser/authorize/:platform` | Launch headful dedicated Playwright profile for manual login |
| `POST` | `/browser/revoke/:platform` | Revoke platform permissions & clear dedicated session |
| `POST` | `/browser/fill/:applicationId` | Run Playwright form filler (pauses at review/CAPTCHA/submit gate) |

### Gmail & WhatsApp Drafts (`/drafts`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/drafts/gmail` | List Gmail drafts |
| `POST` | `/drafts/gmail/generate/:jobId` | Generate tailored email & create real Gmail Draft via `gmail.compose` |
| `GET` | `/drafts/whatsapp` | List WhatsApp drafts |
| `POST` | `/drafts/whatsapp/generate/:jobId` | Generate personalized message & `https://wa.me/...` URL |
| `PATCH` | `/drafts/:id/status` | User manually marks contacted / updates notes |

### Interviews & Follow-ups (`/interviews`, `/follow-ups`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/interviews` | List interviews |
| `POST` | `/interviews` | Create interview + generate AI preparation topics |
| `PATCH` | `/interviews/:id` | Update round, feedback, result |
| `GET` | `/follow-ups` | List scheduled/due follow-ups |
| `POST` | `/follow-ups/:id/generate-draft` | Generate tailored follow-up draft (respects stop rules) |
| `PATCH` | `/follow-ups/:id` | Update follow-up date/status |

### Google OAuth & Sheets Integration (`/google`, `/sheets`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/google/auth-url` | Generate OAuth 2.0 consent URL with CSRF `state` |
| `GET` | `/google/callback` | Exchange auth code, encrypt tokens, store in `integrations` |
| `POST` | `/google/disconnect` | Revoke token & disconnect Google integration |
| `GET` | `/sheets/status` | Connection state, spreadsheet link, last sync, pending/failed counts, sync history |
| `POST` | `/sheets/create` | Create **CareerPilot AI — Personal Job Application Tracker** with all 10 formatted tabs |
| `POST` | `/sheets/connect` | Connect an existing spreadsheet ID and validate/initialize tabs |
| `POST` | `/sheets/sync-now` | Trigger immediate push + controlled 2-way pull synchronization |
| `GET` | `/sheets/conflicts` | List detected 2-way sync conflicts |
| `POST` | `/sheets/conflicts/:id/resolve` | Resolve conflict (`keep_mongo` or `accept_sheet`) |

### Orchestrator, Schedules, Analytics & Logs (`/agents`, `/schedules`, `/analytics`, `/logs`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/agents/run` | Trigger controlled workflow run |
| `GET` | `/agents/runs` | Execution history & daily summaries |
| `GET` | `/schedules` | View BullMQ/`node-cron` schedules & worker online status |
| `PUT` | `/schedules` | Update schedule intervals & daily caps |
| `POST` | `/schedules/:id/pause` | Pause scheduled job |
| `POST` | `/schedules/:id/resume` | Resume scheduled job |
| `GET` | `/analytics/overview` | Dashboard KPIs, funnel rates, time-series data |
| `GET` | `/logs/audit` | Sanitized audit log viewer |
