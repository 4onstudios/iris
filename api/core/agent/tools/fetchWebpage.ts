import { z } from "zod";
import { lookup } from "node:dns/promises";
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

type ResolvedAddress = {
  address: string;
  family: 4 | 6;
};

const isPrivateIpv4 = (address: string): boolean => {
  const octets = address.split(".").map(Number);
  if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
    return true;
  }

  const [first, second] = octets;
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    first === 192 && second === 0 ||
    (first === 192 && second === 168) ||
    first >= 224
  );
};

const parseIpv6 = (address: string): bigint | null => {
  const normalized = address.toLowerCase().split("%", 1)[0];
  const parts = normalized.split("::");
  if (parts.length > 2) return null;

  const parsePart = (part: string): number[] => {
    if (!part) return [];
    const values: number[] = [];
    for (const token of part.split(":")) {
      if (token.includes(".")) {
        const octets = token.split(".").map(Number);
        if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
          return [];
        }
        values.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else if (/^[0-9a-f]{1,4}$/.test(token)) {
        values.push(Number.parseInt(token, 16));
      } else {
        return [];
      }
    }
    return values;
  };

  const left = parsePart(parts[0]);
  const right = parts.length === 2 ? parsePart(parts[1]) : [];
  if (left.length + right.length > 8 || (parts.length === 1 && left.length !== 8)) return null;

  const groups = parts.length === 2
    ? [...left, ...Array(8 - left.length - right.length).fill(0), ...right]
    : left;
  return groups.reduce((value, group) => (value << 16n) | BigInt(group), 0n);
};

const isPrivateIpv6 = (address: string): boolean => {
  const value = parseIpv6(address);
  if (value === null) return true;

  const firstByte = Number((value >> 120n) & 0xffn);
  const first16 = Number((value >> 112n) & 0xffffn);
  const isIpv4Mapped = (value >> 32n) === 0xffffn;
  if (isIpv4Mapped) {
    const ipv4 = [
      Number((value >> 24n) & 0xffn),
      Number((value >> 16n) & 0xffn),
      Number((value >> 8n) & 0xffn),
      Number(value & 0xffn),
    ].join(".");
    return isPrivateIpv4(ipv4);
  }

  return (
    value === 0n ||
    value === 1n ||
    (firstByte & 0xfe) === 0xfc ||
    (first16 & 0xffc0) === 0xfe80 ||
    firstByte === 0xff
  );
};

const isPrivateAddress = (resolved: ResolvedAddress): boolean =>
  resolved.family === 4 ? isPrivateIpv4(resolved.address) : isPrivateIpv6(resolved.address);

const assertPublicAddress = async (hostname: string): Promise<void> => {
  const addresses = await lookup(hostname, { all: true, verbatim: true }) as ResolvedAddress[];
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
    throw new Error("Fetching private or local network addresses is not allowed");
  }
};

export async function fetchWebpage({
  url,
  maxCharacters = 20_000,
}: FetchWebpageParams): Promise<FetchWebpageResult> {
  try {
    const parsedUrl = new URL(url);
    if (!/^https?:$/.test(parsedUrl.protocol)) {
      throw new Error("Only HTTP and HTTPS URLs are supported");
    }
    await assertPublicAddress(parsedUrl.hostname);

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
