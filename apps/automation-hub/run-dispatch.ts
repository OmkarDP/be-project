import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { parseTargetDate } = require("../../playwright/runners/time-utils.cjs") as {
  parseTargetDate: (
    dateInput: string | undefined | null,
    now?: Date
  ) => { valid: boolean; isPastDate?: boolean; reason?: string };
};

export interface RunRequest {
  platform?: string;
  params?: {
    date?: string;
    travelDate?: string;
  };
}

export type Platform = "bookmyshow" | "redbus";

export function isValidPlatform(platform: unknown): platform is Platform {
  return platform === "bookmyshow" || platform === "redbus";
}

/**
 * Validate the /api/run request (platform and optional date) and return the resolved platform,
 * or an error payload with HTTP status code.
 */
export function resolveRunRequest(
  body: RunRequest,
  now = new Date()
): { platform: Platform } | { error: string; status: number } {
  if (!isValidPlatform(body.platform)) {
    return { error: "Invalid platform. Must be 'bookmyshow' or 'redbus'.", status: 400 };
  }

  const rawDate = body.params?.date ?? body.params?.travelDate;
  if (rawDate !== undefined && String(rawDate).trim() !== "") {
    const dateCheck = parseTargetDate(String(rawDate), now);
    if (!dateCheck.valid || dateCheck.isPastDate) {
      return {
        error: "Selected date has already passed or is invalid. Choose Today or a future date.",
        status: 400,
      };
    }
  }

  return { platform: body.platform };
}
