# Database Design — CareerPilot AI (MongoDB & Mongoose)

MongoDB is the **single authoritative data store** for CareerPilot AI. All 18 required collections use Mongoose schemas backed by Zod validation at the API and agent boundaries.

---

## 1. Entity-Relationship Overview

```mermaid
erDiagram
    users ||--|| candidateProfiles : owns
    users ||--o{ resumes : uploads
    users ||--|| preferences : configures
    users ||--o{ integrations : authorizes
    users ||--o{ approvals : grants
    users ||--o{ auditLogs : generates

    companies ||--o{ jobs : posts
    companies ||--o{ recruiterContacts : employs

    jobs ||--o{ jobMatches : evaluated_by
    resumes ||--o{ jobMatches : matched_against

    jobs ||--o{ applications : receives
    resumes ||--o{ applications : submitted_with
    recruiterContacts ||--o{ communicationDrafts : addressed_to
    jobs ||--o{ communicationDrafts : references

    applications ||--o{ interviews : schedules
    applications ||--o{ followUps : tracks

    spreadsheetSyncRecords ||--o{ synchronizationJobs : queued_in
    agentRuns ||--o{ auditLogs : logs
```

---

## 2. Collection Specifications (All 18 Collections)

### 2.1 `users`
- **Purpose:** Single-user authentication & account settings.
- **Key Fields:** `_id`, `email` (unique), `passwordHash` (Argon2id/bcrypt), `fullName`, `role` (`owner`), `isActive`, `emergencyStopActive` (boolean), `lastLoginAt`, `createdAt`, `updatedAt`.
- **Indexes:** Unique index on `email`.

### 2.2 `candidateProfiles`
- **Purpose:** Verified canonical candidate facts used by matching, prep, and form filling.
- **Key Fields:** `_id`, `userId` (unique ref `users`), `fullName`, `email`, `mobileNumber`, `currentLocation`, `totalProfessionalExperienceYears`, `skills` (`frontend[]`, `backend[]`, `database[]`, `deployment[]`, `other[]`), `currentCtc` (`amount`, `currency`, `display`), `expectedCtc` (`amount`, `currency`, `display`), `noticePeriodDays`, `availabilityDate`, `portfolioUrl`, `linkedinUrl`, `githubUrl`, `workAuthorization`, `verifiedAt`, `updatedAt`.
- **Indexes:** Unique index on `userId`.

### 2.3 `resumes`
- **Purpose:** Versioned PDF resumes with local extracted text, AI-structured JSON, and user approval gate.
- **Key Fields:** `_id`, `userId`, `versionLabel` (e.g., `v1-fullstack-node`), `fileName`, `storagePath`, `fileSha256`, `fileSizeBytes`, `extractedRawText`, `structuredData` (`personalDetails`, `skillsByCategory`, `professionalExperience[]`, `projectsAndAchievements[]`, `qualificationsAndCertifications[]`, `links`), `verificationStatus` (`Pending Review` | `Approved` | `Archived`), `isActiveApproved` (boolean), `approvedAt`, `createdAt`, `updatedAt`.
- **Constraints:** Only one resume per `userId` may have `isActiveApproved: true` (partial unique index `{ userId: 1 }, { unique: true, partialFilterExpression: { isActiveApproved: true } }`).
- **Indexes:** `{ userId: 1, versionLabel: 1 }` (unique), `{ userId: 1, fileSha256: 1 }`.

### 2.4 `preferences`
- **Purpose:** Job search filters, matching weights, permission levels, and scheduler settings.
- **Key Fields:** `_id`, `userId` (unique), `preferredRoles[]`, `preferredIndustries[]`, `preferredLocations[]`, `workModes[]` (`Remote` | `Hybrid` | `Onsite`), `relocationWilling`, `employmentTypes[]`, `preferredCompanies[]`, `excludedCompanies[]`, `minimumMatchingScore` (default `65`), `maxJobsDaily` (default `25`), `matchingWeights` (`skills: 40`, `experience: 25`, `location: 15`, `role: 10`, `salary: 10` — validated sum = 100), `permissions` (booleans for the 8 permission levels, defaulting to Review Mode), `scheduleConfig` (discovery cron, sync cron, follow-up interval days, enabled sources).
- **Indexes:** Unique index on `userId`.

