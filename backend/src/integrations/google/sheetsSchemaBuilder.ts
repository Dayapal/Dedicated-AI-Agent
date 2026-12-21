import type { sheets_v4 } from "googleapis";

export const TRACKER_SPREADSHEET_TITLE = "CareerPilot AI — Personal Job Application Tracker";

export const ALL_JOBS_HEADERS = [
  "Internal Job ID",
  "Date Discovered",
  "Company Name",
  "Company Website",
  "Company Careers Page",
  "Company LinkedIn URL",
  "Job Title",
  "External Job ID",
  "Job Source",
  "Job Location",
  "Work Mode",
  "Employment Type",
  "Minimum Salary",
  "Maximum Salary",
  "Salary Display",
  "Salary Currency",
  "Minimum Experience",
  "Maximum Experience",
  "Required Qualification",
  "Required Skills",
  "Preferred Skills",
  "Job Description",
  "Job Responsibilities",
  "Job Posting Date",
  "Application Deadline",
  "Original Job URL",
  "Direct Application URL",
  "HR Name",
  "HR Designation",
  "Recruitment Email",
  "Recruitment Phone Number",
  "Recruiter Profile URL",
  "Contact Source URL",
  "Contact Verification Status",
  "Matched Skills",
  "Missing Skills",
  "Job Matching Score",
  "Eligibility Concerns",
  "Priority",
  "Application Status",
  "Application Date",
  "Resume Version",
  "Email Status",
  "WhatsApp Status",
  "Follow-up Date",
  "Interview Status",
  "Job Availability",
  "Last Verified At",
  "Last Updated At",
  "Notes",
] as const;

export interface WorksheetSpec {
  title: string;
  headers: readonly string[];
  hasEntityFilter: boolean;
}

export const WORKSHEET_SPECS: readonly WorksheetSpec[] = [
  {
    title: "All Jobs",
    headers: ALL_JOBS_HEADERS,
    hasEntityFilter: true,
  },
  {
    title: "Company Research",
    headers: [
      "Company ID",
      "Company Name",
      "Official Website",
      "Careers Page",
      "LinkedIn Page",
      "Industry",
      "Company Size",
      "Company Description",
      "Office Location",
      "Public Office Address",
      "Relevant Openings",
      "Research Source URL",
      "Verification Status",
      "Last Verified At",
      "Notes",
    ],
    hasEntityFilter: true,
  },
  {
    title: "Applied Jobs",
    headers: [
      "Application ID",
      "Internal Job ID",
      "Company Name",
      "Job Title",
      "Application Date",
      "Application Source",
      "Application URL",
      "Salary Range",
      "Location",
      "Match Score",
      "Resume Version",
      "Cover Letter Status",
      "Application Confirmation",
      "Application Status",
      "Recruiter Email",
      "Recruiter Phone Number",
      "Follow-up Date",
      "Recruiter Response",
      "Interview Status",
      "Final Outcome",
      "Notes",
    ],
    hasEntityFilter: true,
  },
  {
    title: "HR and Recruiter Contacts",
    headers: [
      "Contact ID",
      "Company Name",
      "Recruiter Name",
      "Designation",
      "Official Recruitment Email",
      "Public Recruitment Phone Number",
      "Recruiter Profile URL",
      "Associated Job ID",
      "Job Title",
      "Contact Source URL",
      "Verification Status",
      "Last Verified Date",
      "Email Draft Status",
      "WhatsApp Draft Status",
      "Last Contacted Date",
      "Response Status",
      "Next Follow-up Date",
      "Notes",
    ],
    hasEntityFilter: true,
  },
  {
    title: "Email Drafts",
    headers: [
      "Draft Record ID",
      "Internal Job ID",
      "Company Name",
      "Job Title",
      "Recruiter Name",
      "Recipient Email",
      "Email Subject",
      "Email Body",
      "Resume Attachment Version",
      "Gmail Draft ID",
      "Draft Creation Date",
      "Draft Status",
      "Sent Status",
      "Follow-up Date",
      "Notes",
    ],
    hasEntityFilter: true,
  },
  {
    title: "WhatsApp Drafts",
    headers: [
      "Message ID",
      "Internal Job ID",
      "Company Name",
      "Job Title",
      "Recruiter Name",
      "Verified Recruitment Number",
      "Generated Message",
      "WhatsApp Click-to-Chat URL",
      "Draft Creation Date",
      "Message Status",
      "Contacted Date",
      "Response Status",
      "Follow-up Date",
      "Notes",
    ],
    hasEntityFilter: true,
  },
  {
    title: "Interview Tracker",
    headers: [
      "Interview ID",
      "Application ID",
      "Company Name",
      "Job Title",
      "Interview Date",
      "Interview Time",
      "Interview Time Zone",
      "Interview Mode",
      "Interview Round",
      "Interview Location",
      "Meeting Link",
      "Recruiter Name",
      "Interview Status",
      "Preparation Topics",
      "Feedback",
      "Next Round",
      "Final Result",
      "Notes",
    ],
    hasEntityFilter: true,
  },
  {
    title: "Follow-up Tracker",
    headers: [
      "Follow-up ID",
      "Application ID",
      "Company Name",
      "Job Title",
      "Recruiter Name",
      "Application Date",
      "Last Contact Date",
      "Next Follow-up Date",
      "Follow-up Method",
      "Follow-up Draft",
      "Follow-up Status",
      "Recruiter Response",
      "Notes",
    ],
    hasEntityFilter: true,
  },
  {
    title: "Agent Activity Logs",
    headers: [
      "Execution ID",
      "Date",
      "Start Time",
      "End Time",
      "Agent Name",
      "Platform",
      "Task Name",
      "Jobs Discovered",
      "Jobs Analyzed",
      "Applications Prepared",
      "Applications Confirmed",
      "Email Drafts Created",
      "WhatsApp Drafts Created",
      "Google Sheets Sync Status",
      "Execution Status",
      "Sanitized Error Summary",
      "Notes",
    ],
    hasEntityFilter: true,
  },
  {
    title: "Analytics Dashboard",
    headers: ["KPI Metric", "Value", "Formula Notes"],
    hasEntityFilter: false,
  },
] as const;

