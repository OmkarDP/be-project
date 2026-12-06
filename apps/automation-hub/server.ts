  import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import { WebSocketServer, WebSocket } from "ws";
import { runRedBusProduction, runBookMyShowProduction } from "./production-runner.js";
import { resolveRunRequest } from "./run-dispatch.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

app.use(cors());
app.use(express.json());
app.use(
  express.static(path.join(__dirname, "public"), {
    etag: false,
    setHeaders: (res) => {
      res.setHeader("Cache-Control", "no-store");
    },
  })
);

const clients = new Set<WebSocket>();

wss.on("connection", (ws) => {
  clients.add(ws);
  ws.send(JSON.stringify({ type: "connected", message: "Connected to Automation Hub live runner." }));

  ws.on("close", () => {
    clients.delete(ws);
  });
});

function broadcast(data: Record<string, unknown>) {
  const payload = JSON.stringify(data);
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

let isRunning = false;

app.get("/api/status", (_req, res) => {
  res.json({ status: "ok", running: isRunning });
});

app.post("/api/run", async (req, res) => {
  const { platform: rawPlatform, params } = req.body ?? {};

  if (isRunning) {
    return res.status(409).json({ error: "Another automation is currently running. Please wait." });
  }

  const resolved = resolveRunRequest({ platform: rawPlatform, params });
  if ("error" in resolved) {
    return res.status(resolved.status).json({ error: resolved.error });
  }
  const { platform } = resolved;

  isRunning = true;
  broadcast({
    type: "start",
    platform,
    timestamp: new Date().toLocaleTimeString(),
    message: `Starting ${platform.toUpperCase()} automation with parameters: ${JSON.stringify(params)}`,
  });

  // Respond immediately so client can follow along via WebSocket / stream
  res.json({ ok: true, platform, message: "Automation triggered." });

  const onLog = (msg: string, level: "info" | "success" | "warn" | "error" = "info") => {
    console.log(`[${platform.toUpperCase()}] ${msg}`);
    broadcast({
      type: "log",
      platform,
      level,
      timestamp: new Date().toLocaleTimeString(),
      text: msg,
    });
  };

  try {
    const result =
      platform === "bookmyshow"
        ? await runBookMyShowProduction(params || {}, onLog)
        : await runRedBusProduction(params || {}, onLog);

    broadcast({
      type: "finish",
      platform,
      status: "success",
      timestamp: new Date().toLocaleTimeString(),
      result,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    broadcast({
      type: "finish",
      platform,
      status: "error",
      timestamp: new Date().toLocaleTimeString(),
      error: message,
    });
  } finally {
    isRunning = false;
  }
});

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => {
  console.log(`✨ Automation Hub server is running at http://localhost:${PORT}`);
});
