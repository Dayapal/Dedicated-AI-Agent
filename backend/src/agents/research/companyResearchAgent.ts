import type {
  CompanyDto,
  CreateAndResearchCompanyInput,
  ResearchCompanyInput,
} from "@careerpilot/shared";
import type { Types } from "mongoose";
import { stripHtmlToText, canonicalizeJobUrl } from "../discovery/jobNormalizer.js";
import {
  CompanyModel,
  generateNextInternalCompanyId,
  normalizeCompanyName,
  type CompanyDocument,
} from "../../models/Company.js";
import { JobModel } from "../../models/Job.js";
import { AppError } from "../../utils/AppError.js";
import {
  isScrapingProhibitedUrl,
  safeFetchPublicText,
  type SafeFetchOptions,
} from "../../utils/urlSecurity.js";
import { upsertRecruiterContact } from "./recruiterContactAgent.js";

const FEE_SCAM_REGEX =
  /\b(registration fee|security deposit|refundable deposit|training fee|pay to apply|processing fee|upfront fee)\b/i;
const SENSITIVE_DOC_REGEX =
  /\b(bank password|cvv|atm pin|share otp|aadhaar copy upfront|pan card copy before interview)\b/i;
const MESSAGING_SCAM_REGEX =
  /\b(instant offer without interview|telegram hr only|whatsapp only hiring|guaranteed job fee)\b/i;
const FREE_EMAIL_REGEX = /@(gmail|yahoo|hotmail|outlook|live|protonmail|proton)\.(com|in|me)\b/i;

export function toCompanyDto(doc: CompanyDocument): CompanyDto {
  return {
    _id: String(doc._id),
    internalCompanyId: doc.internalCompanyId,
    companyName: doc.companyName,
    normalizedName: doc.normalizedName,
    officialWebsite: doc.officialWebsite ?? "Not Available",
    careersPage: doc.careersPage ?? "Not Available",
    linkedinPage: doc.linkedinPage ?? "Not Available",
    industry: doc.industry || "Not Disclosed",
    companySize: doc.companySize || "Not Disclosed",
    briefDescription: doc.briefDescription ?? "",
    officeLocation: doc.officeLocation || "Not Disclosed",
    publicOfficeAddress: doc.publicOfficeAddress ?? "Not Available",
    relevantOpeningsCount: doc.relevantOpeningsCount ?? 0,
    researchSourceUrl: doc.researchSourceUrl ?? "Not Available",
    verificationStatus: doc.verificationStatus,
    suspiciousFlags: doc.suspiciousFlags ?? [],
    lastVerifiedAt: doc.lastVerifiedAt ? doc.lastVerifiedAt.toISOString() : null,
    notes: doc.notes ?? "",
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function detectSuspiciousCompanySignals(input: {
  officialWebsite: string | null;
  textToScan: string;
}): string[] {
  const flags: string[] = [];
  if (FEE_SCAM_REGEX.test(input.textToScan)) {
    flags.push("Suspicious fee language detected (e.g., registration/training/security fee).");
  }
  if (SENSITIVE_DOC_REGEX.test(input.textToScan)) {
    flags.push("Suspicious request for sensitive banking/identity details detected.");
  }
  if (MESSAGING_SCAM_REGEX.test(input.textToScan)) {
    flags.push("Suspicious messaging-only or no-interview hiring claim detected.");
  }
  if (!input.officialWebsite && FREE_EMAIL_REGEX.test(input.textToScan)) {
    flags.push(
      "No verified official website and free webmail domain detected; verify employer authenticity.",
    );
  }
  return Array.from(new Set(flags));
}

function collectOrganizationNodes(node: unknown, out: Array<Record<string, unknown>>): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collectOrganizationNodes(item, out);
    return;
  }
  const rec = node as Record<string, unknown>;
  const rawType = rec["@type"];
  const types = Array.isArray(rawType) ? rawType : [rawType];
  if (
    types.some(
      (t) =>
        typeof t === "string" &&
        ["organization", "corporation", "localbusiness"].includes(t.toLowerCase()),
    )
  ) {
    out.push(rec);
  }
  if (Array.isArray(rec["@graph"])) {
    collectOrganizationNodes(rec["@graph"], out);
  }
}