export const ANALYTICS_DASHBOARD_ROWS: string[][] = [
  ["KPI Metric", "Value", "Formula Notes"],
  ["Total Jobs Discovered", "=COUNTA('All Jobs'!A2:A)", "Anchored on non-empty Column A IDs"],
  [
    "Total Eligible Jobs",
    "=COUNTIFS('All Jobs'!A2:A, \"<>\", 'All Jobs'!AL2:AL, \"None\") + COUNTIFS('All Jobs'!A2:A, \"<>\", 'All Jobs'!AL2:AL, \"\")",
    "Eligible jobs with no eligibility concerns",
  ],
  ["Strong Matches (Score >= 80)", "=COUNTIF('All Jobs'!AK2:AK, \">=80\")", "Internal score >= 80"],
  [
    "Pending Applications (Ready for Review)",
    "=COUNTIF('All Jobs'!AN2:AN, \"Ready for Review\")",
    "Review Mode queue",
  ],
  ["Applications Submitted", "=COUNTA('Applied Jobs'!A2:A)", "Confirmed submissions"],
  ["Email Drafts Created", "=COUNTA('Email Drafts'!A2:A)", "Gmail drafts via gmail.compose"],
  ["WhatsApp Drafts Created", "=COUNTA('WhatsApp Drafts'!A2:A)", "wa.me click-to-chat drafts"],
  [
    "Interviews Scheduled",
    "=COUNTIF('Interview Tracker'!M2:M, \"Scheduled\")",
    "Active scheduled interviews",
  ],
  ["Rejections", "=COUNTIF('Applied Jobs'!N2:N, \"Rejected\")", "Confirmed rejections"],
  ["Offers Received", "=COUNTIF('Applied Jobs'!N2:N, \"Offer Received\")", "Offers received"],
  [
    "Application-to-Interview Conversion",
    "=IFERROR(COUNTA('Interview Tracker'!A2:A)/COUNTA('Applied Jobs'!A2:A), 0)",
    "Formatted as percentage",
  ],
  [
    "Interview-to-Offer Conversion",
    "=IFERROR(COUNTIF('Applied Jobs'!N2:N, \"Offer Received\")/COUNTA('Interview Tracker'!A2:A), 0)",
    "Formatted as percentage",
  ],
  [
    "Pending Follow-ups",
    "=COUNTIF('Follow-up Tracker'!K2:K, \"Due\") + COUNTIF('Follow-up Tracker'!K2:K, \"Scheduled\")",
    "Due or scheduled follow-ups",
  ],
];

