import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fetchGreenhouseBoardJobs } from "../src/agents/discovery/greenhouseAdapter.js";
import { parseJobAlertContent } from "../src/agents/discovery/jobAlertParser.js";
import {
  discoverJobsFromSources,
  verifyJobAvailabilityById,
} from "../src/agents/discovery/jobDiscoveryService.js";
import { extractJsonLdJobPostingsFromHtml } from "../src/agents/discovery/jsonLdCareerParser.js";
import { fetchLeverPostings } from "../src/agents/discovery/leverAdapter.js";
import { JobModel } from "../src/models/Job.js";
import { getOrCreateLocalOwner, UserModel } from "../src/models/User.js";
import { isScrapingProhibitedUrl, validateSafePublicHttpUrl } from "../src/utils/urlSecurity.js";

const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/careerpilot_phase4_jobs_test";
let app: ReturnType<(typeof import("../src/app.js"))["createApp"]>;

const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];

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

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
});

afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

describe("Phase 4 Job Discovery, Normalization, Security & Deduplication", () => {
  it("blocks SSRF private/loopback URLs and identifies ToS-restricted scraping hosts", async () => {
    await expect(validateSafePublicHttpUrl("http://127.0.0.1:4000/secret")).rejects.toThrow(
      /blocked/i,
    );
    await expect(
      validateSafePublicHttpUrl("http://169.254.169.254/latest/meta-data"),
    ).rejects.toThrow(/blocked/i);
    await expect(validateSafePublicHttpUrl("http://localhost:27017")).rejects.toThrow(/blocked/i);
    await expect(validateSafePublicHttpUrl("file:///etc/passwd")).rejects.toThrow(/http/i);
    await expect(
      validateSafePublicHttpUrl("https://rebind.example.com", async () => [
        { address: "10.0.0.8", family: 4 },
      ]),
    ).rejects.toThrow(/blocked/i);

    const safe = await validateSafePublicHttpUrl(
      "https://boards-api.greenhouse.io/v1/boards/acme/jobs",
      publicLookup,
    );
    expect(safe.hostname).toBe("boards-api.greenhouse.io");

    expect(isScrapingProhibitedUrl("https://www.linkedin.com/jobs/view/123")).toBe(true);
    expect(isScrapingProhibitedUrl("https://www.naukri.com/job-listings-123")).toBe(true);
    expect(isScrapingProhibitedUrl("https://www.google.com/search?q=jobs")).toBe(true);
    expect(isScrapingProhibitedUrl("https://boards.greenhouse.io/acme/jobs/1")).toBe(false);
  });

  it("normalizes Greenhouse, Lever, JSON-LD Career Pages, and Job Alert EML content accurately", async () => {
    const ghFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          jobs: [
            {
              id: 901,
              title: "Full Stack Engineer",
              updated_at: "2026-12-01T10:00:00Z",
              absolute_url: "https://boards.greenhouse.io/acme/jobs/901?gh_src=abc",
              location: { name: "Remote - India" },
              content:
                "<p>We need 3-5 years of experience with React, TypeScript, Node.js, and MongoDB.</p><ul><li>Build scalable REST APIs</li></ul>",
            },
          ],
          meta: { total: 1 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );

    const ghJobs = await fetchGreenhouseBoardJobs("acme", {
      fetchImpl: ghFetch,
      lookupFn: publicLookup,
    });
    expect(ghJobs).toHaveLength(1);
    expect(ghJobs[0]?.jobSource).toBe("Greenhouse");
    expect(ghJobs[0]?.workMode).toBe("Remote");
    expect(ghJobs[0]?.requiredExperienceDisplay).toBe("3–5 years");
    expect(ghJobs[0]?.salaryDisplay).toBe("Not Disclosed");
    expect(ghJobs[0]?.originalJobUrl).toBe("https://boards.greenhouse.io/acme/jobs/901");

    const leverFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify([
          {
            id: "lev-55",
            text: "Backend Node.js Developer",
            createdAt: 1764547200000,
            workplaceType: "hybrid",
            hostedUrl: "https://jobs.lever.co/nimbus/lev-55",
            applyUrl: "https://jobs.lever.co/nimbus/lev-55/apply",
            descriptionPlain: "Build services in TypeScript, Express, PostgreSQL, and Docker.",
            categories: { location: "Bengaluru", commitment: "Full-time" },
            salaryRange: { min: 1800000, max: 2400000, currency: "INR", interval: "per-year" },
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );

    const leverJobs = await fetchLeverPostings("nimbus", "us", {
      fetchImpl: leverFetch,
      lookupFn: publicLookup,
    });
    expect(leverJobs).toHaveLength(1);
    expect(leverJobs[0]?.jobSource).toBe("Lever");
    expect(leverJobs[0]?.workMode).toBe("Hybrid");
    expect(leverJobs[0]?.employmentType).toBe("Full-time");
    expect(leverJobs[0]?.minSalary).toBe(1800000);
    expect(leverJobs[0]?.salaryCurrency).toBe("INR");

    const html = `
      <html><head>
      <script type="application/ld+json">
        {
          "@context": "https://schema.org",
          "@type": "JobPosting",
          "title": "Platform Engineer",
          "hiringOrganization": { "name": "CloudCraft", "sameAs": "https://cloudcraft.example.com" },
          "jobLocationType": "TELECOMMUTE",
          "employmentType": "FULL_TIME",
          "datePosted": "2026-12-10",
          "description": "<p>Work with Kubernetes, Docker, and Node.js.</p>"
        }
      </script>
      </head></html>
    `;
    const jsonLdJobs = extractJsonLdJobPostingsFromHtml(
      html,
      "https://cloudcraft.example.com/jobs/platform",
    );
    expect(jsonLdJobs).toHaveLength(1);
    expect(jsonLdJobs[0]?.companyName).toBe("CloudCraft");
    expect(jsonLdJobs[0]?.workMode).toBe("Remote");

    const emlAlert = [
      "Subject: Daily LinkedIn Job Alert",
      "From: alerts@example.com",
      "",
      "Senior React Engineer | FinStack | Remote https://finstack.example.com/jobs/10",
      "Node.js Backend Developer | PayGrid | Pune https://paygrid.example.com/jobs/22",
    ].join("\n");
    const alertJobs = parseJobAlertContent({ source: "LinkedIn", content: emlAlert });
    expect(alertJobs).toHaveLength(2);
    expect(alertJobs[0]?.companyName).toBe("FinStack");
    expect(alertJobs[1]?.jobLocation).toBe("Pune");
  });

  it("deduplicates repeated imports, allows multiple URL-less manual imports, and filters cleanly", async () => {
    // Two manual imports without URLs must not collide on partial unique originalJobUrl index
    const manualNoUrl1 = await request(app).post("/api/v1/jobs/import-manual").send({
      companyName: "Alpha Tech",
      jobTitle: "Frontend Developer",
      jobLocation: "Bengaluru",
      jobDescription: "React and TypeScript developer needed.",
      fetchUrlMetadata: false,
    });
    expect(manualNoUrl1.status).toBe(201);
    expect(manualNoUrl1.body.data.job.originalJobUrl).toBe("Not Available");
    expect(manualNoUrl1.body.data.job.salaryDisplay).toBe("Not Disclosed");

    const manualNoUrl2 = await request(app).post("/api/v1/jobs/import-manual").send({
      companyName: "Beta Corp",
      jobTitle: "Backend Developer",
      jobLocation: "Hyderabad",
      jobDescription: "Node.js and MongoDB engineer.",
      fetchUrlMetadata: false,
    });
    expect(manualNoUrl2.status).toBe(201);

    // Importing a LinkedIn URL skips scraping cleanly and stores user-supplied fields
    const linkedinManual = await request(app).post("/api/v1/jobs/import-manual").send({
      originalJobUrl: "https://www.linkedin.com/jobs/view/998877?utm_source=email",
      companyName: "Gamma Systems",
      jobTitle: "Full Stack Engineer",
      jobLocation: "Remote",
      jobSource: "LinkedIn",
      jobDescription: "Full stack TypeScript role with 12 - 18 LPA compensation.",
    });
    expect(linkedinManual.status).toBe(201);
    expect(linkedinManual.body.data.warnings[0]).toMatch(/prohibits scraping/i);
    expect(linkedinManual.body.data.job.originalJobUrl).toBe(
      "https://www.linkedin.com/jobs/view/998877",
    );

    // Re-importing same job with different tracking param merges/updates instead of duplicating
    const duplicateImport = await request(app).post("/api/v1/jobs/import-manual").send({
      originalJobUrl: "https://www.linkedin.com/jobs/view/998877?trk=share",
      companyName: "Gamma Systems",
      jobTitle: "Full Stack Engineer",
      jobLocation: "Remote",
      jobSource: "LinkedIn",
      jobDescription:
        "Full stack TypeScript role with 12 - 18 LPA compensation and Docker + AWS experience.",
    });
    expect(duplicateImport.status).toBe(200);
    expect(duplicateImport.body.data.outcome).toBe("updated");
    expect(duplicateImport.body.data.job.internalJobId).toBe(
      linkedinManual.body.data.job.internalJobId,
    );

    // Multi-job alert import
    const alertRes = await request(app)
      .post("/api/v1/jobs/import-alert")
      .send({
        source: "Naukri",
        content: [
          "Full Stack Developer | Delta Soft | Pune https://delta.example.com/jobs/1",
          "Backend Engineer | Echo Labs | Remote https://echo.example.com/jobs/2",
        ].join("\n"),
      });
    expect(alertRes.status).toBe(201);
    expect(alertRes.body.data.created).toBe(2);

    // List and filter
    const listAll = await request(app).get("/api/v1/jobs");
    expect(listAll.status).toBe(200);
    expect(listAll.body.meta.total).toBe(5);

    const searchRes = await request(app).get("/api/v1/jobs?search=Gamma&workMode=Remote");
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data).toHaveLength(1);
    expect(searchRes.body.data[0].companyName).toBe("Gamma Systems");

    // Patch & verify details
    const jobId = searchRes.body.data[0]._id as string;
    const patchRes = await request(app).patch(`/api/v1/jobs/${jobId}`).send({
      priority: "High",
      notes: "Strong stack alignment",
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.priority).toBe("High");
    expect(patchRes.body.data.notes).toBe("Strong stack alignment");
  });

  it("discovers jobs via mocked ATS batch, verifies availability, and enforces ownership", async () => {
    const owner = await getOrCreateLocalOwner();
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("boards-api.greenhouse.io/v1/boards/acme/jobs/101")) {
        return new Response(JSON.stringify({ id: 101 }), { status: 404 });
      }
      return new Response(
        JSON.stringify({
          jobs: [
            {
              id: 101,
              title: "TypeScript Engineer",
              updated_at: "2026-12-12T08:00:00Z",
              absolute_url: "https://boards.greenhouse.io/acme/jobs/101",
              location: { name: "Remote" },
              content: "<p>TypeScript and Node.js</p>",
            },
          ],
          meta: { total: 1 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const summary = await discoverJobsFromSources(
      owner._id,
      {
        greenhouseBoards: ["acme"],
        leverCompanies: [],
        careerPageUrls: ["https://www.linkedin.com/jobs/view/123"],
      },
      { fetchImpl: mockFetch, lookupFn: publicLookup },
    );

    expect(summary.created).toBe(1);
    expect(summary.errors).toHaveLength(1); // LinkedIn skipped cleanly

    const discoveredId = summary.jobs[0]!._id;
    const availability = await verifyJobAvailabilityById(owner._id, discoveredId, {
      fetchImpl: mockFetch,
      lookupFn: publicLookup,
    });
    expect(availability.job.jobAvailability).toBe("Closed");

    // Ownership guard check
    const otherUser = await UserModel.create({
      email: "other-owner@example.com",
      fullName: "Other Owner",
      role: "owner",
    });
    const otherJob = await JobModel.create({
      userId: otherUser._id,
      internalJobId: "JOB-2026-9999",
      companyName: "Private Co",
      jobTitle: "Private Role",
      jobSource: "ManualImport",
      dedupFingerprint: "private-co::private-role::not-disclosed",
    });

    const forbidden = await request(app).get(`/api/v1/jobs/${otherJob._id}`);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe("FORBIDDEN_JOB_ACCESS");
  });
});
