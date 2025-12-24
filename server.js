import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import agentRouter from "./api/agent.js";

// Load environment variables
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const port = process.env.PORT || 8080;
const app = express();

// Increase timeout for long-running agent operations (LSP, large codebases)
const TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

// Enable CORS for Tauri desktop app
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header(
    "Access-Control-Allow-Headers",
    "Origin, X-Requested-With, Content-Type, Accept, Authorization"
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

if (process.env.NODE_ENV === "production") {
  app.use((req, res, next) => {
    if (req.header("x-forwarded-proto") !== "https")
      res.redirect(`https://${req.header("host")}${req.url}`);
    else next();
  });
}

// the __dirname is the current directory from where the script is running
app.use(express.static(__dirname + "/dist"));

// send the user to index html page inspite of the url
app.get("*", (req, res) => {
  const index = path.join(__dirname, "dist", "index.html");
  res.sendFile(index);
});

const server = app.listen(port, () => {
  console.log(`Server running on port ${port}`);
  console.log(`Request timeout set to ${TIMEOUT_MS / 1000} seconds`);
});

// Set timeout for all requests
server.timeout = TIMEOUT_MS;