function hexToRgb(hex: string): sheets_v4.Schema$Color {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  return {
    red: ((num >> 16) & 255) / 255,
    green: ((num >> 8) & 255) / 255,
    blue: (num & 255) / 255,
  };
}

export function buildCreateSpreadsheetRequestBody(): sheets_v4.Schema$Spreadsheet {
  return {
    properties: {
      title: TRACKER_SPREADSHEET_TITLE,
    },
    sheets: WORKSHEET_SPECS.map((spec, index) => ({
      properties: {
        sheetId: index + 1,
        title: spec.title,
        index,
        gridProperties: {
          rowCount: 1000,
          columnCount: Math.max(spec.headers.length, 3),
          frozenRowCount: 1,
        },
      },
    })),
  };
}

export function buildHeaderAndAnalyticsValuesData(): sheets_v4.Schema$ValueRange[] {
  const ranges: sheets_v4.Schema$ValueRange[] = WORKSHEET_SPECS.filter(
    (spec) => spec.title !== "Analytics Dashboard",
  ).map((spec) => ({
    range: `'${spec.title}'!A1`,
    values: [[...spec.headers]],
  }));

  ranges.push({
    range: "'Analytics Dashboard'!A1:C14",
    values: ANALYTICS_DASHBOARD_ROWS,
  });

  return ranges;
}

const APPLICATION_STATUS_COLORS: Array<{ status: string; bg: string; whiteText?: boolean }> = [
  { status: "Discovered", bg: "#E2E8F0" },
  { status: "Analyzed", bg: "#DBEAFE" },
  { status: "Ready for Review", bg: "#FEF3C7" },
  { status: "Applied", bg: "#DCFCE7" },
  { status: "Interview Scheduled", bg: "#EDE9FE" },
  { status: "Rejected", bg: "#FEE2E2" },
  { status: "Offer Received", bg: "#166534", whiteText: true },
  { status: "Follow-up Pending", bg: "#FFEDD5" },
  { status: "Withdrawn", bg: "#CBD5E1" },
];

