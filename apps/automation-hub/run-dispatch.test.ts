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
  const fixedNow = new Date(2026, 11, 6, 16, 34, 0);

  it("accepts bookmyshow and redbus without any env gate", () => {
    expect(resolveRunRequest({ platform: "bookmyshow" }, fixedNow)).toEqual({
      platform: "bookmyshow",
    });
    expect(
      resolveRunRequest({ platform: "redbus", params: { travelDate: "Tomorrow" } }, fixedNow)
    ).toEqual({
      platform: "redbus",
    });
  });

  it("rejects invalid platforms with HTTP 400", () => {
    expect(resolveRunRequest({ platform: "fake" }, fixedNow)).toEqual({
      error: "Invalid platform. Must be 'bookmyshow' or 'redbus'.",
      status: 400,
    });
    expect(resolveRunRequest({}, fixedNow)).toEqual({
      error: "Invalid platform. Must be 'bookmyshow' or 'redbus'.",
      status: 400,
    });
  });

  it("rejects past or invalid dates with HTTP 400", () => {
    expect(
      resolveRunRequest({ platform: "bookmyshow", params: { date: "Yesterday" } }, fixedNow)
    ).toEqual({
      error: "Selected date has already passed or is invalid. Choose Today or a future date.",
      status: 400,
    });
    expect(
      resolveRunRequest({ platform: "redbus", params: { travelDate: "2026-12-01" } }, fixedNow)
    ).toEqual({
      error: "Selected date has already passed or is invalid. Choose Today or a future date.",
      status: 400,
    });
  });
});