export function extractPublicCompanyMetadataFromHtml(
  html: string,
  pageUrl: string,
): {
  briefDescription: string | null;
  industry: string | null;
  companySize: string | null;
  officeLocation: string | null;
  publicOfficeAddress: string | null;
  careersPage: string | null;
  linkedinPage: string | null;
  publishedRecruitmentEmails: string[];
} {
  let industry: string | null = null;
  let companySize: string | null = null;
  let officeLocation: string | null = null;
  let publicOfficeAddress: string | null = null;
  let briefDescription: string | null = null;
  let linkedinPage: string | null = null;

  const ldBlocks = html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  const orgNodes: Array<Record<string, unknown>> = [];
  for (const match of ldBlocks) {
    try {
      collectOrganizationNodes(JSON.parse(match[1] ?? ""), orgNodes);
    } catch {
      // Ignore invalid JSON-LD blocks
    }
  }

  for (const org of orgNodes) {
    if (!briefDescription && typeof org.description === "string") {
      briefDescription = stripHtmlToText(org.description);
    }
    if (!industry && typeof org.industry === "string") {
      industry = org.industry.trim();
    }
    if (!companySize && org.numberOfEmployees && typeof org.numberOfEmployees === "object") {
      const emp = org.numberOfEmployees as Record<string, unknown>;
      if (typeof emp.value === "number" || typeof emp.value === "string") {
        companySize = `${emp.value} employees`;
      }
    }
    if (!publicOfficeAddress && org.address && typeof org.address === "object") {
      const addr = org.address as Record<string, unknown>;
      const parts = [
        addr.streetAddress,
        addr.addressLocality,
        addr.addressRegion,
        addr.addressCountry,
      ]
        .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
        .map((p) => p.trim());
      if (parts.length > 0) {
        publicOfficeAddress = parts.join(", ");
        officeLocation = [addr.addressLocality, addr.addressCountry]
          .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
          .join(", ");
      }
    }
    if (!linkedinPage && Array.isArray(org.sameAs)) {
      const li = org.sameAs.find(
        (u): u is string =>
          typeof u === "string" && u.toLowerCase().includes("linkedin.com/company"),
      );
      if (li) linkedinPage = canonicalizeJobUrl(li);
    }
  }

  if (!briefDescription) {
    const ogDesc = html.match(
      /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i,
    )?.[1];
    const metaDesc = html.match(
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i,
    )?.[1];
    briefDescription = stripHtmlToText(ogDesc ?? metaDesc ?? "") || null;
  }

  if (!linkedinPage) {
    const liMatch = html.match(/https?:\/\/(?:www\.)?linkedin\.com\/company\/[a-zA-Z0-9_-]+/i)?.[0];
    if (liMatch) linkedinPage = canonicalizeJobUrl(liMatch);
  }

  let careersPage: string | null = null;
  const careersLinkMatch = html.match(
    /<a[^>]+href=["']([^"']*(?:careers|jobs)[^"']*)["'][^>]*>/i,
  )?.[1];
  if (careersLinkMatch) {
    try {
      careersPage = canonicalizeJobUrl(new URL(careersLinkMatch, pageUrl).toString());
    } catch {
      careersPage = null;
    }
  }

  // Only extract intentionally published recruitment/careers emails on the company's domain
  let pageHost = "";
  try {
    pageHost = new URL(pageUrl).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    pageHost = "";
  }

  const emailMatches =
    html.match(
      /\b(?:careers|jobs|hr|talent|recruiting|recruitment)@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/gi,
    ) ?? [];
  const publishedRecruitmentEmails = Array.from(
    new Set(
      emailMatches
        .map((e) => e.toLowerCase())
        .filter(
          (email) => !pageHost || email.endsWith(`@${pageHost}`) || email.endsWith(`.${pageHost}`),
        ),
    ),
  );

  return {
    briefDescription,
    industry,
    companySize,
    officeLocation,
    publicOfficeAddress,
    careersPage,
    linkedinPage,
    publishedRecruitmentEmails,
  };
}

