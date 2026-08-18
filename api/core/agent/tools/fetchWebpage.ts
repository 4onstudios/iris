import { z } from "zod";
import BrowserManager from "../../library/BrowserManager";

type FetchWebpageParams = {
  url: string;
  maxCharacters?: number;
};

type FetchWebpageResult =
  | {
      success: true;
      url: string;
      title: string;
      text: string;
    }
  | {
      success: false;
      error: string;
    };

const MAX_CHARACTERS = 50_000;

export async function fetchWebpage({
  url,
  maxCharacters = 20_000,
}: FetchWebpageParams): Promise<FetchWebpageResult> {
  try {
    const parsedUrl = new URL(url);
    if (!/^https?:$/.test(parsedUrl.protocol)) {
      throw new Error("Only HTTP and HTTPS URLs are supported");
    }

    const browserManager = await BrowserManager.getInstance();
    const page = await browserManager.newPage();

    try {
      await page.goto(parsedUrl.toString(), {
        waitUntil: "domcontentloaded",
        timeout: 20_000,
      });

      const content = await page.evaluate(() => {
        document
          .querySelectorAll("script, style, noscript, template, svg")
          .forEach((element) => element.remove());

        return {
          title: document.title.trim(),
          text: (document.body?.innerText || "").replace(/\s+/g, " ").trim(),
        };
      });

      const limit = Math.max(1_000, Math.min(MAX_CHARACTERS, maxCharacters));
      return {
        success: true,
        url: parsedUrl.toString(),
        title: content.title,
        text: content.text.slice(0, limit),
      };
    } finally {
      await page.close();
    }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to fetch webpage",
    };
  }
}

export const fetchWebpageTool = {
  description: "Fetch and extract readable text from a webpage URL",
  parameters: z.object({
    url: z.string().url().describe("The HTTP or HTTPS webpage URL to fetch"),
    maxCharacters: z
      .number()
      .int()
      .min(1_000)
      .max(MAX_CHARACTERS)
      .default(20_000)
      .describe("Maximum number of extracted characters to return"),
  }),
  execute: fetchWebpage,
};

export default fetchWebpageTool;
