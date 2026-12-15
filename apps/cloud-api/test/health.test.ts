import { describe, expect, it } from "vitest";
import worker from "../src/index.js";

const db = { prepare: () => ({ bind() { return this; }, async first() { return { ok: 1 }; }, async run() { return { success: true }; }, async all() { return { results: [] }; } }) };

describe("cloud API foundation", () => {
  it("serves health without exposing bindings", async () => {
    const response = await worker.fetch(new Request("https://api.example/health"), { DB: db as never, ENVIRONMENT: "test" });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok", service: "damnproof-api", environment: "test" });
  });

  it("reports readiness from D1", async () => {
    const response = await worker.fetch(new Request("https://api.example/ready"), { DB: db as never, ENVIRONMENT: "test" });
    expect(response.status).toBe(200);
    expect((await response.json()).status).toBe("ready");
  });
});
