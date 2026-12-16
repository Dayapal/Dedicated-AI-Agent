# Target Platform Policies & Integration Boundaries — CareerPilot AI

Before building any job discovery or application adapter, CareerPilot AI documents the verified Terms of Service (ToS), official APIs, and permitted automation boundaries for each platform.

---

## 1. Platform Integration Matrix

| Platform | Official Public API / Mechanism | Automated Scraping / Bot Policy | CareerPilot AI Integration Boundary |
| :--- | :--- | :--- | :--- |
| **Greenhouse** | **Yes:** `GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs?content=true` (public, no auth for GET; POST application requires company board API key) | Public Job Board GET API is officially documented for reading job listings | **Official API Adapter:** Poll configured company board tokens via REST; form-fill via approved Browser Assistant or manual handoff |
| **Lever** | **Yes:** `GET https://api.lever.co/v0/postings/{company_name}?mode=json` (public GET; EU endpoint `api.eu.lever.co`) | Public Postings v0 GET API is officially documented | **Official API Adapter:** Poll configured company handles via REST; form-fill via approved Browser Assistant or manual handoff |
| **Company Career Pages** | Public HTML (`schema.org/JobPosting` JSON-LD) or RSS/sitemap feeds | Respect `robots.txt` and rate limits; no bypassing auth/CAPTCHAs | **Permitted Public Parser + Manual URL Import:** Extract structured JSON-LD / user-imported URLs only when allowed |
| **LinkedIn** | Restricted Partner APIs only (Marketing/Talent Solutions); no public job-search API | Section 8.2 of User Agreement strictly prohibits automated scraping, bots, or data extraction | **No Scraping / No Bot Submission:** Import via user-supplied LinkedIn Job Alert digests/emails or manual URL/JD paste; manual application handoff |
| **Naukri.com** | Enterprise recruiter APIs only; no open public job-seeker API | Terms of Use prohibit automated crawling, harvesting, or bot interaction | **No Scraping / No Bot Submission:** Import via user-supplied Naukri job alerts or manual URL/JD paste; manual application handoff |
| **Instahyre** | No public job-seeker API | Terms prohibit automated extraction or bot activity | **No Scraping / No Bot Submission:** Import via user-supplied alerts or manual URL/JD import; manual application handoff |
| **WorkIndia** | No public job-seeker API | Terms prohibit automated scraping or bot access | **No Scraping / No Bot Submission:** Import via user-supplied alerts or manual URL/JD import; manual application handoff |
| **Google Job Search** | No official public Google Jobs API (Custom Search JSON API is restricted/being phased out; Cloud Talent Solution is for your own uploaded corpus) | Google ToS prohibits automated Search/SERP scraping | **No Google SERP Scraping:** Users enable native Google Job Alerts and forward/import alert emails or paste job URLs manually |
| **Gmail** | **Yes:** Official Gmail API v1 (`gmail.compose` scope) | Permitted via OAuth 2.0 | **Drafts Only:** Create drafts with resume attachment; never auto-send |
| **WhatsApp** | **Yes:** Official Click-to-Chat URL (`https://wa.me/<intl_digits>?text=<encoded>`) | Unofficial WhatsApp Web automation libraries risk account bans | **Official Click-to-Chat Only:** Generate prefilled URL for user click; never auto-send |
| **Google Sheets** | **Yes:** Official Google Sheets API v4 (`spreadsheets`, `drive.file`) | Quotas: 300 req/min/project, 60 req/min/user | **Batch + Backoff Sync:** MongoDB authoritative; controlled 2-way editable fields |
| **Local Mock Portal** | Local Express/HTML test app (`mock-portal/`) | Full ownership (test environment) | **Primary Playwright Test Target (Phase 10):** Tests all 11 form field types & approval gates |

---

## 2. Policy Enforcement Rule

If a platform adapter does not have an official public API or explicit user-authorized permitted flow, CareerPilot AI **never** improvises a headless scraper. Instead, the discovery & application pipeline cleanly routes through:
1. **User-Supplied Job Alert / EML / URL Import** (for discovery)
2. **Application Preparation Package** (tailored cover letter + copyable screening answers)
3. **Manual Handoff** (opens target URL for the user and records `Applied` only after user confirmation)
