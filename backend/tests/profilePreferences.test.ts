import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let app: ReturnType<(typeof import("../src/app.js"))["createApp"]>;
const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/careerpilot_phase2_profile_test";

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
});

describe("Phase 2 Candidate Profile & Preferences API", () => {
  it("persists and retrieves verified candidate profile", async () => {
    const initial = await request(app).get("/api/v1/profile");
    expect(initial.status).toBe(200);
    expect(initial.body.data).toBeNull();

    const saveRes = await request(app)
      .put("/api/v1/profile")
      .send({
        fullName: "Aarav Sharma",
        email: "aarav@example.com",
        mobileNumber: "+91 9876543210",
        currentLocation: "Bengaluru",
        totalProfessionalExperienceYears: 3,
        skills: {
          frontend: ["React", "TypeScript"],
          backend: ["Node.js", "Express.js"],
          database: ["MongoDB"],
          deployment: ["Docker"],
          other: [],
        },
        currentCtc: { amount: 1200000, currency: "INR", display: "12 LPA" },
        expectedCtc: { amount: 1800000, currency: "INR", display: "18 LPA" },
        noticePeriodDays: 30,
        availability: "30 days",
        portfolioUrl: "https://aarav.dev",
        linkedinUrl: "https://linkedin.com/in/aarav",
        githubUrl: "https://github.com/aarav",
        workAuthorization: "India Citizen",
      });

    expect(saveRes.status).toBe(200);
    expect(saveRes.body.data.fullName).toBe("Aarav Sharma");
    expect(saveRes.body.data.verifiedAt).toBeTruthy();

    const fetched = await request(app).get("/api/v1/profile");
    expect(fetched.status).toBe(200);
    expect(fetched.body.data.expectedCtc.display).toBe("18 LPA");
  });

  it("rejects preferences when matching weights do not sum to 100 and saves valid preferences", async () => {
    const defaultsRes = await request(app).get("/api/v1/preferences");
    expect(defaultsRes.status).toBe(200);
    expect(defaultsRes.body.data.matchingWeights.skills).toBe(40);
    expect(defaultsRes.body.data.permissions.submitApplication).toBe(false);

    const invalidRes = await request(app)
      .put("/api/v1/preferences")
      .send({
        ...defaultsRes.body.data,
        matchingWeights: { skills: 60, experience: 25, location: 15, role: 10, salary: 10 },
      });
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.error.code).toBe("VALIDATION_ERROR");

    const validRes = await request(app)
      .put("/api/v1/preferences")
      .send({
        ...defaultsRes.body.data,
        preferredRoles: ["Full Stack Developer"],
        preferredLocations: ["Bengaluru", "Remote"],
        minimumMatchingScore: 70,
      });
    expect(validRes.status).toBe(200);
    expect(validRes.body.data.preferredRoles).toEqual(["Full Stack Developer"]);
    expect(validRes.body.data.minimumMatchingScore).toBe(70);
  });
});
