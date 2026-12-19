import request from "supertest";
import { app, createApp } from "./index";
import { env } from "./config/env";

describe("backend HTTP routes", () => {
  it("reports service health", async () => {
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: "ok",
      service: "truestub-backend",
    });
  });
});

describe("CORS configuration", () => {
  const allowedOrigin = env.CORS_ORIGINS[0];
  const disallowedOrigin = "https://disallowed-origin.example.com";

  const corsApp = createApp({
    corsOrigins: [allowedOrigin],
  });

  it("sends CORS headers for allowed origins", async () => {
    const response = await request(corsApp)
      .get("/health")
      .set("Origin", allowedOrigin);

    expect(response.status).toBe(200);
    expect(response.headers["access-control-allow-origin"]).toBe(allowedOrigin);
    expect(response.headers["access-control-allow-credentials"]).toBe("true");
    expect(response.headers["vary"]).toContain("Origin");
  });

  it("does not send CORS headers for disallowed origins", async () => {
    const response = await request(corsApp)
      .get("/health")
      .set("Origin", disallowedOrigin);

    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("handles preflight requests for allowed origins", async () => {
    const response = await request(corsApp)
      .options("/health")
      .set("Origin", allowedOrigin)
      .set("Access-Control-Request-Method", "GET")
      .set("Access-Control-Request-Headers", "Content-Type");

    expect(response.status).toBe(204);
    expect(response.headers["access-control-allow-origin"]).toBe(allowedOrigin);
    expect(response.headers["access-control-allow-methods"]).toBeDefined();
    expect(response.headers["access-control-allow-headers"]).toBeDefined();
  });

  it("rejects preflight requests for disallowed origins", async () => {
    const response = await request(corsApp)
      .options("/health")
      .set("Origin", disallowedOrigin)
      .set("Access-Control-Request-Method", "GET");

    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });
});