import type {
  CreateRecruiterContactInput,
  RecruiterContactDto,
  VerifyRecruiterContactInput,
} from "@careerpilot/shared";
import type { Types } from "mongoose";
import { canonicalizeJobUrl } from "../discovery/jobNormalizer.js";
import {
  CompanyModel,
  generateNextInternalCompanyId,
  normalizeCompanyName,
} from "../../models/Company.js";
import { JobModel } from "../../models/Job.js";
import {
  generateNextInternalContactId,
  RecruiterContactModel,
  type RecruiterContactDocument,
} from "../../models/RecruiterContact.js";
import { AppError } from "../../utils/AppError.js";

const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "yahoo.com",
  "yahoo.in",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "proton.me",
  "protonmail.com",
]);

export function toRecruiterContactDto(doc: RecruiterContactDocument): RecruiterContactDto {
  return {
    _id: String(doc._id),
    internalContactId: doc.internalContactId,
    companyId: String(doc.companyId),
    companyName: doc.companyName,
    associatedJobIds: doc.associatedJobIds ?? [],
    recruiterName: doc.recruiterName || "Needs Verification",
    designation: doc.designation || "Not Disclosed",
    officialRecruitmentEmail: doc.officialRecruitmentEmail ?? "Not Available",
    // Anti-guessing rule: unverified/missing phone remains blank
    publicRecruitmentPhone: doc.publicRecruitmentPhone ?? "",
    recruiterProfileUrl: doc.recruiterProfileUrl ?? "Not Available",
    contactSourceUrl: doc.contactSourceUrl ?? "Not Available",
    verificationStatus: doc.verificationStatus,
    suspiciousFlags: doc.suspiciousFlags ?? [],
    lastVerifiedAt: doc.lastVerifiedAt ? doc.lastVerifiedAt.toISOString() : null,
    lastContactedAt: doc.lastContactedAt ? doc.lastContactedAt.toISOString() : null,
    responseStatus: doc.responseStatus || "Not Contacted",
    nextFollowUpDate: doc.nextFollowUpDate ? doc.nextFollowUpDate.toISOString() : null,
    notes: doc.notes ?? "",
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function sanitizeVerifiedPhone(rawPhone: string | null | undefined): string {
  if (!rawPhone) return "";
  const cleaned = rawPhone.trim();
  const digits = cleaned.replace(/\D/g, "");
  // Never store placeholder or partial unverified numbers
  if (digits.length < 7 || digits.length > 15) return "";
  return cleaned;
}

export function detectSuspiciousContactSignals(input: {
  email: string | null;
  companyWebsite: string | null;
  notes?: string;
}): string[] {
  const flags: string[] = [];
  if (input.email) {
    const domain = input.email.split("@")[1]?.toLowerCase() ?? "";
    if (FREE_EMAIL_DOMAINS.has(domain)) {
      flags.push(`Free webmail domain (@${domain}) used instead of an official corporate domain.`);
    } else if (input.companyWebsite) {
      try {
        const companyHost = new URL(input.companyWebsite).hostname
          .replace(/^www\./, "")
          .toLowerCase();
        if (
          domain &&
          companyHost &&
          domain !== companyHost &&
          !domain.endsWith(`.${companyHost}`)
        ) {
          flags.push(`Email domain (@${domain}) does not match company website (${companyHost}).`);
        }
      } catch {
        // Ignore malformed website URL
      }
    }
  }

  if (input.notes && /\b(registration fee|security deposit|pay to apply)\b/i.test(input.notes)) {
    flags.push("Contact notes contain suspicious payment/fee request language.");
  }

  return Array.from(new Set(flags));
}

export async function upsertRecruiterContact(
  userId: Types.ObjectId,
  input: CreateRecruiterContactInput,
): Promise<{ contact: RecruiterContactDto; outcome: "created" | "updated" }> {
  let company = input.companyId
    ? await CompanyModel.findOne({ _id: input.companyId, userId })
    : null;

  if (!company && input.companyName) {
    const normalized = normalizeCompanyName(input.companyName);
    company = await CompanyModel.findOne({ userId, normalizedName: normalized });
    if (!company) {
      company = await CompanyModel.create({
        userId,
        internalCompanyId: await generateNextInternalCompanyId(),
        companyName: input.companyName.trim(),
        normalizedName: normalized,
      });
    }
  }

  if (!company) {
    throw new AppError(404, "COMPANY_NOT_FOUND", "Associated company record not found.");
  }

  const email = input.officialRecruitmentEmail?.trim().toLowerCase() || null;
  const profileUrl = canonicalizeJobUrl(input.recruiterProfileUrl);
  const sourceUrl = canonicalizeJobUrl(input.contactSourceUrl);
  const sanitizedPhone = sanitizeVerifiedPhone(input.publicRecruitmentPhone);

  const dedupConditions: Array<Record<string, unknown>> = [];
  if (email) {
    dedupConditions.push({ userId, companyId: company._id, officialRecruitmentEmail: email });
  }
  if (profileUrl) {
    dedupConditions.push({ userId, companyId: company._id, recruiterProfileUrl: profileUrl });
  }

  const existing =
    dedupConditions.length > 0
      ? await RecruiterContactModel.findOne({ $or: dedupConditions })
      : null;

  const suspiciousFlags = detectSuspiciousContactSignals({
    email,
    companyWebsite: company.officialWebsite,
    notes: input.notes,
  });

  const effectiveStatus =
    suspiciousFlags.length > 0 && input.verificationStatus === "Verified"
      ? "Needs Verification"
      : suspiciousFlags.length > 0 && input.verificationStatus === "User Supplied"
        ? "Needs Verification"
        : input.verificationStatus;

  let contactDoc: RecruiterContactDocument;
  let outcome: "created" | "updated";

  if (existing) {
    existing.associatedJobIds = Array.from(
      new Set([...existing.associatedJobIds, ...input.associatedJobIds]),
    );
    if (input.recruiterName && input.recruiterName !== "Needs Verification") {
      existing.recruiterName = input.recruiterName.trim();
    }
    if (input.designation && input.designation !== "Not Disclosed") {
      existing.designation = input.designation.trim();
    }
    if (!existing.officialRecruitmentEmail && email) existing.officialRecruitmentEmail = email;
    if (!existing.recruiterProfileUrl && profileUrl) existing.recruiterProfileUrl = profileUrl;
    if (!existing.contactSourceUrl && sourceUrl) existing.contactSourceUrl = sourceUrl;
    if (!existing.publicRecruitmentPhone && sanitizedPhone) {
      existing.publicRecruitmentPhone = sanitizedPhone;
    }
    if (suspiciousFlags.length > 0) {
      existing.suspiciousFlags = Array.from(
        new Set([...existing.suspiciousFlags, ...suspiciousFlags]),
      );
    }
    if (input.notes) existing.notes = input.notes;
    existing.lastVerifiedAt = new Date();
    await existing.save();
    contactDoc = existing;
    outcome = "updated";
  } else {
    contactDoc = await RecruiterContactModel.create({
      userId,
      internalContactId: await generateNextInternalContactId(),
      companyId: company._id,
      companyName: company.companyName,
      associatedJobIds: Array.from(new Set(input.associatedJobIds)),
      recruiterName: input.recruiterName?.trim() || "Needs Verification",
      designation: input.designation?.trim() || "Not Disclosed",
      officialRecruitmentEmail: email,
      publicRecruitmentPhone: sanitizedPhone,
      recruiterProfileUrl: profileUrl,
      contactSourceUrl: sourceUrl,
      verificationStatus: effectiveStatus,
      suspiciousFlags,
      lastVerifiedAt: effectiveStatus === "Verified" ? new Date() : null,
      notes: input.notes ?? "",
    });
    outcome = "created";
  }

  // Link associated jobs to this contact
  if (contactDoc.associatedJobIds.length > 0) {
    await JobModel.updateMany(
      {
        userId,
        $or: [
          { internalJobId: { $in: contactDoc.associatedJobIds } },
          ...(contactDoc.associatedJobIds.every((id) => /^[0-9a-fA-F]{24}$/.test(id))
            ? [{ _id: { $in: contactDoc.associatedJobIds } }]
            : []),
        ],
      },
      { $set: { recruiterContactId: contactDoc._id, companyId: company._id } },
    );
  }

  return { contact: toRecruiterContactDto(contactDoc), outcome };
}

export async function verifyRecruiterContact(
  userId: Types.ObjectId,
  idOrInternalId: string,
  input: VerifyRecruiterContactInput,
): Promise<RecruiterContactDto> {
  const isObjectId = /^[0-9a-fA-F]{24}$/.test(idOrInternalId);
  const contact = await RecruiterContactModel.findOne(
    isObjectId ? { _id: idOrInternalId } : { internalContactId: idOrInternalId },
  );

  if (!contact) {
    throw new AppError(404, "CONTACT_NOT_FOUND", "Recruiter contact record not found.");
  }
  if (String(contact.userId) !== String(userId)) {
    throw new AppError(403, "FORBIDDEN_CONTACT_ACCESS", "You do not have access to this contact.");
  }

  contact.verificationStatus = input.verificationStatus;
  if (input.publicRecruitmentPhone !== undefined) {
    contact.publicRecruitmentPhone = sanitizeVerifiedPhone(input.publicRecruitmentPhone);
  }
  if (input.suspiciousFlags !== undefined) {
    contact.suspiciousFlags = input.suspiciousFlags;
  }
  if (input.notes !== undefined) {
    contact.notes = input.notes;
  }
  contact.lastVerifiedAt = new Date();
  await contact.save();

  return toRecruiterContactDto(contact);
}
