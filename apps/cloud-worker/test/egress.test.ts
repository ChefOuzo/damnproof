import { describe, expect, it } from "vitest";
import { isUnsafeResolvedHost } from "../src/egress.js";

function dnsFetch(addresses: string[]): typeof fetch {
  return async () => new Response(JSON.stringify({ Answer: addresses.map((data) => ({ data })) }), { status: 200 });
}

describe("host resolution egress guard", () => {
  it("fails closed for private DNS answers", async () => {
    expect(await isUnsafeResolvedHost("example.test", dnsFetch(["10.0.0.4"]))).toBe(true);
  });
  it("allows a public DNS answer", async () => {
    expect(await isUnsafeResolvedHost("example.test", dnsFetch(["93.184.216.34"]))).toBe(false);
  });
  it("allows a public IPv6 DNS answer", async () => {
    expect(await isUnsafeResolvedHost("example.test", dnsFetch(["2606:50c0:8001::154"]))).toBe(false);
  });
  it("fails closed for private IPv6 DNS answers", async () => {
    expect(await isUnsafeResolvedHost("example.test", dnsFetch(["fd00::4"]))).toBe(true);
  });
  it("fails closed when DNS is unavailable", async () => {
    expect(await isUnsafeResolvedHost("example.test", async () => { throw new Error("offline"); })).toBe(true);
  });
  it("invokes the Worker fetch binding with globalThis", async () => {
    const fetchWithBinding = function(this: unknown) {
      expect(this).toBe(globalThis);
      return Promise.resolve(new Response(JSON.stringify({ Answer: [{ data: "93.184.216.34" }] }), { status: 200 }));
    } as typeof fetch;
    expect(await isUnsafeResolvedHost("example.test", fetchWithBinding)).toBe(false);
  });
});
