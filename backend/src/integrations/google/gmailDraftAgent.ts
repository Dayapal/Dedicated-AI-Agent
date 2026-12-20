import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Types } from "mongoose";
import {
  type CommunicationDraftDto,
  type GenerateGmailDraftInput,
  type UpdateDraftStatusInput,
} from "@careerpilot/shared";
import { findOwnedJobByIdOrInternal } from "../../agents/matching/jobMatchingAgent.js";
import { ApplicationModel } from "../../models/Application.js";
import { recordAuditLog } from "../../models/AuditLog.js";
import { CandidateProfileModel } from "../../models/CandidateProfile.js";
import {
  CommunicationDraftModel,
  generateNextInternalDraftId,
  type CommunicationDraftDocument,
} from "../../models/CommunicationDraft.js";
import { IntegrationModel } from "../../models/Integration.js";
import { RecruiterContactModel } from "../../models/RecruiterContact.js";
import { ResumeModel } from "../../models/Resume.js";
import { AppError } from "../../utils/AppError.js";
import { getAuthorizedGoogleOAuthClient } from "./googleOAuthService.js";

export interface GmailClientAdapter {
  createDraft: (rawBase64Url: string) => Promise<{ id: string | null }>;
}

export type GmailAdapterFactory = (userId: Types.ObjectId) => Promise<GmailClientAdapter>;

function isInvalidGrantOr401(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  const status =
    typeof err === "object" && err !== null && "status" in err
      ? (err as { status?: unknown }).status
      : typeof err === "object" && err !== null && "code" in err
        ? (err as { code?: unknown }).code
        : undefined;
  return (
    status === 401 ||
    msg.includes("invalid_grant") ||
    msg.includes("invalid_credentials") ||
    msg.includes("unauthorized")
  );
}

async function defaultGmailAdapterFactory(userId: Types.ObjectId): Promise<GmailClientAdapter> {
  const { client, integration } = await getAuthorizedGoogleOAuthClient(userId);
  const hasComposeScope = (integration.scopes ?? []).some((s) =>
    s.includes("https://www.googleapis.com/auth/gmail.compose"),
  );
  if (!hasComposeScope) {
    throw new AppError(
      403,
      "MISSING_GMAIL_COMPOSE_SCOPE",
      "Connected Google account does not include the gmail.compose scope. Reconnect Google OAuth.",
    );
  }

  const { google } = await import("googleapis");
  const gmail = google.gmail({ version: "v1", auth: client });

  return {
    createDraft: async (rawBase64Url: string) => {
      try {
        const res = await gmail.users.drafts.create({
          userId: "me",
          requestBody: {
            message: {
              raw: rawBase64Url,
            },
          },
        });
        return { id: res.data.id ?? null };
      } catch (err) {
        if (isInvalidGrantOr401(err)) {
          await IntegrationModel.updateOne(
            { userId, provider: "google" },
            {
              $set: {
                status: "Expired",
                lastError: "Gmail OAuth authorization expired or was revoked. Please reconnect.",
              },
            },
          );
          throw new AppError(
            401,
            "GOOGLE_AUTH_EXPIRED",
            "Google OAuth session expired during Gmail draft creation. Please reconnect.",
          );
        }
        throw err;
      }
    },
  };
}

let gmailAdapterFactory: GmailAdapterFactory = defaultGmailAdapterFactory;

export function setGmailAdapterFactoryForTests(factory: GmailAdapterFactory | null): void {
  gmailAdapterFactory = factory ?? defaultGmailAdapterFactory;
}

