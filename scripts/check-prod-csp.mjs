import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import puppeteer from "puppeteer";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(__dirname, "..", "dist");
const TAURI_CSP = "default-src 'self'; img-src 'self' data: blob: http: https:; media-src 'self' data: blob: http: https:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' http://localhost:* http://127.0.0.1:* ws://localhost:* ws://127.0.0.1:* https: wss:; frame-src 'self' http: https:;";

const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".map": "application/json",
};

const server = http.createServer((req, res) => {
  let p = path.join(dist, decodeURIComponent(req.url || "/"));
  if (p.endsWith("/")) p += "index.html";
  if (!fs.existsSync(p)) p = path.join(dist, "index.html");
  const ext = path.extname(p);
  res.writeHead(200, {
    "Content-Type": mime[ext] || "application/octet-stream",
    "Content-Security-Policy": TAURI_CSP,
  });
  fs.createReadStream(p).pipe(res);
});

server.listen(3457, async () => {
  console.log("http://localhost:3457 with Tauri CSP");

  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  const page = await browser.newPage();
  const errors = [];

  page.on("console", (msg) => {
    const type = msg.type();
    const text = msg.text();
    console.log(`[${type}] ${text}`);
    if (type === "error" || /Error|error/i.test(text)) {
      errors.push({ type, text });
    }
  });

  page.on("pageerror", (err) => {
    console.log(`[PAGE ERROR] ${err.message}`);
    errors.push({ type: "pageerror", text: err.message, stack: err.stack });
  });

  page.on("requestfailed", (req) => {
    console.log(`[FAILED] ${req.url()} ${req.failure()?.errorText || ""}`);
  });

  await page.goto("http://localhost:3457/playground", { waitUntil: "networkidle2", timeout: 60000 });
  await new Promise((r) => setTimeout(r, 8000));

  const { bodyLen, rootText } = await page.evaluate(() => ({
    bodyLen: document.body.innerHTML.length,
    rootText: document.body.innerText?.slice(0, 400) || "(no text)",
  }));
  console.log("BODY_LEN", bodyLen);
  console.log("ROOT_TEXT", rootText);

  await browser.close();
  console.log("ERRORS", JSON.stringify(errors, null, 2));
  server.close();
  process.exit(0);
});
