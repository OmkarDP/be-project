import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Production runner: drives the live booking scripts from `playwright/runners/`
 * (real Google Chrome against redbus.in and in.bookmyshow.com).
 *
 * The runner scripts are standalone CLIs spawned as child processes:
 *   - their console output is streamed to the hub's WebSocket log feed
 *   - their summary JSON artifacts are returned as the run result
 */

export type LogCallback = (msg: string, level?: "info" | "success" | "warn" | "error") => void;

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const RUNNERS_DIR = path.resolve(__dirname, "..", "..", "playwright", "runners");
const ARTIFACTS_DIR = path.join(RUNNERS_DIR, "artifacts");

interface SpawnOptions {
  script: string;
  args: string[];
  /** Artifact file name inside playwright/runners/artifacts/ to return as the result. */
  artifact?: string;
  onLog: LogCallback;
}

function runProductionScript({ script, args, artifact, onLog }: SpawnOptions): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(RUNNERS_DIR, script), ...args], {
      cwd: RUNNERS_DIR,
      env: { ...process.env, FORCE_COLOR: "0" },
    });

    const forward = (chunk: Buffer, source: "stdout" | "stderr") => {
      for (const line of chunk.toString().split(/\r?\n/)) {
        const text = line.trim();
        if (!text) continue;
        onLog(text, source === "stderr" ? "error" : "info");
      }
    };

    child.stdout.on("data", (chunk: Buffer) => forward(chunk, "stdout"));
    child.stderr.on("data", (chunk: Buffer) => forward(chunk, "stderr"));

    child.on("error", (err) => {
      reject(new Error(`Failed to launch ${script}: ${err.message}`));
    });

    child.on("close", (code) => {
      if (code === 0) {
        let result: Record<string, unknown> = { success: true, message: `${script} completed.` };
        if (artifact) {
          try {
            result = JSON.parse(readFileSync(path.join(ARTIFACTS_DIR, artifact), "utf-8"));
            const logs = Array.isArray(result.logs) ? result.logs : [];
            const lastLog = logs[logs.length - 1];
            const statusText = result.checkoutStatus || result.status;
            result.message = statusText
              ? `${statusText}${lastLog ? ` — last step: ${lastLog}` : ""}`
              : `${script} completed.${lastLog ? ` Last step: ${lastLog}` : ""}`;
          } catch {
            onLog(`⚠️ Could not read summary artifact "${artifact}" — returning generic success.`, "warn");
          }
        }
        resolve(result);
      } else {
        reject(new Error(`${script} exited with code ${code}. See logs above for details.`));
      }
    });
  });
}

// ---------------------------------------------------------------------------
// RedBus (playwright/runners/redbus.cjs against redbus.in)
// ---------------------------------------------------------------------------

export interface RedBusProductionParams {
  source?: string;
  destination?: string;
  travelDate?: string;
  passengerName?: string;
  from?: string;
  to?: string;
  date?: string;
  seats?: string | string[];
  boarding?: string;
  dropping?: string;
  state?: string;
  name?: string;
  age?: number | string;
  gender?: string;
  email?: string;
  phone?: string;
  headless?: boolean;
}

export function buildRedBusArgs(params: RedBusProductionParams): string[] {
  const seatsParam = params.seats;
  const seats = Array.isArray(seatsParam)
    ? seatsParam.join(",")
    : typeof seatsParam === "string" && seatsParam.trim()
      ? seatsParam.trim()
      : "";

  const args = [
    `--from=${params.from || params.source || "Pune"}`,
    `--to=${params.to || params.destination || "Nagpur"}`,
    `--date=${params.date || params.travelDate || "Tomorrow"}`,
    `--boarding=${params.boarding || "Wageshwar"}`,
    `--dropping=${params.dropping || "Chhatrapati Square"}`,
    `--phone=${params.phone || "9820198201"}`,
    `--email=${params.email || "rahul.booking@gmail.com"}`,
    `--state=${params.state || "Maharashtra"}`,
    `--name=${params.name || params.passengerName || "Rahul Sharma"}`,
    `--age=${params.age ?? 28}`,
    `--gender=${params.gender || "Male"}`,
  ];
  if (seats) args.push(`--seats=${seats}`);
  if (params.headless) args.push("--headless");
  return args;
}

export async function runRedBusProduction(params: RedBusProductionParams, onLog: LogCallback) {
  const args = buildRedBusArgs(params);

  onLog("🚌 Launching live RedBus production flow (real Chrome, redbus.in)...", "warn");
  const result = await runProductionScript({
    script: "redbus.cjs",
    args,
    artifact: "redbus_booking_summary.json",
    onLog,
  });
  onLog("✅ RedBus production flow staged at the real payment gateway.", "success");
  return result;
}

// ---------------------------------------------------------------------------
// BookMyShow (playwright/runners/bookmyshow.cjs against in.bookmyshow.com)
// ---------------------------------------------------------------------------

export interface BookMyShowProductionParams {
  city?: string;
  show?: string;
  movie?: string;
  movieQuery?: string;
  theater?: string;
  date?: string;
  maxPrice?: number | string;
  seats?: number | string;
  ticketCount?: number | string;
  email?: string;
  phone?: string;
  mobile?: string;
  /** Seconds the real Chrome window stays open on the payment page for the user to pay manually. */
  payWindowSeconds?: number;
  headless?: boolean;
}

export function buildBookMyShowArgs(params: BookMyShowProductionParams): string[] {
  const seatsCount = parseInt(String(params.seats ?? params.ticketCount ?? "2"), 10);
  const holdSeconds = Math.min(Math.max(params.payWindowSeconds ?? 600, 60), 1800);

  const args = [
    `--city=${params.city || "Pune"}`,
    `--show=${params.show || params.movie || params.movieQuery || "Namit Malhotra's Ramayana"}`,
    `--theater=${params.theater || "Wakad"}`,
    `--date=${params.date || "Today"}`,
    `--maxPrice=${params.maxPrice ?? 400}`,
    `--seats=${Number.isNaN(seatsCount) ? 2 : seatsCount}`,
    `--email=${params.email || "guest.booking@gmail.com"}`,
    `--mobile=${params.mobile || params.phone || "9820198201"}`,
    `--holdSeconds=${holdSeconds}`,
  ];
  if (params.headless) args.push("--headless");
  return args;
}

export async function runBookMyShowProduction(
  params: BookMyShowProductionParams,
  onLog: LogCallback
) {
  const args = buildBookMyShowArgs(params);

  onLog("🎬 Launching live BookMyShow production flow (real Chrome, in.bookmyshow.com)...", "warn");
  onLog("👤 The flow stops AT the final payment page — nothing is charged. You complete the payment yourself.", "warn");
  const payWindowMin = Math.round(Math.min(Math.max(params.payWindowSeconds ?? 600, 60), 1800) / 60 * 10) / 10;
  onLog(`⏳ Chrome stays open on the payment page for ~${payWindowMin} min for you to pay manually.`, "warn");
  const result = await runProductionScript({
    script: "bookmyshow.cjs",
    args,
    artifact: "booking_summary.json",
    onLog,
  });
  onLog("✅ BookMyShow production flow staged at the real payment page.", "success");
  return result;
}