function stripHeaderCrLf(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function wrapBase64(b64: string): string {
  return b64.match(/.{1,76}/g)?.join("\r\n") ?? b64;
}

function encodeRfc2047Subject(subject: string): string {
  const safe = stripHeaderCrLf(subject);
  if (/^[\x20-\x7E]*$/.test(safe)) {
    return safe;
  }
  const b64 = Buffer.from(safe, "utf8").toString("base64");
  return `=?UTF-8?B?${b64}?=`;
}

export function buildGmailMimeRawMessage(options: {
  to: string;
  subject: string;
  bodyText: string;
  attachment?: {
    filename: string;
    contentType: string;
    bytes: Buffer;
  } | null;
}): string {
  const safeTo = stripHeaderCrLf(options.to);
  const encodedSubject = encodeRfc2047Subject(options.subject);
  const bodyB64 = wrapBase64(Buffer.from(options.bodyText, "utf8").toString("base64"));

  if (!options.attachment) {
    const rawMime = [
      `To: ${safeTo}`,
      `Subject: ${encodedSubject}`,
      "MIME-Version: 1.0",
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      bodyB64,
    ].join("\r\n");
    return Buffer.from(rawMime, "utf8").toString("base64url");
  }

  const boundary = `cp_${crypto.randomBytes(12).toString("hex")}`;
  const safeFile = stripHeaderCrLf(path.basename(options.attachment.filename)).replace(/"/g, "");
  const fileB64 = wrapBase64(options.attachment.bytes.toString("base64"));

  const parts = [
    `To: ${safeTo}`,
    `Subject: ${encodedSubject}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    bodyB64,
    "",
    `--${boundary}`,
    `Content-Type: ${options.attachment.contentType}; name="${safeFile}"`,
    "Content-Transfer-Encoding: base64",
    `Content-Disposition: attachment; filename="${safeFile}"`,
    "",
    fileB64,
    `--${boundary}--`,
  ].join("\r\n");

  return Buffer.from(parts, "utf8").toString("base64url");
}

export function toCommunicationDraftDto(doc: CommunicationDraftDocument): CommunicationDraftDto {
  return {
    _id: String(doc._id),
    internalDraftId: doc.internalDraftId,
    channel: doc.channel,
    jobId: String(doc.jobId),
    internalJobId: doc.internalJobId,
    companyName: doc.companyName,
    jobTitle: doc.jobTitle,
    applicationId: doc.applicationId ? String(doc.applicationId) : null,
    recruiterContactId: doc.recruiterContactId ? String(doc.recruiterContactId) : null,
    recruiterName: doc.recruiterName,
    recipientAddressOrPhone: doc.recipientAddressOrPhone,
    subject: doc.subject,
    bodyText: doc.bodyText,
    resumeVersionLabel: doc.resumeVersionLabel,
    resumeAttached: doc.resumeAttached,
    gmailDraftId: doc.gmailDraftId ?? null,
    whatsappClickToChatUrl: doc.whatsappClickToChatUrl ?? null,
    draftStatus: doc.draftStatus,
    sentStatus: doc.sentStatus,
    contactedAt: doc.contactedAt ? doc.contactedAt.toISOString() : null,
    responseStatus: doc.responseStatus,
    followUpDate: doc.followUpDate ? doc.followUpDate.toISOString() : null,
    notes: doc.notes,
    lastError: doc.lastError ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export async function generateGmailDraftForJob(
  userId: Types.ObjectId,
  jobIdOrInternal: string,
  input: GenerateGmailDraftInput,
): Promise<CommunicationDraftDto> {
  const job = await findOwnedJobByIdOrInternal(userId, jobIdOrInternal);

  const [resume, profile, application, linkedContactByRef, linkedContactByJob] = await Promise.all([
    ResumeModel.findOne({ userId, isActiveApproved: true, verificationStatus: "Approved" }),
    CandidateProfileModel.findOne({ userId }),
    ApplicationModel.findOne({
      userId,
      jobId: job._id,
      applicationStatus: { $ne: "Withdrawn" },
    }),
    input.recruiterContactId
      ? RecruiterContactModel.findOne({ _id: input.recruiterContactId, userId })
      : job.recruiterContactId
        ? RecruiterContactModel.findOne({ _id: job.recruiterContactId, userId })
        : null,
    RecruiterContactModel.findOne({
      userId,
      associatedJobIds: { $in: [job.internalJobId, String(job._id)] },
    }),
  ]);

  if (!resume) {
    throw new AppError(
      400,
      "NO_ACTIVE_APPROVED_RESUME",
      "An active, approved resume is required before generating an email draft.",
    );
  }

  const contact = linkedContactByRef ?? linkedContactByJob;
  const candidateEmail =
    input.recipientEmail?.trim() || contact?.officialRecruitmentEmail?.trim() || "";

  if (
    !candidateEmail ||
    /^(not available|not disclosed|needs verification)$/i.test(candidateEmail)
  ) {
    throw new AppError(
      400,
      "MISSING_RECIPIENT_EMAIL",
      `No verified recruitment email is available for ${job.internalJobId}. Add an HR contact or specify a verified recipientEmail.`,
    );
  }

  let attachment: { filename: string; contentType: string; bytes: Buffer } | null = null;
  if (input.attachResume) {
    try {
      const pdfBytes = await fs.readFile(resume.storagePath);
      attachment = {
        filename: resume.fileName || "resume.pdf",
        contentType: "application/pdf",
        bytes: pdfBytes,
      };
    } catch {
      throw new AppError(
        400,
        "RESUME_FILE_MISSING",
        "Approved PDF resume file could not be read from disk for email attachment.",
      );
    }
  }

  const candidateName =
    profile?.fullName?.trim() ||
    resume.structuredData?.personalDetails?.fullName?.trim() ||
    "Candidate";
  const recruiterName =
    contact?.recruiterName &&
    !/^(needs verification|not available)$/i.test(contact.recruiterName.trim())
      ? contact.recruiterName.trim()
      : `${job.companyName} Hiring Team`;

  const subject =
    input.customSubject ??
    `Application for ${job.jobTitle} (${job.internalJobId}) — ${candidateName}`;

  const verifiedYears = profile?.totalProfessionalExperienceYears;
  const expSentence =
    verifiedYears !== undefined && verifiedYears > 0
      ? `I have ${verifiedYears} years of professional software engineering experience`
      : `I am reaching out regarding the ${job.jobTitle} opening at ${job.companyName}`;

  const bodyText =
    input.customBody ??
    [
      `Hello ${recruiterName},`,
      "",
      `I am writing to apply for the ${job.jobTitle} role at ${job.companyName}. ${expSentence} and have attached my approved resume (${resume.versionLabel}) for your review.`,
      ...(profile?.linkedinUrl || profile?.githubUrl || profile?.portfolioUrl
        ? [
            "",
            `Links: ${[profile?.portfolioUrl, profile?.githubUrl, profile?.linkedinUrl]
              .filter(Boolean)
              .join(" | ")}`,
          ]
        : []),
      "",
      "Thank you for your time and consideration.",
      "",
      "Best regards,",
      candidateName,
      profile?.email ? profile.email : "",
      profile?.mobileNumber ? profile.mobileNumber : "",
    ]
      .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""))
      .join("\n");

  let gmailDraftId: string | null = null;
  let draftStatus: "Prepared" | "Created in Gmail" | "Failed" = "Prepared";
  const lastError: string | null = null;

  if (input.createInGmail) {
    const adapter = await gmailAdapterFactory(userId);
    const rawMime = buildGmailMimeRawMessage({
      to: candidateEmail,
      subject,
      bodyText,
      attachment,
    });
    const createdRemote = await adapter.createDraft(rawMime);
    gmailDraftId = createdRemote.id;
    draftStatus = "Created in Gmail";
  }

  const internalDraftId = await generateNextInternalDraftId("gmail");
  const draft = await CommunicationDraftModel.create({
    userId,
    internalDraftId,
    channel: "gmail",
    jobId: job._id,
    internalJobId: job.internalJobId,
    companyName: job.companyName,
    jobTitle: job.jobTitle,
    applicationId: application?._id ?? null,
    recruiterContactId: contact?._id ?? null,
    recruiterName,
    recipientAddressOrPhone: candidateEmail,
    subject,
    bodyText,
    resumeVersionLabel: resume.versionLabel,
    resumeAttached: Boolean(attachment),
    gmailDraftId,
    whatsappClickToChatUrl: null,
    draftStatus,
    sentStatus: "Not Sent",
    contactedAt: null,
    responseStatus: "No Response",
    notes: input.notes ?? "",
    lastError,
  });

  await recordAuditLog({
    actor: "User",
    action: input.createInGmail ? "GMAIL_DRAFT_CREATED" : "GMAIL_DRAFT_PREPARED",
    resourceType: "draft",
    resourceId: draft.internalDraftId,
    outcome: "Success",
    metadata: {
      internalJobId: job.internalJobId,
      gmailDraftId,
      resumeAttached: Boolean(attachment),
      sentStatus: draft.sentStatus,
    },
  });

  return toCommunicationDraftDto(draft);
}

export async function pushExistingDraftToGmail(
  userId: Types.ObjectId,
  draftIdOrInternal: string,
): Promise<CommunicationDraftDto> {
  const isObjectId = /^[a-fA-F0-9]{24}$/.test(draftIdOrInternal);
  const draft = await CommunicationDraftModel.findOne(
    isObjectId
      ? { _id: draftIdOrInternal, userId }
      : { internalDraftId: draftIdOrInternal, userId },
  );
  if (!draft || draft.channel !== "gmail") {
    throw new AppError(404, "DRAFT_NOT_FOUND", "Gmail draft record not found.");
  }

  const resume = await ResumeModel.findOne({
    userId,
    versionLabel: draft.resumeVersionLabel,
  });
  let attachment: { filename: string; contentType: string; bytes: Buffer } | null = null;
  if (draft.resumeAttached && resume) {
    const pdfBytes = await fs.readFile(resume.storagePath);
    attachment = {
      filename: resume.fileName || "resume.pdf",
      contentType: "application/pdf",
      bytes: pdfBytes,
    };
  }

  const adapter = await gmailAdapterFactory(userId);
  const rawMime = buildGmailMimeRawMessage({
    to: draft.recipientAddressOrPhone,
    subject: draft.subject,
    bodyText: draft.bodyText,
    attachment,
  });
  const createdRemote = await adapter.createDraft(rawMime);

  draft.gmailDraftId = createdRemote.id;
  draft.draftStatus = "Created in Gmail";
  draft.lastError = null;
  await draft.save();

  return toCommunicationDraftDto(draft);
}

export async function updateDraftStatusByUser(
  userId: Types.ObjectId,
  draftIdOrInternal: string,
  input: UpdateDraftStatusInput,
): Promise<CommunicationDraftDto> {
  const isObjectId = /^[a-fA-F0-9]{24}$/.test(draftIdOrInternal);
  const draft = await CommunicationDraftModel.findOne(
    isObjectId
      ? { _id: draftIdOrInternal, userId }
      : { internalDraftId: draftIdOrInternal, userId },
  );
  if (!draft) {
    throw new AppError(404, "DRAFT_NOT_FOUND", "Draft record not found.");
  }

  if (input.sentStatus !== undefined) {
    draft.sentStatus = input.sentStatus;
    if (input.sentStatus === "User Marked Sent" && !draft.contactedAt) {
      draft.contactedAt = new Date();
    } else if (input.sentStatus === "Not Sent") {
      draft.contactedAt = null;
    }
  }
  if (input.responseStatus !== undefined) {
    draft.responseStatus = input.responseStatus;
  }
  if (input.followUpDate !== undefined) {
    draft.followUpDate =
      input.followUpDate && !Number.isNaN(Date.parse(input.followUpDate))
        ? new Date(input.followUpDate)
        : null;
  }
  if (input.notes !== undefined) {
    draft.notes = input.notes;
  }

  await draft.save();

  await recordAuditLog({
    actor: "User",
    action: "COMMUNICATION_DRAFT_STATUS_UPDATED",
    resourceType: "draft",
    resourceId: draft.internalDraftId,
    outcome: "Success",
    metadata: { sentStatus: draft.sentStatus, responseStatus: draft.responseStatus },
  });

  return toCommunicationDraftDto(draft);
}
