# Google Sheets Schema & Formatting — CareerPilot AI

- **Spreadsheet Name:** `CareerPilot AI — Personal Job Application Tracker`
- **Privacy:** Private by default (created under the user's OAuth token using `drive.file` + `spreadsheets`).
- **Tab Order:** 10 worksheets, with Column A on entity tabs reserved as the immutable internal ID (`Protected` warning/range).

---

## 1. Worksheet Definitions

### Worksheet 1: `All Jobs` (50 Columns: `A`–`AX`)

| Col | Header | Format / Rule | Editable by User? |
| :--- | :--- | :--- | :--- |
| `A` | Internal Job ID | Text (`JOB-...`), Protected | No |
| `B` | Date Discovered | Date (`YYYY-MM-DD`) | No |
| `C` | Company Name | Text, Sanitized | No |
| `D` | Company Website | `HYPERLINK` if valid `https://` | No |
| `E` | Company Careers Page | `HYPERLINK` if valid `https://` | No |
| `F` | Company LinkedIn URL | `HYPERLINK` if valid `https://` | No |
| `G` | Job Title | Text, Sanitized | No |
| `H` | External Job ID | Text | No |
| `I` | Job Source | Text | No |
| `J` | Job Location | Text | No |
| `K` | Work Mode | Text (`Remote`/`Hybrid`/`Onsite`/`Not Disclosed`) | No |
| `L` | Employment Type | Text | No |
| `M` | Minimum Salary | Number / Currency | No |
| `N` | Maximum Salary | Number / Currency | No |
| `O` | Salary Display | Text | No |
| `P` | Salary Currency | Text (e.g. `INR`, `USD`) | No |
| `Q` | Minimum Experience | Number (years) | No |
| `R` | Maximum Experience | Number (years) | No |
| `S` | Required Qualification | Text, Wrapped | No |
| `T` | Required Skills | Comma-separated, Wrapped | No |
| `U` | Preferred Skills | Comma-separated, Wrapped | No |
| `V` | Job Description | Wrapped (truncated preview + full in MongoDB) | No |
| `W` | Job Responsibilities | Wrapped | No |
| `X` | Job Posting Date | Date (`YYYY-MM-DD` or `Not Disclosed`) | No |
| `Y` | Application Deadline | Date (`YYYY-MM-DD` or `Not Disclosed`) | No |
| `Z` | Original Job URL | `HYPERLINK` if valid `https://` | No |
| `AA` | Direct Application URL | `HYPERLINK` if valid `https://` | No |
| `AB` | HR Name | Text | No |
| `AC` | HR Designation | Text | No |
| `AD` | Recruitment Email | Text | No |
| `AE` | Recruitment Phone Number | Text (blank if unavailable) | No |
| `AF` | Recruiter Profile URL | `HYPERLINK` if valid `https://` | No |
| `AG` | Contact Source URL | `HYPERLINK` if valid `https://` | No |
| `AH` | Contact Verification Status | Text | No |
| `AI` | Matched Skills | Text, Wrapped | No |
| `AJ` | Missing Skills | Text, Wrapped | No |
| `AK` | Job Matching Score | Integer `0–100` or `Unknown` (Conditional Color) | No |
| `AL` | Eligibility Concerns | Text, Wrapped | No |
| `AM` | Priority | Dropdown (`High`, `Medium`, `Low`) | Yes (2-way) |
| `AN` | Application Status | Dropdown (9 statuses, Conditional Color) | Yes (2-way*) |
| `AO` | Application Date | Date (`YYYY-MM-DD`) | Yes (2-way) |
| `AP` | Resume Version | Text | No |
| `AQ` | Email Status | Text | No |
| `AR` | WhatsApp Status | Text | No |
| `AS` | Follow-up Date | Date (`YYYY-MM-DD`) | Yes (2-way) |
| `AT` | Interview Status | Text | No |
| `AU` | Job Availability | Text (`Active`/`Closed`/`Expired`/`Needs Verification`) | No |
| `AV` | Last Verified At | DateTime (`YYYY-MM-DD HH:mm`) | No |
| `AW` | Last Updated At | DateTime (`YYYY-MM-DD HH:mm`) | No |
| `AX` | Notes | Text, Wrapped | Yes (2-way) |

*\*Setting `Application Status` to `Applied` from the sheet records a manual confirmation candidate in MongoDB without triggering any automated submission or communication.*

---

### Worksheet 2: `Company Research` (15 Columns: `A`–`O`)
`Company ID` | `Company Name` | `Official Website` | `Careers Page` | `LinkedIn Page` | `Industry` | `Company Size` | `Company Description` | `Office Location` | `Public Office Address` | `Relevant Openings` | `Research Source URL` | `Verification Status` | `Last Verified At` | `Notes` (editable)

### Worksheet 3: `Applied Jobs` (21 Columns: `A`–`U`)
`Application ID` | `Internal Job ID` | `Company Name` | `Job Title` | `Application Date` | `Application Source` | `Application URL` | `Salary Range` | `Location` | `Match Score` | `Resume Version` | `Cover Letter Status` | `Application Confirmation` | `Application Status` | `Recruiter Email` | `Recruiter Phone Number` | `Follow-up Date` (editable) | `Recruiter Response` (editable) | `Interview Status` | `Final Outcome` (editable) | `Notes` (editable)

### Worksheet 4: `HR and Recruiter Contacts` (18 Columns: `A`–`R`)
`Contact ID` | `Company Name` | `Recruiter Name` | `Designation` | `Official Recruitment Email` | `Public Recruitment Phone Number` | `Recruiter Profile URL` | `Associated Job ID` | `Job Title` | `Contact Source URL` | `Verification Status` | `Last Verified Date` | `Email Draft Status` | `WhatsApp Draft Status` | `Last Contacted Date` (editable) | `Response Status` (editable) | `Next Follow-up Date` (editable) | `Notes` (editable)

### Worksheet 5: `Email Drafts` (15 Columns: `A`–`O`)
`Draft Record ID` | `Internal Job ID` | `Company Name` | `Job Title` | `Recruiter Name` | `Recipient Email` | `Email Subject` | `Email Body` | `Resume Attachment Version` | `Gmail Draft ID` | `Draft Creation Date` | `Draft Status` | `Sent Status` (user-updated only, never auto-marked Sent on draft creation) | `Follow-up Date` (editable) | `Notes` (editable)

### Worksheet 6: `WhatsApp Drafts` (14 Columns: `A`–`N`)
`Message ID` | `Internal Job ID` | `Company Name` | `Job Title` | `Recruiter Name` | `Verified Recruitment Number` | `Generated Message` | `WhatsApp Click-to-Chat URL` | `Draft Creation Date` | `Message Status` | `Contacted Date` (editable) | `Response Status` (editable) | `Follow-up Date` (editable) | `Notes` (editable)

### Worksheet 7: `Interview Tracker` (18 Columns: `A`–`R`)
`Interview ID` | `Application ID` | `Company Name` | `Job Title` | `Interview Date` (editable) | `Interview Time` (editable) | `Interview Time Zone` (editable) | `Interview Mode` | `Interview Round` | `Interview Location` | `Meeting Link` | `Recruiter Name` | `Interview Status` | `Preparation Topics` | `Feedback` (editable) | `Next Round` (editable) | `Final Result` (editable) | `Notes` (editable)

### Worksheet 8: `Follow-up Tracker` (13 Columns: `A`–`M`)
`Follow-up ID` | `Application ID` | `Company Name` | `Job Title` | `Recruiter Name` | `Application Date` | `Last Contact Date` | `Next Follow-up Date` (editable) | `Follow-up Method` | `Follow-up Draft` | `Follow-up Status` | `Recruiter Response` (editable) | `Notes` (editable)

### Worksheet 9: `Agent Activity Logs` (17 Columns: `A`–`Q`)
`Execution ID` | `Date` | `Start Time` | `End Time` | `Agent Name` | `Platform` | `Task Name` | `Jobs Discovered` | `Jobs Analyzed` | `Applications Prepared` | `Applications Confirmed` | `Email Drafts Created` | `WhatsApp Drafts Created` | `Google Sheets Sync Status` | `Execution Status` | `Sanitized Error Summary` | `Notes`

### Worksheet 10: `Analytics Dashboard`
Calculated live from Worksheets 1–8 using standard Google Sheets formulas (`COUNTA`, `COUNTIF`, `COUNTIFS`, `IFERROR`, `QUERY`), organized into clean KPI cards, summary breakdown tables, and embedded charts via `spreadsheets.batchUpdate`:

- **Core KPIs:**
  - Total jobs discovered: `=COUNTA('All Jobs'!A2:A)`
  - Total eligible jobs: `=COUNTIFS('All Jobs'!A2:A, "<>", 'All Jobs'!AL2:AL, "None") + COUNTIFS('All Jobs'!A2:A, "<>", 'All Jobs'!AL2:AL, "")` (anchored on non-empty Column A so blank rows are never counted)
  - Strong matches (score >= 80): `=COUNTIF('All Jobs'!AK2:AK, ">=80")`
  - Pending applications (`Ready for Review`): `=COUNTIF('All Jobs'!AN2:AN, "Ready for Review")`
  - Applications submitted: `=COUNTA('Applied Jobs'!A2:A)`
  - Email drafts created: `=COUNTA('Email Drafts'!A2:A)`
  - WhatsApp drafts created: `=COUNTA('WhatsApp Drafts'!A2:A)`
  - Recruiter responses: `=COUNTIFS('Applied Jobs'!A2:A, "<>", 'Applied Jobs'!R2:R, "<>", 'Applied Jobs'!R2:R, "<>No Response", 'Applied Jobs'!R2:R, "<>Pending")`
  - Interviews scheduled: `=COUNTIF('Interview Tracker'!M2:M, "Scheduled")`
  - Rejections: `=COUNTIF('Applied Jobs'!N2:N, "Rejected")`
  - Offers received: `=COUNTIF('Applied Jobs'!N2:N, "Offer Received")`
  - Application-to-interview conversion rate: `=IFERROR(COUNTA('Interview Tracker'!A2:A)/COUNTA('Applied Jobs'!A2:A), 0)` (formatted `0.0%`)
  - Interview-to-offer conversion rate: `=IFERROR(COUNTIF('Applied Jobs'!N2:N, "Offer Received")/COUNTA('Interview Tracker'!A2:A), 0)` (formatted `0.0%`)
  - Pending follow-ups: `=COUNTIF('Follow-up Tracker'!K2:K, "Due") + COUNTIF('Follow-up Tracker'!K2:K, "Scheduled")`
- **Breakdown Tables & Charts (`addChart`):**
  - Applications by Source, Company, Location, and Role (`QUERY` / `COUNTIF` tables + Bar/Column charts)
  - Daily discovery activity, Weekly application activity, Monthly application activity (Time-series summary + Line/Column charts)

---

## 2. Visual Formatting & Protection Rules (`spreadsheets.batchUpdate`)

1. **Frozen Headers & Filters:** `frozenRowCount: 1` and `setBasicFilter` on row 1 for all entity tabs (`All Jobs` through `Agent Activity Logs`).
2. **Column Widths & Wrapping:** Explicit pixel widths (`updateDimensionProperties`) per column type (IDs ~130px, URLs ~180px, descriptions ~360px with `wrapStrategy: "WRAP"`).
3. **Alternating Row Colors:** `addBanding` (subtle slate header `#1E293B` with white bold text; alternating `#FFFFFF` / `#F8FAFC`).
4. **Dropdown Data Validation (`setDataValidation`):**
   - `Application Status`: `Discovered`, `Analyzed`, `Ready for Review`, `Applied`, `Interview Scheduled`, `Rejected`, `Offer Received`, `Follow-up Pending`, `Withdrawn`.
   - `Priority`: `High`, `Medium`, `Low`.
5. **Conditional Formatting (`addConditionalFormatRule`):**
   - **Application Status Colors:**
     - `Discovered` -> Gray (`#E2E8F0`)
     - `Analyzed` -> Blue (`#DBEAFE`)
     - `Ready for Review` -> Yellow (`#FEF3C7`)
     - `Applied` -> Green (`#DCFCE7`)
     - `Interview Scheduled` -> Purple (`#EDE9FE`)
     - `Rejected` -> Red (`#FEE2E2`)
     - `Offer Received` -> Dark Green (`#166534`, white text)
     - `Follow-up Pending` -> Orange (`#FFEDD5`)
     - `Withdrawn` -> Gray (`#CBD5E1`)
   - **Matching Score Colors (`All Jobs!AK2:AK`):**
     - `90–100` -> Dark Green (`#166534`, white text)
     - `80–89` -> Light Green (`#BBF7D0`)
     - `60–79` -> Yellow (`#FEF08A`)
     - `< 60` -> Red (`#FECACA`)
     - `Unknown` / blank -> Gray (`#E5E7EB`)
6. **Number & Date Formatting:** Consistent `yyyy-mm-dd` dates and `#,##0` / currency display formats.
7. **Protected System Ranges:** `addProtectedRange` (warningOnly=true for single owner so formulas/IDs warn before accidental edits) on Column A IDs and system-computed columns.
