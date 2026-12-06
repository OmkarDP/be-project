export interface RunRequest {
  platform?: string;
}

export type Platform = "bookmyshow" | "redbus";

export function isValidPlatform(platform: unknown): platform is Platform {
  return platform === "bookmyshow" || platform === "redbus";
}

/**
 * Validate the /api/run request and return the resolved platform,
 * or an error payload with HTTP status code.
 */
export function resolveRunRequest(
  body: RunRequest
): { platform: Platform } | { error: string; status: number } {
  if (!isValidPlatform(body.platform)) {
    return { error: "Invalid platform. Must be 'bookmyshow' or 'redbus'.", status: 400 };
  }

  return { platform: body.platform };
}