### 2.5 `jobs`
- **Purpose:** Normalized, deduplicated job opportunities.
- **Key Fields:** `_id`, `internalJobId` (stable unique string e.g. `JOB-2026-0001`), `companyId` (ref `companies`), `companyName`, `companyWebsite`, `companyCareersPage`, `companyLinkedinUrl`, `jobTitle`, `externalJobId`, `jobSource` (`Greenhouse` | `Lever` | `CareerPage` | `JobAlert` | `ManualImport` | `Naukri` | `LinkedIn` | `Instahyre` | `WorkIndia` | `GoogleJobs`), `jobDescription`, `jobResponsibilities[]`, `requiredSkills[]`, `preferredSkills[]`, `minExperienceYears`, `maxExperienceYears`, `requiredExperienceDisplay`, `requiredQualification`, `minSalary`, `maxSalary`, `salaryDisplay`, `salaryCurrency`, `jobLocation`, `workMode`, `employmentType`, `openingsCount`, `jobPostingDate`, `applicationDeadline`, `originalJobUrl`, `directApplicationUrl`, `recruiterContactId` (ref `recruiterContacts`), `dedupFingerprint`, `jobAvailability` (`Active` | `Closed` | `Expired` | `Needs Verification`), `priority` (`High` | `Medium` | `Low`), `applicationStatus` (enum matching Sheets colors), `dateDiscovered`, `lastVerifiedAt`, `notes`, `createdAt`, `updatedAt`.
- **Indexes:** Unique on `internalJobId`; partial unique on `originalJobUrl` (`{ originalJobUrl: 1 }, { unique: true, partialFilterExpression: { originalJobUrl: { $type: "string" } } }` — missing URLs are stored as `null`/`undefined` in MongoDB and rendered as `Not Available` at API/UI/Sheet serialization time so multiple manual imports without URLs never collide); unique on `dedupFingerprint`; compound `{ companyName: 1, jobTitle: 1, jobSource: 1 }`; `{ applicationStatus: 1, dateDiscovered: -1 }`.

### 2.6 `companies`
- **Purpose:** Researched company profiles from public authorized sources.
- **Key Fields:** `_id`, `internalCompanyId` (unique e.g. `CMP-0001`), `companyName`, `normalizedName` (unique), `officialWebsite`, `careersPage`, `linkedinPage`, `industry`, `companySize`, `briefDescription`, `officeLocation`, `publicOfficeAddress`, `relevantOpeningsCount`, `researchSourceUrl`, `verificationStatus` (`Verified` | `Needs Verification` | `Flagged`), `suspiciousFlags[]`, `lastVerifiedAt`, `notes`, `updatedAt`.
- **Indexes:** Unique on `internalCompanyId`, unique on `normalizedName`.

### 2.7 `recruiterContacts`
- **Purpose:** Verified public or user-supplied HR/recruiter contacts.
- **Key Fields:** `_id`, `internalContactId` (unique e.g. `HRC-0001`), `companyId` (ref `companies`), `companyName`, `associatedJobIds[]`, `recruiterName`, `designation`, `officialRecruitmentEmail`, `publicRecruitmentPhone` (blank/`Not Available` if unverified), `recruiterProfileUrl`, `contactSourceUrl`, `verificationStatus` (`Verified` | `User Supplied` | `Needs Verification` | `Flagged`), `suspiciousFlags[]`, `lastVerifiedAt`, `lastContactedAt`, `responseStatus`, `nextFollowUpDate`, `notes`.
- **Indexes:** Unique on `internalContactId`; partial unique on `{ companyId: 1, officialRecruitmentEmail: 1 }` where email is non-empty; partial unique on `{ companyId: 1, recruiterProfileUrl: 1 }` where URL is non-empty.

### 2.8 `jobMatches`
- **Purpose:** Explainable match analysis between a job and an approved resume.
- **Key Fields:** `_id`, `jobId` (ref `jobs`), `resumeId` (ref `resumes`), `overallScore` (0–100 or `null` if unknown), `classification` (`Strong Match` | `Moderate Match` | `Low Match` | `Needs More Information` | `Mandatory Requirement Not Met`), `scoreBreakdown` (`skills`, `experience`, `location`, `role`, `salary`), `matchedSkills[]`, `missingSkills[]`, `relevantProjects[]`, `mandatoryChecks[]`, `experienceGaps[]`, `salaryConcerns[]`, `profileStrengths[]`, `reasonsToApply[]`, `reasonsToSkip[]`, `disclaimer` ("Internal CareerPilot AI compatibility score, not an employer ATS score"), `evaluatedAt`.
- **Indexes:** Unique compound `{ jobId: 1, resumeId: 1 }`; `{ overallScore: -1 }`.

