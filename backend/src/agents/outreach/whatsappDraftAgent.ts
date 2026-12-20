import type { Types } from "mongoose";
import type { CommunicationDraftDto, GenerateWhatsappDraftInput } from "@careerpilot/shared";
import { findOwnedJobByIdOrInternal } from "../matching/jobMatchingAgent.js";
import { toCommunicationDraftDto } from "../../integrations/google/gmailDraftAgent.js";
import { ApplicationModel } from "../../models/Application.js";
import { recordAuditLog } from "../../models/AuditLog.js";
import { CandidateProfileModel } from "../../models/CandidateProfile.js";
import {
  CommunicationDraftModel,
  generateNextInternalDraftId,
} from "../../models/CommunicationDraft.js";
import { RecruiterContactModel } from "../../models/RecruiterContact.js";
import { ResumeModel } from "../../models/Resume.js";
import { AppError } from "../../utils/AppError.js";

/**
 * Strips +, spaces, dashes, parentheses, and other punctuation for official https://wa.me/<digits> URLs.
 * Returns "" if missing, unverified/short placeholder, or outside valid 7..15 digit international length.
 */
export function sanitizePhoneDigitsForWaMe(rawPhone: string | null | undefined): string {
  if (!rawPhone) return "";
  const digits = rawPhone.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15 || /^0+$/.test(digits)) {
    return "";
  }
  return digits;
}

export function buildWhatsappClickToChatUrl(phoneDigits: string, messageText: string): string {
  const safeDigits = sanitizePhoneDigitsForWaMe(phoneDigits);
  if (!safeDigits) {
    throw new AppError(
      400,
      "UNVERIFIED_OR_MISSING_PHONE",
      "A valid verified phone number (7–15 digits) is required to build a wa.me URL.",
    );
  }
  return `https://wa.me/${safeDigits}?text=${encodeURIComponent(messageText)}`;
}

export async function generateWhatsappDraftForJob(
  userId: Types.ObjectId,
  jobIdOrInternal: string,
  input: GenerateWhatsappDraftInput,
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
      "An active, approved resume is required before generating a WhatsApp outreach draft.",
    );
  }

  const contact = linkedContactByRef ?? linkedContactByJob;
  let verifiedPhoneDigits = "";

  if (input.recipientPhone && input.recipientPhone.trim().length > 0) {
    verifiedPhoneDigits = sanitizePhoneDigitsForWaMe(input.recipientPhone);
  } else if (contact) {
    if (
      contact.verificationStatus === "Verified" ||
      contact.verificationStatus === "User Supplied"
    ) {
      verifiedPhoneDigits = sanitizePhoneDigitsForWaMe(contact.publicRecruitmentPhone);
    } else {
      throw new AppError(
        400,
        "UNVERIFIED_OR_MISSING_PHONE",
        `Linked HR contact (${contact.internalContactId}) has status "${contact.verificationStatus}". Verify the recruitment phone number before generating a WhatsApp link.`,
      );
    }
  }

  if (!verifiedPhoneDigits) {
    throw new AppError(
      400,
      "UNVERIFIED_OR_MISSING_PHONE",
      `No verified recruitment phone number is available for ${job.internalJobId}. Add a verified HR phone or supply a verified number.`,
    );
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

  const verifiedYears = profile?.totalProfessionalExperienceYears;
  const expSummary =
    verifiedYears !== undefined && verifiedYears > 0
      ? `with ${verifiedYears} years of professional software engineering experience`
      : "and would love to be considered";

  const bodyText =
    input.customMessage?.trim() ||
    `Hi ${recruiterName}, I am ${candidateName}. I recently applied/am reaching out regarding the ${job.jobTitle} role (${job.internalJobId}) at ${job.companyName} ${expSummary}. Please let me know if we can connect briefly.`;

  const whatsappClickToChatUrl = buildWhatsappClickToChatUrl(verifiedPhoneDigits, bodyText);
  const internalDraftId = await generateNextInternalDraftId("whatsapp");

  const draft = await CommunicationDraftModel.create({
    userId,
    internalDraftId,
    channel: "whatsapp",
    jobId: job._id,
    internalJobId: job.internalJobId,
    companyName: job.companyName,
    jobTitle: job.jobTitle,
    applicationId: application?._id ?? null,
    recruiterContactId: contact?._id ?? null,
    recruiterName,
    recipientAddressOrPhone: verifiedPhoneDigits,
    subject: "",
    bodyText,
    resumeVersionLabel: resume.versionLabel,
    resumeAttached: false,
    gmailDraftId: null,
    whatsappClickToChatUrl,
    draftStatus: "Ready to Open",
    sentStatus: "Not Sent",
    contactedAt: null,
    responseStatus: "No Response",
    notes: input.notes ?? "",
    lastError: null,
  });

  await recordAuditLog({
    actor: "User",
    action: "WHATSAPP_DRAFT_GENERATED",
    resourceType: "draft",
    resourceId: draft.internalDraftId,
    outcome: "Success",
    metadata: {
      internalJobId: job.internalJobId,
      sentStatus: draft.sentStatus,
    },
  });

  return toCommunicationDraftDto(draft);
}
