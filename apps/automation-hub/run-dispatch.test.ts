import { describe, expect, it } from "vitest";
import { isValidPlatform, resolveRunRequest } from "./run-dispatch.js";

describe("isValidPlatform", () => {
  it("accepts bookmyshow and redbus", () => {
    expect(isValidPlatform("bookmyshow")).toBe(true);
    expect(isValidPlatform("redbus")).toBe(true);
  });

  it("rejects unknown or missing platforms", () => {
    expect(isValidPlatform("irctc")).toBe(false);
    expect(isValidPlatform("mock")).toBe(false);
    expect(isValidPlatform("")).toBe(false);
    expect(isValidPlatform(undefined)).toBe(false);
  });
});

describe("resolveRunRequest (/api/run dispatch)", () => {
  it("accepts bookmyshow and redbus without any env gate", () => {
    expect(resolveRunRequest({ platform: "bookmyshow" })).toEqual({ platform: "bookmyshow" });
    expect(resolveRunRequest({ platform: "redbus" })).toEqual({ platform: "redbus" });
  });

  it("rejects invalid platforms with HTTP 400", () => {
    expect(resolveRunRequest({ platform: "fake" })).toEqual({
      error: "Invalid platform. Must be 'bookmyshow' or 'redbus'.",
      status: 400,
    });
    expect(resolveRunRequest({})).toEqual({
      error: "Invalid platform. Must be 'bookmyshow' or 'redbus'.",
      status: 400,
    });
  });
});
