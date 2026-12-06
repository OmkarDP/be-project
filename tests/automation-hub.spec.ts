import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";

const TEST_PORT = "4100";
const TEST_BASE_URL = `http://localhost:${TEST_PORT}`;

let serverProcess: ChildProcess | null = null;

async function waitForServer(url: string, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/api/status`);
      if (res.ok) return;
    } catch {
      // Server still starting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for Automation Hub test server at ${url}`);
}

test.describe("Production Automation Hub", () => {
  test.beforeAll(async () => {
    const serverEntry = path.resolve(process.cwd(), "apps/automation-hub/server.ts");
    const tsxCli = path.resolve(process.cwd(), "node_modules/tsx/dist/cli.mjs");

    serverProcess = spawn(process.execPath, [tsxCli, serverEntry], {
      cwd: process.cwd(),
      env: { ...process.env, PORT: TEST_PORT },
      stdio: "pipe",
    });

    await waitForServer(TEST_BASE_URL);
  });

  test.afterAll(async () => {
    if (serverProcess && !serverProcess.killed) {
      serverProcess.kill();
      serverProcess = null;
    }
  });

  test("renders production-only UI without mock/production mode selector", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { name: "Playwright Automation Hub" })).toBeVisible();
    await expect(page.getByText("Production Runner")).toBeVisible();

    // Ensure the mock vs production mode selector is completely gone
    await expect(page.locator("#modeMock")).toHaveCount(0);
    await expect(page.locator("#modeProduction")).toHaveCount(0);
    await expect(page.getByText("Mock Mode")).toHaveCount(0);
    await expect(page.getByText("Production Mode")).toHaveCount(0);

    // WebSocket connects
    await expect(page.locator("#terminalBody")).toContainText("WebSocket connection established.");

    // Target site defaults to BookMyShow production URL
    await expect(page.locator("#targetPill")).toHaveText("https://in.bookmyshow.com");
    await expect(page.locator("#bmsCity")).toHaveValue("Pune");
    await expect(page.locator("#bmsMovie")).toHaveValue("Namit Malhotra's Ramayana");
    await expect(page.locator("#bmsTheater")).toHaveValue("Wakad");
  });

  test("switches between BookMyShow and RedBus forms and updates target site", async ({ page }) => {
    await page.goto("/");

    await page.locator("#tabRedBus").click();
    await expect(page.locator("#formRedBus")).toHaveClass(/active/);
    await expect(page.locator("#formBMS")).not.toHaveClass(/active/);
    await expect(page.locator("#targetPill")).toHaveText("https://www.redbus.in");
    await expect(page.locator("#terminalBody")).toContainText("Switched platform: RedBus");

    // Verify production RedBus defaults
    await expect(page.locator("#rbSource")).toHaveValue("Pune");
    await expect(page.locator("#rbDestination")).toHaveValue("Nagpur");
    await expect(page.locator("#rbDate")).toHaveValue("Tomorrow");
    await expect(page.locator("#rbName")).toHaveValue("Rahul Sharma");

    await page.locator("#tabBMS").click();
    await expect(page.locator("#formBMS")).toHaveClass(/active/);
    await expect(page.locator("#targetPill")).toHaveText("https://in.bookmyshow.com");
  });

  test("validates BookMyShow and RedBus inputs before submitting", async ({ page }) => {
    await page.goto("/");

    // Invalid BookMyShow email & mobile
    await page.locator("#bmsEmail").fill("not-an-email");
    await page.locator("#bmsMobile").fill("123");
    await page.locator("#btnExecute").click();

    await expect(page.locator("#terminalBody")).toContainText("Enter a valid email address.");
    await expect(page.locator("#terminalBody")).toContainText(
      "Enter a valid 10-digit Indian mobile number.",
    );

    // Switch to RedBus and test same source/destination validation
    await page.locator("#tabRedBus").click();
    await page.locator("#rbSource").fill("Pune");
    await page.locator("#rbDestination").fill("pune");
    await page.locator("#btnExecute").click();

    await expect(page.locator("#terminalBody")).toContainText(
      "Source and destination must be different.",
    );
  });

  test("cancelling confirmation dialog aborts execution and clear button resets logs", async ({
    page,
  }) => {
    await page.goto("/");

    page.once("dialog", async (dialog) => {
      expect(dialog.message()).toContain("Run live automation for BOOKMYSHOW?");
      await dialog.dismiss();
    });

    await page.locator("#btnExecute").click();
    await expect(page.locator("#terminalBody")).toContainText("Automation request cancelled by user.");
    await expect(page.locator("#statusText")).toHaveText("Ready");

    await page.locator("#btnClearLogs").click();
    await expect(page.locator("#terminalBody")).toContainText("Console logs cleared.");
  });

  test("API /api/status and /api/run validation endpoints respond properly", async ({ request }) => {
    const statusRes = await request.get("/api/status");
    expect(statusRes.status()).toBe(200);
    expect(await statusRes.json()).toEqual({ status: "ok", running: false });

    const invalidPlatformRes = await request.post("/api/run", {
      data: { platform: "irctc", params: {} },
    });
    expect(invalidPlatformRes.status()).toBe(400);
    expect(await invalidPlatformRes.json()).toEqual({
      error: "Invalid platform. Must be 'bookmyshow' or 'redbus'.",
    });

    const pastDateBmsRes = await request.post("/api/run", {
      data: { platform: "bookmyshow", params: { date: "2020-01-01" } },
    });
    expect(pastDateBmsRes.status()).toBe(400);
    expect(await pastDateBmsRes.json()).toEqual({
      error: "Selected date has already passed or is invalid. Choose Today or a future date.",
    });

    const pastDateRedBusRes = await request.post("/api/run", {
      data: { platform: "redbus", params: { travelDate: "Yesterday" } },
    });
    expect(pastDateRedBusRes.status()).toBe(400);
    expect(await pastDateRedBusRes.json()).toEqual({
      error: "Selected date has already passed or is invalid. Choose Today or a future date.",
    });
  });
});