export function buildFormatSpreadsheetRequests(
  sheetIdByTitle: Record<string, number>,
): sheets_v4.Schema$Request[] {
  const requests: sheets_v4.Schema$Request[] = [];

  for (const spec of WORKSHEET_SPECS) {
    const sheetId = sheetIdByTitle[spec.title];
    if (sheetId === undefined) continue;

    const colCount = spec.headers.length;

    // Header row styling
    requests.push({
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: 0,
          endRowIndex: 1,
          startColumnIndex: 0,
          endColumnIndex: colCount,
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: hexToRgb("#1E293B"),
            textFormat: { foregroundColor: hexToRgb("#FFFFFF"), bold: true },
            wrapStrategy: "WRAP",
          },
        },
        fields: "userEnteredFormat(backgroundColor,textFormat,wrapStrategy)",
      },
    });

    // Freeze row 1
    requests.push({
      updateSheetProperties: {
        properties: { sheetId, gridProperties: { frozenRowCount: 1 } },
        fields: "gridProperties.frozenRowCount",
      },
    });

    // Banding
    requests.push({
      addBanding: {
        bandedRange: {
          range: {
            sheetId,
            startRowIndex: 0,
            endRowIndex: 1000,
            startColumnIndex: 0,
            endColumnIndex: colCount,
          },
          rowProperties: {
            headerColor: hexToRgb("#1E293B"),
            firstBandColor: hexToRgb("#FFFFFF"),
            secondBandColor: hexToRgb("#F8FAFC"),
          },
        },
      },
    });

    // Column widths + wrap
    requests.push({
      updateDimensionProperties: {
        range: { sheetId, dimension: "COLUMNS", startIndex: 0, endIndex: colCount },
        properties: { pixelSize: 165 },
        fields: "pixelSize",
      },
    });

    if (spec.hasEntityFilter) {
      requests.push({
        setBasicFilter: {
          filter: {
            range: {
              sheetId,
              startRowIndex: 0,
              endRowIndex: 1000,
              startColumnIndex: 0,
              endColumnIndex: colCount,
            },
          },
        },
      });

      // Warning-only protection on Column A IDs
      requests.push({
        addProtectedRange: {
          protectedRange: {
            range: {
              sheetId,
              startRowIndex: 0,
              endRowIndex: 1000,
              startColumnIndex: 0,
              endColumnIndex: 1,
            },
            description: "Immutable CareerPilot AI Internal ID",
            warningOnly: true,
          },
        },
      });
    }
  }

  const allJobsId = sheetIdByTitle["All Jobs"];
  if (allJobsId !== undefined) {
    // Priority dropdown (Col AM = index 38)
    requests.push({
      setDataValidation: {
        range: {
          sheetId: allJobsId,
          startRowIndex: 1,
          endRowIndex: 1000,
          startColumnIndex: 38,
          endColumnIndex: 39,
        },
        rule: {
          condition: {
            type: "ONE_OF_LIST",
            values: [
              { userEnteredValue: "High" },
              { userEnteredValue: "Medium" },
              { userEnteredValue: "Low" },
            ],
          },
          showCustomUi: true,
          strict: true,
        },
      },
    });

    // Application Status dropdown (Col AN = index 39)
    requests.push({
      setDataValidation: {
        range: {
          sheetId: allJobsId,
          startRowIndex: 1,
          endRowIndex: 1000,
          startColumnIndex: 39,
          endColumnIndex: 40,
        },
        rule: {
          condition: {
            type: "ONE_OF_LIST",
            values: APPLICATION_STATUS_COLORS.map((s) => ({ userEnteredValue: s.status })),
          },
          showCustomUi: true,
          strict: true,
        },
      },
    });

    // Conditional formatting for Application Status (Col AN)
    for (const item of APPLICATION_STATUS_COLORS) {
      requests.push({
        addConditionalFormatRule: {
          index: 0,
          rule: {
            ranges: [
              {
                sheetId: allJobsId,
                startRowIndex: 1,
                endRowIndex: 1000,
                startColumnIndex: 39,
                endColumnIndex: 40,
              },
            ],
            booleanRule: {
              condition: {
                type: "TEXT_EQ",
                values: [{ userEnteredValue: item.status }],
              },
              format: {
                backgroundColor: hexToRgb(item.bg),
                ...(item.whiteText
                  ? { textFormat: { foregroundColor: hexToRgb("#FFFFFF"), bold: true } }
                  : {}),
              },
            },
          },
        },
      });
    }

    // Conditional formatting for Match Score (Col AK = index 36)
    const scoreRange = {
      sheetId: allJobsId,
      startRowIndex: 1,
      endRowIndex: 1000,
      startColumnIndex: 36,
      endColumnIndex: 37,
    };
    requests.push(
      {
        addConditionalFormatRule: {
          index: 0,
          rule: {
            ranges: [scoreRange],
            booleanRule: {
              condition: { type: "NUMBER_GREATER_THAN_EQ", values: [{ userEnteredValue: "90" }] },
              format: {
                backgroundColor: hexToRgb("#166534"),
                textFormat: { foregroundColor: hexToRgb("#FFFFFF"), bold: true },
              },
            },
          },
        },
      },
      {
        addConditionalFormatRule: {
          index: 1,
          rule: {
            ranges: [scoreRange],
            booleanRule: {
              condition: {
                type: "NUMBER_BETWEEN",
                values: [{ userEnteredValue: "80" }, { userEnteredValue: "89" }],
              },
              format: { backgroundColor: hexToRgb("#BBF7D0") },
            },
          },
        },
      },
      {
        addConditionalFormatRule: {
          index: 2,
          rule: {
            ranges: [scoreRange],
            booleanRule: {
              condition: {
                type: "NUMBER_BETWEEN",
                values: [{ userEnteredValue: "60" }, { userEnteredValue: "79" }],
              },
              format: { backgroundColor: hexToRgb("#FEF08A") },
            },
          },
        },
      },
      {
        addConditionalFormatRule: {
          index: 3,
          rule: {
            ranges: [scoreRange],
            booleanRule: {
              condition: { type: "NUMBER_LESS", values: [{ userEnteredValue: "60" }] },
              format: { backgroundColor: hexToRgb("#FECACA") },
            },
          },
        },
      },
    );
  }

  return requests;
}