export async function createOrResearchCompany(
  userId: Types.ObjectId,
  input: CreateAndResearchCompanyInput,
  fetchOptions?: SafeFetchOptions,
): Promise<CompanyDto> {
  const normalizedName = normalizeCompanyName(input.companyName);
  if (!normalizedName) {
    throw new AppError(400, "INVALID_COMPANY_NAME", "Company name cannot be empty.");
  }

  let company = await CompanyModel.findOne({ userId, normalizedName });
  if (!company) {
    company = await CompanyModel.create({
      userId,
      internalCompanyId: await generateNextInternalCompanyId(),
      companyName: input.companyName.trim(),
      normalizedName,
      officialWebsite: canonicalizeJobUrl(input.officialWebsite),
      careersPage: canonicalizeJobUrl(input.careersPage),
      linkedinPage: canonicalizeJobUrl(input.linkedinPage),
      industry: input.industry?.trim() || "Not Disclosed",
      officeLocation: input.officeLocation?.trim() || "Not Disclosed",
      notes: input.notes ?? "",
    });
  } else {
    if (input.officialWebsite) company.officialWebsite = canonicalizeJobUrl(input.officialWebsite);
    if (input.careersPage) company.careersPage = canonicalizeJobUrl(input.careersPage);
    if (input.linkedinPage) company.linkedinPage = canonicalizeJobUrl(input.linkedinPage);
    if (input.industry) company.industry = input.industry.trim();
    if (input.officeLocation) company.officeLocation = input.officeLocation.trim();
    if (input.notes !== undefined) company.notes = input.notes;
    await company.save();
  }

  if (input.runPublicResearch) {
    return runCompanyResearch(userId, String(company._id), {}, fetchOptions);
  }

  await syncCompanyJobCountsAndLinks(userId, company);
  return toCompanyDto(company);
}