### 2.9 `applications`
- **Purpose:** Application lifecycle, prepared review packages, form-fill states, and confirmed submissions.
- **Key Fields:** `_id`, `internalApplicationId` (unique e.g. `APP-0001`), `jobId` (ref `jobs`), `resumeId` (ref `resumes`), `resumeVersionLabel`, `coverLetterText`, `coverLetterStatus`, `screeningAnswers[]` (`question`, `answer`, `status`: `Answered` | `Needs Clarification`), `unansweredQuestions[]`, `submissionMode` (`BrowserAssistant` | `ManualHandoff` | `OfficialATS`), `applicationConfirmation` (`Pending` | `Verified Receipt` | `User Confirmed`), `applicationStatus` (`Ready for Review` | `Applied` | `Interview Scheduled` | `Rejected` | `Offer Received` | `Follow-up Pending` | `Withdrawn`), `appliedAt`, `recruiterResponse`, `finalOutcome`, `notes`, `updatedAt`.
- **Indexes:** Unique on `internalApplicationId`; unique compound `{ jobId: 1, resumeId: 1 }` (prevents duplicate applications per job).

### 2.10 `communicationDrafts`
- **Purpose:** Gmail Drafts and WhatsApp click-to-chat drafts (never auto-sent).
- **Key Fields:** `_id`, `internalDraftId` (unique e.g. `EML-0001` / `WAD-0001`), `channel` (`gmail` | `whatsapp`), `jobId` (ref `jobs`), `applicationId` (ref `applications`), `recruiterContactId` (ref `recruiterContacts`), `recipientAddressOrPhone`, `subject` (gmail only), `bodyText`, `resumeVersionLabel`, `gmailDraftId` (gmail only), `whatsappClickToChatUrl` (whatsapp only), `draftStatus` (`Prepared` | `Created in Gmail` | `Ready to Open` | `Failed`), `sentStatus` (`Not Sent` | `User Marked Sent`), `contactedAt`, `responseStatus`, `followUpDate`, `notes`, `createdAt`, `updatedAt`.
- **Indexes:** Unique on `internalDraftId`; `{ channel: 1, jobId: 1 }`.

### 2.11 `interviews`
- **Purpose:** Interview rounds, schedules, prep topics, and outcomes.
- **Key Fields:** `_id`, `internalInterviewId` (unique e.g. `INT-0001`), `applicationId` (ref `applications`), `jobId` (ref `jobs`), `recruiterContactId` (ref `recruiterContacts`), `interviewDate`, `interviewTime`, `timeZone`, `interviewMode` (`Video` | `Phone` | `Onsite`), `interviewRound`, `locationOrAddress`, `meetingLink`, `interviewStatus` (`Scheduled` | `Completed` | `Rescheduled` | `Cancelled`), `preparationTopics[]`, `feedback`, `nextRound`, `finalResult`, `notes`, `updatedAt`.
- **Indexes:** Unique on `internalInterviewId`; `{ applicationId: 1, interviewDate: 1 }`.

### 2.12 `followUps`
- **Purpose:** Follow-up reminders and outreach drafts tied to applications.
- **Key Fields:** `_id`, `internalFollowUpId` (unique e.g. `FUP-0001`), `applicationId` (ref `applications`), `jobId` (ref `jobs`), `recruiterContactId` (ref `recruiterContacts`), `lastContactDate`, `nextFollowUpDate`, `followUpMethod` (`Email` | `WhatsApp` | `Portal`), `followUpDraft`, `followUpStatus` (`Scheduled` | `Due` | `Draft Ready` | `Completed` | `Stopped`), `stopReason` (e.g. `Application Rejected` / `Withdrawn`), `recruiterResponse`, `notes`, `updatedAt`.
- **Indexes:** Unique on `internalFollowUpId`; `{ followUpStatus: 1, nextFollowUpDate: 1 }`.

