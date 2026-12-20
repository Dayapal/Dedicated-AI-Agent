import request from "supertest";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as dbConfig from "../src/config/db.js";

let app: ReturnType<(typeof import("../src/app.js"))["createApp"]>;

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  process.env.MONGO_URI = "mongodb://127.0.0.1:27017/careerpilot_test";
  process.env.JWT_SECRET = "test-jwt-secret-key-minimum-32-characters";
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

  const mod = await import("../src/app.js");
  app = mod.createApp();
});

describe("API v1 health & system endpoints", () => {
  it("returns 503 degraded when MongoDB is disconnected", async () => {
    const res = await request(app).get("/api/v1/health");
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe("degraded");
    expect(res.body.data.database.status).toBe("disconnected");
  });

  it("returns 200 ok when MongoDB connection is active", async () => {
    const spy = vi
      .spyOn(dbConfig, "getDatabaseHealth")
      .mockReturnValue({ status: "connected", name: "careerpilot_test" });
    const res = await request(app).get("/api/v1/health");
    spy.mockRestore();

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe("ok");
    expect(res.body.data.phase).toBe(11);
    expect(res.body.data.database.status).toBe("connected");
  });

  it("returns 20 planned modules from /api/v1/system/overview", async () => {
    const res = await request(app).get("/api/v1/system/overview");
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.operatingMode).toBe("Review Mode");
    expect(res.body.data.modules).toHaveLength(20);
  });

  it("returns standardized 404 envelope for unknown routes", async () => {
    const res = await request(app).get("/api/v1/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });
});
