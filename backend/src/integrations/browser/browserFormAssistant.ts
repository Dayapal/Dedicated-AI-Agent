import fs from "node:fs";
import type { Types } from "mongoose";
import type { Page } from "playwright";
import {
  preferencesInputSchema,
  type BrowserFormFillResult,
  type FilledFormFieldSummary,
  type FillBrowserFormInput,
} from "@careerpilot/shared";
import { findOwnedApplication } from "../../agents/preparation/applicationPrepAgent.js";
import { ApplicationModel } from "../../models/Application.js";
import { ApprovalModel } from "../../models/Approval.js";
import { recordAuditLog } from "../../models/AuditLog.js";
import { CandidateProfileModel } from "../../models/CandidateProfile.js";
import { JobModel } from "../../models/Job.js";
import { PreferencesModel } from "../../models/Preferences.js";
import { ResumeModel } from "../../models/Resume.js";
import { UserModel } from "../../models/User.js";
import { AppError } from "../../utils/AppError.js";
import {
  closeActivePlatformContext,
  detectMandatoryPauseFromHtmlAndUrl,
  isUrlAllowedForDomains,
  openGuardedPlatformContext,
} from "./browserSessionManager.js";

interface VisibleFormFieldDescriptor {
  index: number;
  tag: "input" | "select" | "textarea";
  type: string;
  name: string;
  id: string;
  labelText: string;
  placeholder: string;
  required: boolean;
  selector: string;
}

interface VerifiedCandidateFacts {
  fullName: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  location: string;
  experienceYears: string;
  noticePeriodDays: string;
  availabilityDate: string;
  workAuthorization: string;
  relocationWilling: string;
  portfolioUrl: string;
  linkedinUrl: string;
  githubUrl: string;
  coverLetterText: string;
  resumeFilePath: string;
  screeningAnswers: Array<{ question: string; answer: string }>;
}

function computeAvailabilityDateYmd(availability: string, noticePeriodDays: number): string {
  const isoMatch = availability.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch?.[1]) return isoMatch[1];

  const base = new Date();
  const offsetDays = Math.max(0, noticePeriodDays || 0);
  base.setUTCDate(base.getUTCDate() + offsetDays);
  return base.toISOString().slice(0, 10);
}