async function syncCompanyJobCountsAndLinks(userId: Types.ObjectId, company: CompanyDocument) {
  const matchingJobs = await JobModel.find({
    userId,
    $or: [
      { companyId: company._id },
      {
        companyName: new RegExp(
          `^${company.companyName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
          "i",
        ),
      },
    ],
  });

  for (const job of matchingJobs) {
    let changed = false;
    if (!job.companyId) {
      job.companyId = company._id;
      changed = true;
    }
    if (!job.companyWebsite && company.officialWebsite) {
      job.companyWebsite = company.officialWebsite;
      changed = true;
    }
    if (!job.companyCareersPage && company.careersPage) {
      job.companyCareersPage = company.careersPage;
      changed = true;
    }
    if (!job.companyLinkedinUrl && company.linkedinPage) {
      job.companyLinkedinUrl = company.linkedinPage;
      changed = true;
    }
    if (changed) await job.save();
  }

  company.relevantOpeningsCount = matchingJobs.filter(
    (j) => j.jobAvailability === "Active" || j.jobAvailability === "Needs Verification",
  ).length;
  await company.save();
  return matchingJobs;
}

export async function runCompanyResearch(
  userId: Types.ObjectId,
  idOrInternalId: string,
  overrides: ResearchCompanyInput = {},
  fetchOptions?: SafeFetchOptions,
): Promise<CompanyDto> {
  const isObjectId = /^[0-9a-fA-F]{24}$/.test(idOrInternalId);
  const company = await CompanyModel.findOne(
    isObjectId ? { _id: idOrInternalId } : { internalCompanyId: idOrInternalId },
  );

  if (!company) {
    throw new AppError(404, "COMPANY_NOT_FOUND", "Company record not found.");
  }
  if (String(company.userId) !== String(userId)) {
    throw new AppError(403, "FORBIDDEN_COMPANY_ACCESS", "You do not have access to this company.");
  }

  if (overrides.officialWebsite)
    company.officialWebsite = canonicalizeJobUrl(overrides.officialWebsite);
  if (overrides.careersPage) company.careersPage = canonicalizeJobUrl(overrides.careersPage);
  if (overrides.linkedinPage) company.linkedinPage = canonicalizeJobUrl(overrides.linkedinPage);
  if (overrides.notes !== undefined) company.notes = overrides.notes;

  const matchingJobs = await syncCompanyJobCountsAndLinks(userId, company);
  const jobTexts = matchingJobs.map((j) => `${j.jobTitle}\n${j.jobDescription}`).join("\n");

  const targetUrl = company.officialWebsite ?? company.careersPage;
  let fetchedText = "";
  let fetchedSuccessfully = false;
  let discoveredEmails: string[] = [];

  if (targetUrl) {
    if (isScrapingProhibitedUrl(targetUrl)) {
      company.suspiciousFlags = Array.from(
        new Set([
          ...company.suspiciousFlags,
          "Research skipped prohibited scraping host; provide official company website URL.",
        ]),
      );
    } else {
      try {
        const res = await safeFetchPublicText(targetUrl, fetchOptions);
        if (res.status >= 200 && res.status < 300) {
          fetchedSuccessfully = true;
          company.researchSourceUrl = canonicalizeJobUrl(res.finalUrl);
          fetchedText = stripHtmlToText(res.bodyText);
          const meta = extractPublicCompanyMetadataFromHtml(res.bodyText, res.finalUrl);

          if (meta.briefDescription) company.briefDescription = meta.briefDescription;
          if (meta.industry) company.industry = meta.industry;
          if (meta.companySize) company.companySize = meta.companySize;
          if (meta.officeLocation) company.officeLocation = meta.officeLocation;
          if (meta.publicOfficeAddress) company.publicOfficeAddress = meta.publicOfficeAddress;
          if (meta.careersPage && !company.careersPage) company.careersPage = meta.careersPage;
          if (meta.linkedinPage && !company.linkedinPage) company.linkedinPage = meta.linkedinPage;
          discoveredEmails = meta.publishedRecruitmentEmails;
        }
      } catch {
        // Record Needs Verification if unreachable without throwing away existing company record
      }
    }
  }

  const combinedText = `${company.companyName}\n${company.briefDescription}\n${fetchedText}\n${jobTexts}`;
  const flags = detectSuspiciousCompanySignals({
    officialWebsite: company.officialWebsite,
    textToScan: combinedText,
  });

  company.suspiciousFlags = flags;
  company.lastVerifiedAt = new Date();
  if (flags.length > 0) {
    company.verificationStatus = "Flagged";
  } else if (fetchedSuccessfully && company.officialWebsite) {
    company.verificationStatus = "Verified";
  } else {
    company.verificationStatus = "Needs Verification";
  }

  await company.save();

  for (const email of discoveredEmails.slice(0, 3)) {
    await upsertRecruiterContact(userId, {
      companyId: String(company._id),
      companyName: company.companyName,
      associatedJobIds: matchingJobs.map((j) => j.internalJobId),
      recruiterName: "Official Recruitment Desk",
      designation: "Talent / Careers",
      officialRecruitmentEmail: email,
      publicRecruitmentPhone: "",
      contactSourceUrl: company.researchSourceUrl ?? targetUrl ?? undefined,
      verificationStatus: flags.length > 0 ? "Flagged" : "Verified",
      notes: "Extracted from intentionally published company careers/contact page.",
    }).catch(() => undefined);
  }

  return toCompanyDto(company);
}
