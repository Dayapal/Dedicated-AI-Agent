# AI Tool Registry & Function Calling — CareerPilot AI (Phase 3)

Phase 3 introduces a controlled, permission-gated **AI Tool Registry** (`backend/src/integrations/ai/tools/toolRegistry.ts`) as the foundation for future agent orchestration.

---

## 1. Why a Controlled Tool Registry?

In agentic systems, giving an LLM direct database access or shell execution is dangerous. Instead, **Function Calling** works like a restaurant menu:
1. The backend hands Gemini a strict list of approved tool declarations (name, description, and JSON parameter schema).
2. If Gemini needs information, it returns a structured `functionCall` request (`{ name, args }`) instead of executing code itself.
3. The backend (`AiToolRegistry.executeToolCall`) validates the tool name, checks backend permissions, validates `args` with Zod, executes the TypeScript handler, validates the output with Zod, logs sanitized audit metadata, and returns the result (`functionResponse`) to Gemini.

---

## 2. Anatomy of a Registered Tool

Every tool registered in `AiToolRegistry` must define:
- `name`: Unique registered identifier.
- `description`: Clear purpose shown to the model.
- `inputSchema` & `outputSchema`: Strict **Zod** schemas checked at runtime.
- `parametersJsonSchema`: JSON Schema passed to `@google/genai` `FunctionDeclaration`.
- `permissionRequirement`: Key from `preferences.permissions` (e.g. `readAnalyze`).
- `errorHandlingStrategy`: `fail_closed` or `return_structured_error`.
- `auditMetadata`: `{ readOnly, category, targetPhase, status }`.
- `execute(args, context)`: Server-side TypeScript handler.

---

## 3. Registered Tool Catalog (Phase 3)

| Tool Name | Status | Phase | Read-Only | Permission Required |
| :--- | :--- | :--- | :--- | :--- |
| `getCandidateProfile` | **Active** | 3 | Yes | `readAnalyze` |
| `getApprovedResume` | **Active** | 3 | Yes | `readAnalyze` |
| `searchJobs` | Planned | 4 | Yes | `readAnalyze` |
| `syncGoogleSheets` | Planned | 5 | No | `syncSheets` |
| `analyzeJob` | Planned | 7 | Yes | `readAnalyze` |
| `prepareApplication` | Planned | 9 | No | `prepareApplication` |
| `createEmailDraft` | Planned | 11 | No | `createGmailDraft` |
| `prepareWhatsAppDraft` | Planned | 12 | No | `createWhatsappDraft` |

### Security Guarantees
- Only `status: "active"` tools are exposed to Gemini in `toGeminiFunctionDeclarations()`.
- Any call to an unregistered tool (`UNKNOWN_AI_TOOL`), a planned future-phase tool (`TOOL_NOT_ACTIVE`), or a disabled permission (`TOOL_PERMISSION_DENIED`) is rejected with `403`.
- Invalid or unexpected tool arguments are rejected with `400 INVALID_TOOL_ARGUMENTS` before `execute()` ever runs.
- `getApprovedResume` only reads `isActiveApproved: true` resumes and strips internal file paths (`storagePath`) before returning data to the model.
