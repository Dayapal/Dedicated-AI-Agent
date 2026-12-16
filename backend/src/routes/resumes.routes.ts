import fs from "node:fs/promises";
import mongoose from "mongoose";
import multer from "multer";
import { Router, type NextFunction, type Request, type Response } from "express";
import { updateResumeSchema, type ResumeDto } from "@careerpilot/shared";
import { getOrCreateLocalOwner } from "../models/User.js";
import { ResumeModel, type ResumeDocument } from "../models/Resume.js";
import {
  extractPdfTextFromBuffer,
  MAX_RESUME_PDF_BYTES,
  saveResumePdfToDisk,
} from "../agents/resume/pdfExtractor.js";
import { parseResumeTextLocally } from "../agents/resume/localResumeParser.js";
import { validateRequest } from "../middleware/validate.js";
import { AppError } from "../utils/AppError.js";
import { sendSuccess } from "../utils/apiResponse.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_RESUME_PDF_BYTES, files: 1 },
});

function toResumeDto(doc: ResumeDocument): ResumeDto {
  return {
    _id: String(doc._id),
    versionLabel: doc.versionLabel,
    fileName: doc.fileName,
    fileSizeBytes: doc.fileSizeBytes,
    fileSha256: doc.fileSha256,
    extractedRawText: doc.extractedRawText,
    structuredData: doc.structuredData,
    verificationStatus: doc.verificationStatus,
    isActiveApproved: doc.isActiveApproved,
    parseSource: doc.parseSource,
    extractionWarning: doc.extractionWarning,
    approvedAt: doc.approvedAt ? doc.approvedAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function assertObjectId(id: string | string[] | undefined): string {
  if (typeof id !== "string" || !mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(400, "INVALID_ID", "Invalid resume identifier.");
  }
  return id;
}

export const resumesRouter = Router();

resumesRouter.get("/", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const docs = await ResumeModel.find({ userId: owner._id }).sort({ createdAt: -1 });
    return sendSuccess(res, docs.map(toResumeDto));
  } catch (err) {
    next(err);
  }
});

resumesRouter.post(
  "/upload",
  upload.single("resume"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.file) {
        throw new AppError(400, "FILE_REQUIRED", "Please select a PDF file under field 'resume'.");
      }

      const owner = await getOrCreateLocalOwner();
      const extracted = await extractPdfTextFromBuffer(req.file.buffer, req.file.mimetype);
      const structuredData = parseResumeTextLocally(extracted.rawText);

      const requestedLabel =
        typeof req.body?.versionLabel === "string" ? req.body.versionLabel.trim() : "";
      if (requestedLabel.length > 80) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "Version label must be 80 characters or fewer.",
        );
      }
      const existingCount = await ResumeModel.countDocuments({ userId: owner._id });
      const versionLabel =
        requestedLabel || `v${existingCount + 1}-${Date.now().toString().slice(-4)}`;

      const storagePath = await saveResumePdfToDisk(
        req.file.buffer,
        extracted.sha256,
        req.file.originalname,
      );

      const created = await ResumeModel.create({
        userId: owner._id,
        versionLabel,
        fileName: req.file.originalname,
        storagePath,
        fileSha256: extracted.sha256,
        fileSizeBytes: extracted.sizeBytes,
        extractedRawText: extracted.rawText,
        structuredData,
        verificationStatus: "Pending Review",
        isActiveApproved: false,
        parseSource: "local-deterministic",
        extractionWarning: extracted.extractionWarning,
      });

      return sendSuccess(res, toResumeDto(created), 201);
    } catch (err) {
      next(err);
    }
  },
);

resumesRouter.patch(
  "/:id",
  validateRequest({ body: updateResumeSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = assertObjectId(req.params.id);
      const owner = await getOrCreateLocalOwner();
      const resume = await ResumeModel.findOne({ _id: id, userId: owner._id });

      if (!resume) {
        throw new AppError(404, "RESUME_NOT_FOUND", "Resume version not found.");
      }

      if (req.body.versionLabel !== undefined) {
        resume.versionLabel = req.body.versionLabel;
      }
      if (req.body.structuredData !== undefined) {
        resume.structuredData = req.body.structuredData;
      }
      if (req.body.verificationStatus !== undefined) {
        resume.verificationStatus = req.body.verificationStatus;
        if (req.body.verificationStatus === "Approved") {
          resume.approvedAt = resume.approvedAt ?? new Date();
        } else {
          resume.isActiveApproved = false;
        }
      }

      await resume.save();
      return sendSuccess(res, toResumeDto(resume));
    } catch (err) {
      next(err);
    }
  },
);

resumesRouter.post("/:id/activate", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = assertObjectId(req.params.id);
    const owner = await getOrCreateLocalOwner();
    const target = await ResumeModel.findOne({ _id: id, userId: owner._id });

    if (!target) {
      throw new AppError(404, "RESUME_NOT_FOUND", "Resume version not found.");
    }

    await ResumeModel.updateMany(
      { userId: owner._id, isActiveApproved: true, _id: { $ne: target._id } },
      { $set: { isActiveApproved: false } },
    );

    target.verificationStatus = "Approved";
    target.isActiveApproved = true;
    target.approvedAt = new Date();
    await target.save();

    return sendSuccess(res, toResumeDto(target));
  } catch (err) {
    next(err);
  }
});

resumesRouter.delete("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = assertObjectId(req.params.id);
    const owner = await getOrCreateLocalOwner();
    const target = await ResumeModel.findOne({ _id: id, userId: owner._id });

    if (!target) {
      throw new AppError(404, "RESUME_NOT_FOUND", "Resume version not found.");
    }

    if (target.isActiveApproved) {
      throw new AppError(
        400,
        "CANNOT_DELETE_ACTIVE_RESUME",
        "Cannot delete the currently active approved resume. Activate another version first.",
      );
    }

    await ResumeModel.deleteOne({ _id: target._id });
    await fs.unlink(target.storagePath).catch(() => undefined);

    return sendSuccess(res, { deletedId: String(target._id) });
  } catch (err) {
    next(err);
  }
});