### 2.13 `integrations`
- **Purpose:** Encrypted OAuth credentials, Google Spreadsheet metadata, and Playwright platform permission configs.
- **Key Fields:** `_id`, `userId` (ref `users`), `provider` (`google` | `browser_naukri` | `browser_linkedin` | `browser_instahyre` | `browser_workindia` | `browser_mock` | `browser_ats`), `status` (`Connected` | `Disconnected` | `Expired` | `Paused`), `encryptedTokens` (`ciphertext`, `iv`, `authTag` — AES-256-GCM; **never logged or sent to AI**), `scopes[]`, `tokenExpiryAt`, `spreadsheetConfig` (`spreadsheetId`, `spreadsheetUrl`, `spreadsheetTitle`, `connectedAt`), `browserConfig` (`profilePath`, `allowedDomains[]`, `permittedActions[]`, `lastVerifiedAt`), `updatedAt`.
- **Indexes:** Unique compound `{ userId: 1, provider: 1 }`.

### 2.14 `spreadsheetSyncRecords`
- **Purpose:** Maps stable MongoDB internal IDs to Google Sheets worksheet rows & field-level hashes for conflict detection.
- **Key Fields:** `_id`, `spreadsheetId`, `worksheetName`, `entityType` (`job` | `company` | `application` | `contact` | `emailDraft` | `whatsappDraft` | `interview` | `followUp` | `agentRun`), `entityInternalId` (stable ID e.g. `JOB-2026-0001`), `lastKnownRowNumber` (hint only, re-verified by column A ID before updates), `lastPushedHash`, `lastPulledEditableValues`, `syncStatus` (`Synced` | `Pending` | `Conflict` | `Failed`), `lastSyncedAt`, `lastError`.
- **Indexes:** Unique compound `{ spreadsheetId: 1, worksheetName: 1, entityInternalId: 1 }`.

### 2.15 `synchronizationJobs`
- **Purpose:** Persistent retry queue for Google Sheets batch synchronization.
- **Key Fields:** `_id`, `jobType` (`PushEntities` | `PullEditableFields` | `FormatSheet` | `RebuildAnalytics`), `payload` (entity IDs / batch references), `status` (`Pending` | `Processing` | `Completed` | `Failed` | `DeadLetter`), `attemptCount`, `maxAttempts` (default `5`), `nextRetryAt`, `lastError`, `createdAt`, `completedAt`.
- **Indexes:** `{ status: 1, nextRetryAt: 1 }`.

### 2.16 `agentRuns`
- **Purpose:** Execution history and metrics for Orchestrator runs & scheduled tasks.
- **Key Fields:** `_id`, `executionId` (unique e.g. `RUN-20260401-001`), `agentName`, `platform`, `taskName`, `triggerType` (`Manual` | `Scheduled`), `startTime`, `endTime`, `metrics` (`jobsDiscovered`, `jobsAnalyzed`, `applicationsPrepared`, `applicationsConfirmed`, `emailDraftsCreated`, `whatsappDraftsCreated`), `sheetsSyncStatus`, `executionStatus` (`Running` | `Paused` | `Completed` | `Failed` | `Aborted`), `sanitizedErrorSummary`, `notes`.
- **Indexes:** Unique on `executionId`; `{ startTime: -1 }`.

### 2.17 `approvals`
- **Purpose:** Explicit user approval records for submissions, browser handoffs, and sensitive actions.
- **Key Fields:** `_id`, `userId`, `actionType` (`SubmitApplication` | `UploadResume` | `CreateSpreadsheet` | `BrowserManualLogin` | `ResolveSyncConflict`), `targetEntityType`, `targetEntityId`, `status` (`Pending` | `Approved` | `Rejected` | `Expired`), `requestedAt`, `decidedAt`, `decisionNotes`, `expiresAt`.
- **Indexes:** `{ status: 1, requestedAt: -1 }`.

### 2.18 `auditLogs`
- **Purpose:** Immutable security and action audit trail (secrets/tokens/passwords strictly redacted).
- **Key Fields:** `_id`, `timestamp`, `actor` (`User` | `Orchestrator` | `Scheduler` | `System`), `action`, `resourceType`, `resourceId`, `outcome` (`Allowed` | `Blocked` | `Success` | `Error`), `metadata` (sanitized summary), `ipAddress`.
- **Retention Rule:** Indexed with TTL or archival policy (default 365 days retention for `auditLogs` and 180 days for completed `synchronizationJobs`; core job/application/resume records are retained until explicitly deleted by the user).
- **Indexes:** `{ timestamp: -1 }`, `{ action: 1, outcome: 1 }`.