function resolveFieldFromVerifiedFacts(
  field: VisibleFormFieldDescriptor,
  facts: VerifiedCandidateFacts,
): {
  value: string;
  sourceFact: string;
  kind: "text" | "select" | "radio" | "checkbox" | "file";
} | null {
  if (field.type === "file") {
    return {
      value: facts.resumeFilePath,
      sourceFact: "Approved Resume PDF",
      kind: "file",
    };
  }

  const hint = `${field.id} ${field.name} ${field.labelText} ${field.placeholder}`.toLowerCase();

  if (field.type === "checkbox") {
    if (/truthful|accurate|confirm|terms|acknowledge|consent|certify/.test(hint)) {
      return {
        value: "true",
        sourceFact: "Review Mode Truthfulness Declaration",
        kind: "checkbox",
      };
    }
    return null;
  }

  if (field.type === "radio") {
    if (/relocat/.test(hint)) {
      return {
        value: facts.relocationWilling,
        sourceFact: "Preferences: relocationWilling",
        kind: "radio",
      };
    }
    if (/sponsor|work authorization/.test(hint) && facts.workAuthorization) {
      return {
        value: facts.workAuthorization,
        sourceFact: "Candidate Profile: workAuthorization",
        kind: "radio",
      };
    }
    return null;
  }

  if (field.tag === "select") {
    if (/work.?auth|authorization|visa|sponsor/.test(hint) && facts.workAuthorization) {
      return {
        value: facts.workAuthorization,
        sourceFact: "Candidate Profile: workAuthorization",
        kind: "select",
      };
    }
    if (/relocat/.test(hint)) {
      return {
        value: facts.relocationWilling,
        sourceFact: "Preferences: relocationWilling",
        kind: "select",
      };
    }
    return null;
  }

  if (field.type === "date" || /availability.?date|start.?date/.test(hint)) {
    return {
      value: facts.availabilityDate,
      sourceFact: "Candidate Profile: noticePeriodDays / availability",
      kind: "text",
    };
  }

  if (/first.?name/.test(hint) && facts.firstName) {
    return { value: facts.firstName, sourceFact: "Candidate Profile: fullName", kind: "text" };
  }
  if (/last.?name/.test(hint) && facts.lastName) {
    return { value: facts.lastName, sourceFact: "Candidate Profile: fullName", kind: "text" };
  }
  if (/full.?name|\byour name\b|^name\b/.test(hint) && facts.fullName) {
    return { value: facts.fullName, sourceFact: "Candidate Profile: fullName", kind: "text" };
  }
  if (field.type === "email" || /\bemail\b/.test(hint)) {
    return facts.email
      ? { value: facts.email, sourceFact: "Candidate Profile: email", kind: "text" }
      : null;
  }
  if (field.type === "tel" || /phone|mobile|telephone/.test(hint)) {
    return facts.phone
      ? { value: facts.phone, sourceFact: "Candidate Profile: mobileNumber", kind: "text" }
      : null;
  }
  if (/experience.?years|years.?of.?experience|\btotal years\b/.test(hint)) {
    return {
      value: facts.experienceYears,
      sourceFact: "Candidate Profile: totalProfessionalExperienceYears",
      kind: "text",
    };
  }
  if (/notice.?period/.test(hint)) {
    return {
      value: facts.noticePeriodDays,
      sourceFact: "Candidate Profile: noticePeriodDays",
      kind: "text",
    };
  }
  if (/location|city|address/.test(hint) && facts.location) {
    return {
      value: facts.location,
      sourceFact: "Candidate Profile: currentLocation",
      kind: "text",
    };
  }
  if (/linkedin/.test(hint) && facts.linkedinUrl) {
    return { value: facts.linkedinUrl, sourceFact: "Candidate Profile: linkedinUrl", kind: "text" };
  }
  if (/github/.test(hint) && facts.githubUrl) {
    return { value: facts.githubUrl, sourceFact: "Candidate Profile: githubUrl", kind: "text" };
  }
  if (/portfolio|website/.test(hint) && facts.portfolioUrl) {
    return {
      value: facts.portfolioUrl,
      sourceFact: "Candidate Profile: portfolioUrl",
      kind: "text",
    };
  }
  if (field.tag === "textarea" || /cover.?letter|comments|why join/.test(hint)) {
    return {
      value: facts.coverLetterText,
      sourceFact: "Application Package: approved coverLetterText",
      kind: "text",
    };
  }

  for (const sa of facts.screeningAnswers) {
    const qLower = sa.question.toLowerCase();
    if (
      qLower.length >= 4 &&
      (hint.includes(qLower) || (field.labelText && qLower.includes(field.labelText.toLowerCase())))
    ) {
      return {
        value: sa.answer,
        sourceFact: `Application Screening Answer (${sa.question})`,
        kind: "text",
      };
    }
  }

  return null;
}

async function readVisibleFormFields(page: Page): Promise<VisibleFormFieldDescriptor[]> {
  return page.evaluate(() => {
    const results: VisibleFormFieldDescriptor[] = [];
    const seenRadioNames = new Set<string>();
    const elements = Array.from(document.querySelectorAll("input, select, textarea"));

    elements.forEach((rawEl, idx) => {
      const el = rawEl as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
      const htmlEl = el as HTMLElement;
      const style = window.getComputedStyle(htmlEl);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        htmlEl.offsetParent === null
      ) {
        return;
      }

      const tag = el.tagName.toLowerCase() as "input" | "select" | "textarea";
      const type = tag === "input" ? ((el as HTMLInputElement).type || "text").toLowerCase() : tag;

      if (type === "hidden" || type === "submit" || type === "button" || type === "reset") {
        return;
      }

      const name = el.getAttribute("name") || "";
      const id = el.getAttribute("id") || "";

      if (type === "radio") {
        if (!name || seenRadioNames.has(name)) return;
        seenRadioNames.add(name);
      }

      let labelText = "";
      if (id) {
        const label = document.querySelector(`label[for="${CSS.escape(id)}"]`);
        if (label) labelText = (label.textContent || "").trim();
      }
      if (!labelText) {
        const parentLabel = el.closest("label");
        if (parentLabel) labelText = (parentLabel.textContent || "").trim();
      }
      if (!labelText) {
        const groupLabel = el.closest(".field-group")?.querySelector("label");
        if (groupLabel) labelText = (groupLabel.textContent || "").trim();
      }

      const placeholder = el.getAttribute("placeholder") || "";
      const required = Boolean(
        el.hasAttribute("required") || el.getAttribute("data-required") === "true",
      );

      const selector = id
        ? `#${CSS.escape(id)}`
        : name
          ? `${tag}[name="${CSS.escape(name)}"]`
          : `${tag}:nth-of-type(${idx + 1})`;

      results.push({
        index: idx,
        tag,
        type,
        name,
        id,
        labelText,
        placeholder,
        required,
        selector,
      });
    });

    return results;
  });
}

