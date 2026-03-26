import express from "express";
import type { Request, Response, NextFunction } from "express";
import path from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import dotenv from "dotenv";
import agentRouter from "./api/agent";

// Load environment variables
dotenv.config();

// Generate a per-launch secret used to authenticate the desktop webview.
// Written to process.env so router handlers (loaded from agent.ts) can read
// it lazily at request time — after all modules have been imported.
if (process.env.TAURI_BUNDLED) {
  process.env.IRIS_DESKTOP_TOKEN = randomUUID();
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const port = Number(process.env.PORT || 8080);
const app = express();

// Increase timeout for long-running agent operations (LSP, large codebases)
const TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

// Origins the Tauri webview is served from (varies by platform/version).
const TAURI_ORIGINS = new Set([
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
]);

// Enable CORS — restricted to Tauri webview origins in desktop builds.
app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;

  if (process.env.TAURI_BUNDLED) {
    // Desktop: only reflect the origin back if it is a known Tauri origin.
    // Everything else (browser tabs, curl, etc.) gets no ACAO header and
    // the browser will block the response.
    if (origin && TAURI_ORIGINS.has(origin)) {
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Vary", "Origin");
    }
  } else {
    res.header("Access-Control-Allow-Origin", "*");
  }

  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header(
    "Access-Control-Allow-Headers",
    "Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Desktop-Token",
  );

  // Handle preflight requests
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }

  next();
});

// Parse JSON bodies
app.use(express.json());

// API routes
app.use("/api/agent", agentRouter);

if (process.env.NODE_ENV === "production" && !process.env.TAURI_BUNDLED) {
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.header("x-forwarded-proto") !== "https") {
      res.redirect(`https://${req.header("host")}${req.url}`);
      return;
    }

    next();
  });
}

// the __dirname is the current directory from where the script is running
app.use(express.static(path.join(__dirname, "dist")));

// send the user to index html page inspite of the url
app.get("*", (_req: Request, res: Response) => {
  const index = path.join(__dirname, "dist", "index.html");
  res.sendFile(index);
});

const server = app.listen(port, () => {
  console.log(`Server running on port ${port}`);
  console.log(`Request timeout set to ${TIMEOUT_MS / 1000} seconds`);
});

// Set timeout for all requests
server.timeout = TIMEOUT_MS;
