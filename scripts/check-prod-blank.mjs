import puppeteer from "puppeteer";

const browser = await puppeteer.launch({
  headless: true,
  args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-web-security"],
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

await page.goto("http://localhost:3456", { waitUntil: "networkidle2", timeout: 60000 });
await new Promise((r) => setTimeout(r, 5000));

const body = await page.evaluate(() => document.body.innerHTML);
console.log("BODY_LEN", body.length);
console.log("ROOT_CONTENT", body.slice(0, 800));

await browser.close();
console.log("ERRORS", JSON.stringify(errors, null, 2));