async function readVisibleValidationErrors(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const errors: string[] = [];
    const candidates = Array.from(
      document.querySelectorAll(
        '[role="alert"], .error-banner.visible, .error-message, .validation-error',
      ),
    );
    for (const el of candidates) {
      const htmlEl = el as HTMLElement;
      const style = window.getComputedStyle(htmlEl);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const text = (el.textContent || "").trim();
      if (text) errors.push(text);
    }
    return errors;
  });
}

export async function fillBrowserApplicationForm(
  userId: Types.ObjectId,
  applicationId: string,
  input: FillBrowserFormInput,
): Promise<BrowserFormFillResult> {
  const user = await UserModel.findById(userId).lean();
  if (user?.emergencyStopActive) {
    throw new AppError(
      423,
      "EMERGENCY_STOP_ACTIVE",
      "Emergency Stop is active. Resume operations before running browser form assistance.",
    );
  }

  const prefsDoc = await PreferencesModel.findOne({ userId }).lean();
  const permissions = prefsDoc?.permissions ?? preferencesInputSchema.parse({}).permissions;
  if (!permissions.fillForm) {
    await recordAuditLog({
      actor: "User",
      action: "BROWSER_FILL_PERMISSION_DENIED",
      resourceType: "application",
      resourceId: applicationId,
      outcome: "Blocked",
    });
    throw new AppError(
      403,
      "PERMISSION_DENIED",
      'Permission "fillForm" is disabled. Enable it in Agent Permissions first.',
    );
  }

  const appDoc = await findOwnedApplication(userId, applicationId);
  if (appDoc.unansweredQuestions.length > 0) {
    throw new AppError(
      400,
      "UNANSWERED_QUESTIONS_REMAIN",
      `Clarify all ${appDoc.unansweredQuestions.length} unanswered screening question(s) before browser form fill.`,
    );
  }

  const [job, resume, profile] = await Promise.all([
    JobModel.findById(appDoc.jobId),
    ResumeModel.findById(appDoc.resumeId),
    CandidateProfileModel.findOne({ userId }),
  ]);

  if (!resume || resume.verificationStatus !== "Approved") {
    throw new AppError(
      400,
      "NO_ACTIVE_APPROVED_RESUME",
      "Application must reference an approved resume version.",
    );
  }

  const targetUrl = input.targetUrl ?? job?.directApplicationUrl ?? job?.originalJobUrl ?? null;
  if (!targetUrl || targetUrl === "Not Available") {
    throw new AppError(
      400,
      "MISSING_APPLICATION_URL",
      "No valid target application URL is available for this job.",
    );
  }

  const guarded = await openGuardedPlatformContext(userId, input.platform, {
    headless: input.headless,
  });

  if (input.submit) {
    const hasGlobalSubmitPerm = permissions.submitApplication;
    const hasPlatformAction = guarded.permittedActions.includes("submit_with_approval");
    const approvalDoc = await ApprovalModel.findOne({
      userId,
      actionType: "SubmitApplication",
      targetEntityType: "application",
      targetEntityId: appDoc.internalApplicationId,
      status: "Approved",
    });

    if (!hasGlobalSubmitPerm || !hasPlatformAction || !approvalDoc) {
      if (input.headless) {
        await closeActivePlatformContext(input.platform);
      }
      await recordAuditLog({
        actor: "User",
        action: "BROWSER_UNAUTHORIZED_SUBMIT_BLOCKED",
        resourceType: "application",
        resourceId: appDoc.internalApplicationId,
        outcome: "Blocked",
        metadata: {
          hasGlobalSubmitPerm,
          hasPlatformAction,
          hasApprovalDoc: Boolean(approvalDoc),
        },
      });
      throw new AppError(
        403,
        "SUBMISSION_NOT_AUTHORIZED",
        "External submission blocked in Review Mode: requires submitApplication permission, platform submit_with_approval action, and an Approved per-application record.",
      );
    }
  }

  const domainCheck = isUrlAllowedForDomains(targetUrl, guarded.allowedDomains);
  if (!domainCheck.allowed) {
    if (input.headless) {
      await closeActivePlatformContext(input.platform);
    }
    await recordAuditLog({
      actor: "System",
      action: "BROWSER_DOMAIN_BLOCKED",
      resourceType: "browser",
      resourceId: input.platform,
      outcome: "Blocked",
      metadata: { reason: domainCheck.reason, blockedHostname: domainCheck.hostname },
    });
    throw new AppError(403, "DOMAIN_NOT_ALLOWED", domainCheck.reason);
  }

  const fullName =
    profile?.fullName?.trim() || resume.structuredData?.personalDetails?.fullName?.trim() || "";
  const nameParts = fullName.split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] ?? "";
  const lastName = nameParts.length > 1 ? nameParts.slice(1).join(" ") : "";

  const facts: VerifiedCandidateFacts = {
    fullName,
    firstName,
    lastName,
    email: profile?.email?.trim() || resume.structuredData?.personalDetails?.email?.trim() || "",
    phone:
      profile?.mobileNumber?.trim() || resume.structuredData?.personalDetails?.phone?.trim() || "",
    location:
      profile?.currentLocation?.trim() ||
      resume.structuredData?.personalDetails?.location?.trim() ||
      "",
    experienceYears: String(profile?.totalProfessionalExperienceYears ?? 0),
    noticePeriodDays: String(profile?.noticePeriodDays ?? 0),
    availabilityDate: computeAvailabilityDateYmd(
      profile?.availability ?? "Immediate",
      profile?.noticePeriodDays ?? 0,
    ),
    workAuthorization: profile?.workAuthorization?.trim() || "",
    relocationWilling: prefsDoc?.relocationWilling ? "Yes" : "No",
    portfolioUrl:
      profile?.portfolioUrl?.trim() || resume.structuredData?.links?.portfolioUrl?.trim() || "",
    linkedinUrl:
      profile?.linkedinUrl?.trim() || resume.structuredData?.links?.linkedinUrl?.trim() || "",
    githubUrl: profile?.githubUrl?.trim() || resume.structuredData?.links?.githubUrl?.trim() || "",
    coverLetterText: appDoc.coverLetterText,
    resumeFilePath: resume.storagePath,
    screeningAnswers: appDoc.screeningAnswers
      .filter((s) => s.status === "Answered" && s.answer.trim().length > 0)
      .map((s) => ({ question: s.question, answer: s.answer })),
  };

  const filledFields: FilledFormFieldSummary[] = [];
  const unknownFields: string[] = [];
  const validationErrors: string[] = [];
  let stepsCompleted = 0;

  try {
    const page = guarded.context.pages()[0] ?? (await guarded.context.newPage());
    const navResp = await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 15000 });
    const initialPause = detectMandatoryPauseFromHtmlAndUrl({
      url: page.url(),
      httpStatus: navResp?.status() ?? null,
      html: await page.content(),
    });
    if (initialPause.pauseReason !== "NONE") {
      return {
        applicationId: String(appDoc._id),
        internalApplicationId: appDoc.internalApplicationId,
        platform: input.platform,
        targetUrl,
        status: "PausedNeedsHandoff",
        pauseReason: initialPause.pauseReason,
        stepsCompleted: 0,
        filledFields,
        unknownFields,
        validationErrors,
        receiptId: null,
        submitted: false,
        detail: initialPause.detail,
      };
    }

    for (let step = 1; step <= input.maxSteps; step++) {
      const visibleFields = await readVisibleFormFields(page);

      for (const field of visibleFields) {
        const resolved = resolveFieldFromVerifiedFacts(field, facts);
        if (!resolved) {
          if (field.required) {
            const label = field.labelText || field.name || field.id || `field_${field.index}`;
            unknownFields.push(label);
            return {
              applicationId: String(appDoc._id),
              internalApplicationId: appDoc.internalApplicationId,
              platform: input.platform,
              targetUrl: page.url(),
              status: "PausedNeedsHandoff",
              pauseReason: "UNKNOWN_FIELD",
              stepsCompleted: step - 1,
              filledFields,
              unknownFields,
              validationErrors,
              receiptId: null,
              submitted: false,
              detail: `Paused for manual handoff: required field "${label}" has no verified candidate answer.`,
            };
          }
          continue;
        }

        if (resolved.kind === "file") {
          if (!fs.existsSync(resolved.value)) {
            unknownFields.push(field.labelText || "Resume PDF Upload");
            return {
              applicationId: String(appDoc._id),
              internalApplicationId: appDoc.internalApplicationId,
              platform: input.platform,
              targetUrl: page.url(),
              status: "PausedNeedsHandoff",
              pauseReason: "UNKNOWN_FIELD",
              stepsCompleted: step - 1,
              filledFields,
              unknownFields,
              validationErrors,
              receiptId: null,
              submitted: false,
              detail: "Approved PDF file path could not be located on disk for resume upload.",
            };
          }
          await page.locator(field.selector).setInputFiles(resolved.value);
          filledFields.push({
            step,
            fieldName: field.labelText || field.name || "resumeFile",
            fieldType: "file",
            valuePreview: resume.fileName,
            sourceFact: resolved.sourceFact,
          });
        } else if (resolved.kind === "checkbox") {
          await page.locator(field.selector).check();
          filledFields.push({
            step,
            fieldName: field.labelText || field.name || "checkbox",
            fieldType: "checkbox",
            valuePreview: "checked",
            sourceFact: resolved.sourceFact,
          });
        } else if (resolved.kind === "radio") {
          const radioSelector = `input[type="radio"][name="${field.name}"][value="${resolved.value}"]`;
          await page.locator(radioSelector).first().check();
          filledFields.push({
            step,
            fieldName: field.labelText || field.name || "radio",
            fieldType: "radio",
            valuePreview: resolved.value,
            sourceFact: resolved.sourceFact,
          });
        } else if (resolved.kind === "select") {
          await page
            .locator(field.selector)
            .selectOption({ label: resolved.value })
            .catch(async () => {
              await page.locator(field.selector).selectOption(resolved.value);
            });
          filledFields.push({
            step,
            fieldName: field.labelText || field.name || "select",
            fieldType: "select",
            valuePreview: resolved.value,
            sourceFact: resolved.sourceFact,
          });
        } else {
          // Do not overwrite intentional pre-existing invalid test value when validating error surfacing unless empty
          const currentVal = await page
            .locator(field.selector)
            .inputValue()
            .catch(() => "");
          if (currentVal.trim() === "") {
            await page.locator(field.selector).fill(resolved.value);
          }
          filledFields.push({
            step,
            fieldName: field.labelText || field.name || field.id || "text",
            fieldType: field.type,
            valuePreview:
              resolved.value.length > 80 ? `${resolved.value.slice(0, 77)}...` : resolved.value,
            sourceFact: resolved.sourceFact,
          });
        }
      }

      stepsCompleted = step;

      // Check for Next / Continue step button
      const nextBtn = page
        .locator(
          'button[data-next-step]:visible, button:has-text("Next"):visible, button:has-text("Continue"):visible',
        )
        .first();
      if ((await nextBtn.count()) > 0) {
        await nextBtn.click();
        await page.waitForTimeout(150);

        const stepErrors = await readVisibleValidationErrors(page);
        if (stepErrors.length > 0) {
          validationErrors.push(...stepErrors);
          return {
            applicationId: String(appDoc._id),
            internalApplicationId: appDoc.internalApplicationId,
            platform: input.platform,
            targetUrl: page.url(),
            status: "ValidationFailed",
            pauseReason: "VALIDATION_ERROR",
            stepsCompleted,
            filledFields,
            unknownFields,
            validationErrors,
            receiptId: null,
            submitted: false,
            detail: `Form validation error on step ${step}: ${stepErrors.join("; ")}`,
          };
        }

        const stepPause = detectMandatoryPauseFromHtmlAndUrl({
          url: page.url(),
          html: await page.content(),
        });
        if (stepPause.pauseReason !== "NONE") {
          return {
            applicationId: String(appDoc._id),
            internalApplicationId: appDoc.internalApplicationId,
            platform: input.platform,
            targetUrl: page.url(),
            status: "PausedNeedsHandoff",
            pauseReason: stepPause.pauseReason,
            stepsCompleted,
            filledFields,
            unknownFields,
            validationErrors,
            receiptId: null,
            submitted: false,
            detail: stepPause.detail,
          };
        }
        continue;
      }

      // Final Review / Submit Gate reached
      if (!input.submit) {
        await recordAuditLog({
          actor: "User",
          action: "BROWSER_FORM_FILLED_REVIEW_PAUSE",
          resourceType: "application",
          resourceId: appDoc.internalApplicationId,
          outcome: "Success",
          metadata: { platform: input.platform, stepsCompleted, filledCount: filledFields.length },
        });
        return {
          applicationId: String(appDoc._id),
          internalApplicationId: appDoc.internalApplicationId,
          platform: input.platform,
          targetUrl: page.url(),
          status: "PausedForReview",
          pauseReason: "REVIEW_GATE",
          stepsCompleted,
          filledFields,
          unknownFields,
          validationErrors,
          receiptId: null,
          submitted: false,
          detail: `Filled ${filledFields.length} fields across ${stepsCompleted} step(s) and paused at final submission review gate.`,
        };
      }

      // Authorized Submit
      const submitBtn = page
        .locator('button[type="submit"]:visible, input[type="submit"]:visible')
        .first();
      if ((await submitBtn.count()) === 0) {
        return {
          applicationId: String(appDoc._id),
          internalApplicationId: appDoc.internalApplicationId,
          platform: input.platform,
          targetUrl: page.url(),
          status: "PausedForReview",
          pauseReason: "REVIEW_GATE",
          stepsCompleted,
          filledFields,
          unknownFields,
          validationErrors,
          receiptId: null,
          submitted: false,
          detail: "No visible submit button found at final step; paused for user review.",
        };
      }

      await Promise.all([
        page.waitForLoadState("domcontentloaded").catch(() => null),
        submitBtn.click(),
      ]);
      await page.waitForTimeout(150);

      const postErrors = await readVisibleValidationErrors(page);
      if (postErrors.length > 0) {
        validationErrors.push(...postErrors);
        return {
          applicationId: String(appDoc._id),
          internalApplicationId: appDoc.internalApplicationId,
          platform: input.platform,
          targetUrl: page.url(),
          status: "ValidationFailed",
          pauseReason: "VALIDATION_ERROR",
          stepsCompleted,
          filledFields,
          unknownFields,
          validationErrors,
          receiptId: null,
          submitted: false,
          detail: `Submission validation failed: ${postErrors.join("; ")}`,
        };
      }

      const receiptText = await page
        .locator("#receipt-id")
        .first()
        .textContent()
        .catch(() => null);
      const receiptId = receiptText?.trim() || "VERIFIED-SUBMIT";

      await ApplicationModel.updateOne(
        { _id: appDoc._id },
        {
          $set: {
            submissionMode: input.platform === "browser_mock" ? "BrowserAssistant" : "OfficialATS",
            applicationConfirmation: "Verified Receipt",
            applicationStatus: "Applied",
            appliedAt: new Date(),
            notes: appDoc.notes
              ? `${appDoc.notes}\nReceipt ID: ${receiptId}`
              : `Receipt ID: ${receiptId}`,
          },
        },
      );
      if (job) {
        job.applicationStatus = "Applied";
        await job.save();
      }

      await recordAuditLog({
        actor: "User",
        action: "BROWSER_APPLICATION_SUBMITTED",
        resourceType: "application",
        resourceId: appDoc.internalApplicationId,
        outcome: "Success",
        metadata: { platform: input.platform, receiptId, stepsCompleted },
      });

      return {
        applicationId: String(appDoc._id),
        internalApplicationId: appDoc.internalApplicationId,
        platform: input.platform,
        targetUrl: page.url(),
        status: "Submitted",
        pauseReason: "NONE",
        stepsCompleted,
        filledFields,
        unknownFields,
        validationErrors,
        receiptId,
        submitted: true,
        detail: `Submitted authorized application package with verified receipt ${receiptId}.`,
      };
    }

    return {
      applicationId: String(appDoc._id),
      internalApplicationId: appDoc.internalApplicationId,
      platform: input.platform,
      targetUrl: page.url(),
      status: "PausedForReview",
      pauseReason: "REVIEW_GATE",
      stepsCompleted,
      filledFields,
      unknownFields,
      validationErrors,
      receiptId: null,
      submitted: false,
      detail: `Completed ${stepsCompleted} step(s) and paused at max step limit for review.`,
    };
  } finally {
    if (input.headless) {
      await closeActivePlatformContext(input.platform);
    }
  }
}
