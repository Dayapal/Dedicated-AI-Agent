# AI Integration Architecture — CareerPilot AI (Phase 3)

This document explains how **CareerPilot AI** integrates Google Gemini using the official `@google/genai` SDK, how AI outputs are validated and isolated from approved candidate data, and how to test the AI pipeline safely.

---

## 1. High-Level Architecture

CareerPilot AI separates AI provider communication from business logic using a centralized backend service layer under `backend/src/integrations/ai/`:

| Module | File | Responsibility |
| :--- | :--- | :--- |
| **Provider Interface & Errors** | `types.ts` | Defines `AiProvider`, request/response contracts, and `AiServiceError`. Enables swapping or adding another AI provider later without changing routes or agents. |
| **Gemini Client Singleton** | `geminiClient.ts` | Initializes one shared `GoogleGenAI` instance with `httpOptions.timeout` and `httpOptions.retryOptions: { attempts: 1 }` so our executor controls retries explicitly. |
| **Gemini Provider** | `geminiProvider.ts` | Implements `AiProvider` using `client.models.generateContent(...)`, returning text, finish reason, `functionCalls`, and `usageMetadata`. |
| **Mock AI Provider** | `mockAiProvider.ts` | Deterministic test provider returning scripted responses or simulated errors (`429`, `401`, malformed JSON, timeouts) with zero network calls. |
| **Error Classifier** | `errorClassifier.ts` | Maps raw SDK/HTTP/network errors into sanitized categories (`RATE_LIMIT`, `QUOTA_EXHAUSTED`, `INVALID_CREDENTIALS`, `TIMEOUT`, `UNSUPPORTED_MODEL`, etc.) and redacts any API keys from messages. |
| **Prompt Manager** | `promptManager.ts` | Stores versioned prompt templates (`resume-extraction/v1.0.0`), enforces input size limits, strips control characters, and isolates untrusted text inside nonce-tagged XML delimiters. |
| **Structured Validator** | `structuredValidator.ts` | Detects policy blocks, empty responses, `MAX_TOKENS` truncation, and malformed JSON, then validates parsed JSON against strict Zod schemas. |
| **Usage Tracker** | `usageTracker.ts` | Records sanitized execution metadata (`requestId`, `operationName`, `provider`, `model`, `inputTokens`, `outputTokens`, `durationMs`, `retryCount`, `promptVersion`) in MongoDB (`aiExecutionLogs`) and structured logs without storing API keys or resume text. |
| **Central Executor** | `aiExecutor.ts` | Orchestrates `AI_ENABLED` checks, bounded exponential-backoff retries (`AI_MAX_RETRIES`), per-request timeouts (`AI_REQUEST_TIMEOUT_MS`), structured output parsing, and multi-turn tool calling. |

---

## 2. How Structured Resume Parsing Works (`POST /api/v1/resumes/:id/parse`)

1. **Authorization & Ownership Check:** Verifies the requested resume belongs to the workspace owner (`403` if owned by another user, `404` if missing).
2. **Readable Text Check:** Verifies `extractedRawText` is non-empty (`400 EMPTY_RESUME_TEXT` for scanned image-only PDFs).
3. **Untrusted Input Isolation:** Sanitizes control characters, checks max length (`50,000` chars), and wraps the resume text inside `<UNTRUSTED_RESUME_TEXT nonce="...">`.
4. **Zero-Tool Isolation:** Calls Gemini with **no tools** (`tools` omitted), `responseMimeType: "application/json"`, and an OpenAPI `responseSchema` matching our resume schema.
5. **Double Validation & Grounding Guard (`resumeAiParser.ts`):**
   - First, `structuredValidator.ts` parses JSON and validates it with `aiResumeExtractionPayloadSchema.strict()` (rejecting missing required fields, wrong types, invalid date strings, and unexpected extra keys).
   - Second, `normalizeAndVerifyAiPayload` cross-checks extracted qualifications, experience entries, emails, and URLs against `extractedRawText`. Ungrounded items (such as hallucinated degrees) are excluded and surfaced in `unsupportedWarnings`.
6. **Human Approval Gate:** The validated output is stored **only** in `resume.aiProposal` (`status: "Pending Review"`). The resume's `extractedRawText`, existing `structuredData`, `verificationStatus`, `isActiveApproved`, and `CandidateProfile` remain completely untouched until the user reviews, optionally edits, accepts, and explicitly approves the version.

---

## 3. Token Usage & Monitoring

When Gemini returns `usageMetadata`, CareerPilot AI records:
- `inputTokens` (`promptTokenCount`)
- `outputTokens` (`candidatesTokenCount`)
- `totalTokens` (`totalTokenCount`)

> **Important Note:** Token counts are provider-reported usage metrics for observability only. CareerPilot AI does **not** display estimated currency costs as exact provider billing charges.

---

## 4. How to Test

### Automated Routine Tests (Mocked — Free & Offline)
```bash
npm test
```
Routine tests use `MockAiProvider` and never make external API calls.

### Opt-In Live Gemini Verification
If you have configured a valid `GEMINI_API_KEY` in `backend/.env` and explicitly want to verify against Google's live Gemini API:
```powershell
$env:RUN_LIVE_GEMINI_TESTS="true"
$env:GEMINI_API_KEY="your-real-key"
npm --workspace=backend run test -- tests/geminiLive.optin.test.ts
```

---

## 5. Key Concepts Explained Simply

- **Provider Interface (`AiProvider`):** Like a universal power socket—your application talks to one interface (`generateContent`), and you can plug in Gemini today or another AI provider later without rewriting your controllers.
- **Structured Outputs (`responseSchema`):** Normally, an AI replies in free-form prose or markdown. `responseSchema` tells Gemini to constrain its token generation to valid JSON matching a strict blueprint.
- **Zod Double-Validation:** Even with `responseSchema`, an AI response can still be truncated, empty, or violate domain rules (like invalid date formats or extra fields). Zod checks the parsed JSON in TypeScript before any data is saved.
- **Human-in-the-Loop Proposal Gate:** AI writes to a temporary "proposal" field (`aiProposal`) instead of overwriting your verified resume or profile. You always inspect the diff, edit if needed, and approve manually.
- **Known Limitations:** Prompting and Zod schemas significantly reduce errors, but **no technique can 100% eliminate AI hallucinations**—which is why grounding warnings and mandatory human review remain essential.
