import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  extractPdfTextFromBuffer,
  MAX_RESUME_PDF_BYTES,
  validatePdfBuffer,
} from "../src/agents/resume/pdfExtractor.js";
import { parseResumeTextLocally } from "../src/agents/resume/localResumeParser.js";

/**
 * Builds a minimal, spec-valid single-page PDF 1.4 buffer containing selectable text lines.
 */
function buildMinimalPdfBuffer(lines: string[]): Buffer {
  const escaped = lines.map((l) =>
    l.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)"),
  );
  const textOps = escaped
    .map((line, idx) => (idx === 0 ? `(${line}) Tj` : `T* (${line}) Tj`))
    .join("\n");
  const streamContent = `BT\n/F1 11 Tf\n14 TL\n50 750 Td\n${textOps}\nET`;

  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, "utf8")} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "utf8");
}

let app: ReturnType<(typeof import("../src/app.js"))["createApp"]>;
const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/careerpilot_phase2_resume_test";

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  process.env.MONGO_URI = TEST_MONGO_URI;
  process.env.JWT_SECRET = "test-jwt-secret-key-minimum-32-characters";
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

  const { connectDatabase } = await import("../src/config/db.js");
  await connectDatabase(TEST_MONGO_URI);
  await mongoose.connection.dropDatabase();

  const mod = await import("../src/app.js");
  app = mod.createApp();
});

afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
  const uploadDir = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../data/resumes",
  );
  await fs.rm(uploadDir, { recursive: true, force: true }).catch(() => undefined);
});

describe("Phase 2 Resume Intelligence", () => {
  it("rejects empty, oversized, wrong-MIME, and non-PDF magic-byte buffers", () => {
    expect(() => validatePdfBuffer(Buffer.alloc(0), "application/pdf")).toThrow(/empty/i);
    expect(() => validatePdfBuffer(Buffer.from("%PDF-1.4\n"), "text/plain")).toThrow(
      /application\/pdf/i,
    );
    expect(() => validatePdfBuffer(Buffer.from("MZ-fake-executable"), "application/pdf")).toThrow(
      /magic-byte/i,
    );
    expect(() =>
      validatePdfBuffer(Buffer.alloc(MAX_RESUME_PDF_BYTES + 1, 0x25), "application/pdf"),
    ).toThrow(/5 MB/i);
  });

  it("extracts text from a real PDF and separates employment from projects without fabrication", async () => {
    const pdfBuf = buildMinimalPdfBuffer([
      "Aarav Sharma",
      "aarav.sharma@example.com | +91 9876543210",
      "https://github.com/aaravsharma https://linkedin.com/in/aaravsharma",
      "Skills",
      "React, TypeScript, Node.js, Express, MongoDB, Docker",
      "Work Experience",
      "Full Stack Developer - Acme Systems (2023 - Present)",
      "- Built REST APIs in Node.js and Express",
      "Projects",
      "CareerPilot Personal Assistant https://github.com/aaravsharma/careerpilot",
      "- Built MongoDB schema and React UI",
      "Education",
      "B.Tech Computer Science 2022",
    ]);

    const extracted = await extractPdfTextFromBuffer(pdfBuf, "application/pdf");
    expect(extracted.rawText).toContain("Aarav Sharma");
    expect(extracted.extractionWarning).toBeNull();

    const parsed = parseResumeTextLocally(extracted.rawText);
    expect(parsed.personalDetails.fullName).toBe("Aarav Sharma");
    expect(parsed.personalDetails.email).toBe("aarav.sharma@example.com");
    expect(parsed.links.githubUrl).toContain("github.com/aaravsharma");
    expect(parsed.links.linkedinUrl).toContain("linkedin.com/in/aaravsharma");
    expect(parsed.skillsByCategory.frontend).toContain("React");
    expect(parsed.skillsByCategory.backend).toContain("Node.js");
    expect(parsed.skillsByCategory.database).toContain("MongoDB");
    expect(parsed.skillsByCategory.deployment).toContain("Docker");
    expect(parsed.professionalExperience).toHaveLength(1);
    expect(parsed.professionalExperience[0]?.company).toContain("Acme Systems");
    expect(parsed.projectsAndAchievements).toHaveLength(1);
    expect(parsed.projectsAndAchievements[0]?.name).toContain("CareerPilot");
  });

  it("supports uploading versions, enforcing single active resume, and blocking delete of active version", async () => {
    const pdf1 = buildMinimalPdfBuffer(["Candidate One", "c1@example.com", "React, Node.js"]);
    const pdf2 = buildMinimalPdfBuffer(["Candidate One", "c1@example.com", "TypeScript, MongoDB"]);

    const res1 = await request(app)
      .post("/api/v1/resumes/upload")
      .field("versionLabel", "v1-node")
      .attach("resume", pdf1, { filename: "resume-v1.pdf", contentType: "application/pdf" });
    expect(res1.status).toBe(201);
    expect(res1.body.data.versionLabel).toBe("v1-node");
    expect(res1.body.data.isActiveApproved).toBe(false);

    const res2 = await request(app)
      .post("/api/v1/resumes/upload")
      .field("versionLabel", "v2-ts")
      .attach("resume", pdf2, { filename: "resume-v2.pdf", contentType: "application/pdf" });
    expect(res2.status).toBe(201);

    const id1 = res1.body.data._id as string;
    const id2 = res2.body.data._id as string;

    const act1 = await request(app).post(`/api/v1/resumes/${id1}/activate`);
    expect(act1.status).toBe(200);
    expect(act1.body.data.isActiveApproved).toBe(true);
    expect(act1.body.data.verificationStatus).toBe("Approved");

    const delActive = await request(app).delete(`/api/v1/resumes/${id1}`);
    expect(delActive.status).toBe(400);
    expect(delActive.body.error.code).toBe("CANNOT_DELETE_ACTIVE_RESUME");

    const act2 = await request(app).post(`/api/v1/resumes/${id2}/activate`);
    expect(act2.status).toBe(200);
    expect(act2.body.data.isActiveApproved).toBe(true);

    const listRes = await request(app).get("/api/v1/resumes");
    const activeCount = (listRes.body.data as Array<{ isActiveApproved: boolean }>).filter(
      (r) => r.isActiveApproved,
    ).length;
    expect(activeCount).toBe(1);

    const patchRes = await request(app).patch(`/api/v1/resumes/${id1}`).send({
      versionLabel: "v1-node-edited",
      verificationStatus: "Approved",
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.versionLabel).toBe("v1-node-edited");
    expect(patchRes.body.data.verificationStatus).toBe("Approved");

    const delInactive = await request(app).delete(`/api/v1/resumes/${id1}`);
    expect(delInactive.status).toBe(200);
  });

  it("rejects corrupted PDF files with 400 validation error instead of 500", async () => {
    const corruptPdf = Buffer.from("%PDF-1.4\nthis-is-not-valid-pdf-objects", "utf8");
    const res = await request(app)
      .post("/api/v1/resumes/upload")
      .attach("resume", corruptPdf, { filename: "corrupt.pdf", contentType: "application/pdf" });

    expect(res.status).toBe(400);
    expect(["CORRUPT_PDF", "PDF_EXTRACTION_FAILED"]).toContain(res.body.error.code);
  });
});
