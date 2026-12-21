# Gemini API Setup & Configuration Guide — CareerPilot AI

CareerPilot AI keeps all Gemini AI credentials strictly on the backend (`backend/.env`). The React frontend never receives `GEMINI_API_KEY`.

---

## 1. Obtaining a Gemini API Key

1. Sign in to **Google AI Studio** (`https://aistudio.google.com/`).
2. Navigate to **Get API key** -> **Create API key**.
3. Copy the generated key (starts with `AIza...`). Keep it secret and never commit it to Git (`.gitignore` excludes `backend/.env`).

---

## 2. Backend Environment Variables (`backend/.env`)

Copy `backend/.env.example` to `backend/.env` if you have not already, then configure the Phase 3 AI variables:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | *(empty)* | Your secret Google AI Studio Gemini API key. When empty, AI parsing is unavailable and the local deterministic parser continues working. |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Gemini model ID used for structured extraction and read-only tool calls. |
| `AI_ENABLED` | `true` | Master toggle (`true` or `false`). Set `false` to disable all AI API calls immediately without removing your key. |
| `AI_REQUEST_TIMEOUT_MS` | `30000` | Maximum wait time per provider request in milliseconds (`1000`–`120000`). |
| `AI_MAX_RETRIES` | `2` | Maximum automatic retries (`0`–`5`) for transient retryable errors (`429` rate limit, `503` overload, network timeouts). |
| `AI_MAX_OUTPUT_TOKENS` | `4096` | Upper bound on tokens generated per AI response (`256`–`65536`). |

---

## 3. Supported Models

CareerPilot AI validates `GEMINI_MODEL` against verified Gemini model identifiers:
- `gemini-2.5-flash` *(recommended default: fast, supports structured JSON & function calling)*
- `gemini-2.5-pro` *(heavier reasoning, lower rate limits / higher latency)*
- `gemini-2.5-flash-lite`
- `gemini-2.0-flash`
- `gemini-2.0-flash-lite`

Configuring an unsupported model ID fails fast with `UNSUPPORTED_MODEL` (`400`) without wasting API retries.

---

## 4. Enabling & Disabling AI Safely

- **Disable AI temporarily:** Set `AI_ENABLED=false` in `backend/.env` and restart the backend. The Resume Manager UI will show **AI Disabled**, and `POST /api/v1/resumes/:id/parse` returns `503 AI_DISABLED`.
- **Fallback without AI:** Uploading PDFs still extracts raw text locally via `unpdf` and populates initial structured fields via `localResumeParser.ts`, which you can edit and approve manually.
- **Inspect readiness:** Check `GET /api/v1/ai/status` (or look at the AI status badge in Resume Manager) to verify `aiEnabled`, `configured`, `ready`, and `model` without exposing your API key.
