import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractText, getDocumentProxy } from "unpdf";
import { AppError } from "../../utils/AppError.js";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_RESUME_STORAGE_DIR = path.resolve(currentDir, "../../../../data/resumes");

export const MAX_RESUME_PDF_BYTES = 5 * 1024 * 1024; // 5 MB
const PDF_MAGIC_HEADER = "%PDF-";

export interface ExtractedPdfResult {
  sha256: string;
  sizeBytes: number;
  rawText: string;
  totalPages: number;
  extractionWarning: string | null;
}

export function validatePdfBuffer(buffer: Buffer, mimeType?: string): void {
  if (!buffer || buffer.length === 0) {
    throw new AppError(400, "INVALID_PDF", "Uploaded file is empty.");
  }

  if (buffer.length > MAX_RESUME_PDF_BYTES) {
    throw new AppError(400, "FILE_TOO_LARGE", "Resume PDF exceeds the 5 MB limit.");
  }

  if (mimeType && mimeType !== "application/pdf") {
    throw new AppError(400, "INVALID_MIME_TYPE", "Only application/pdf files are permitted.");
  }

  const header = buffer.subarray(0, PDF_MAGIC_HEADER.length).toString("ascii");
  if (header !== PDF_MAGIC_HEADER) {
    throw new AppError(
      400,
      "INVALID_PDF_HEADER",
      "File does not have a valid %PDF- magic-byte signature.",
    );
  }
}

export async function extractPdfTextFromBuffer(
  buffer: Buffer,
  mimeType?: string,
): Promise<ExtractedPdfResult> {
  validatePdfBuffer(buffer, mimeType);

  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(new Uint8Array(buffer));
  } catch {
    throw new AppError(
      400,
      "CORRUPT_PDF",
      "Unable to read PDF structure. Please upload a valid, uncorrupted PDF file.",
    );
  }

  try {
    const { totalPages, text } = await extractText(pdf, { mergePages: true });
    const rawText = (typeof text === "string" ? text : "").replace(/\r\n/g, "\n").trim();

    const extractionWarning =
      rawText.length === 0
        ? "No selectable text was found in this PDF (it may be a scanned image). Please verify and fill fields manually."
        : null;

    return {
      sha256,
      sizeBytes: buffer.length,
      rawText,
      totalPages,
      extractionWarning,
    };
  } catch {
    throw new AppError(
      400,
      "PDF_EXTRACTION_FAILED",
      "Failed to extract text from the uploaded PDF. Please verify the file is not corrupted or password-protected.",
    );
  } finally {
    await pdf.loadingTask.destroy();
  }
}

export async function saveResumePdfToDisk(
  buffer: Buffer,
  sha256: string,
  originalName: string,
  storageDir: string = DEFAULT_RESUME_STORAGE_DIR,
): Promise<string> {
  const safeBase = path
    .basename(originalName, path.extname(originalName))
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 60);
  await fs.mkdir(storageDir, { recursive: true });
  const filePath = path.join(storageDir, `${Date.now()}-${sha256.slice(0, 12)}-${safeBase}.pdf`);
  await fs.writeFile(filePath, buffer);
  return filePath;
}
