/**
 * @jest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { lookup } from "node:dns/promises";
import BrowserManager from "../../../library/BrowserManager";
import { fetchWebpage } from "../fetchWebpage";

jest.mock("../../../library/BrowserManager", () => ({
  __esModule: true,
  default: {
    getInstance: jest.fn(),
  },
}));

jest.mock("node:dns/promises", () => ({
  lookup: jest.fn(),
}));

describe("fetchWebpage", () => {
  const getInstanceMock = jest.mocked(BrowserManager.getInstance);
  const lookupMock = jest.mocked(lookup);
  const closeMock = jest.fn();
  const gotoMock = jest.fn<(
    url: string,
    options: { waitUntil: string; timeout: number },
  ) => Promise<void>>();

  beforeEach(() => {
    lookupMock.mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
    ] as never);
  });

  afterEach(() => {
    document.body.innerHTML = "";
    document.title = "";
    jest.clearAllMocks();
  });

  it("extracts readable page content and removes non-content elements", async () => {
    const page = {
      goto: gotoMock,
      close: closeMock,
      evaluate: async (callback: () => unknown) => callback(),
    };
    getInstanceMock.mockResolvedValue({
      newPage: jest.fn<() => Promise<typeof page>>().mockResolvedValue(page),
    } as never);
    document.title = "Example page";
    document.body.innerHTML = `
      <script>window.shouldNotBeIncluded = true;</script>
      <style>.hidden { display: none; }</style>
      <main>Hello <strong>world</strong>.</main>
    `;
    Object.defineProperty(document.body, "innerText", {
      configurable: true,
      value: "Hello world.",
    });

    const result = await fetchWebpage({
      url: "https://example.com/article",
    });

    expect(result).toEqual({
      success: true,
      url: "https://example.com/article",
      title: "Example page",
      text: "Hello world.",
    });
    expect(gotoMock).toHaveBeenCalledWith("https://example.com/article", {
      waitUntil: "domcontentloaded",
      timeout: 20_000,
    });
    expect(closeMock).toHaveBeenCalledTimes(1);
  });

  it("truncates extracted content to the requested character limit", async () => {
    const page = {
      goto: gotoMock,
      close: closeMock,
      evaluate: async (callback: () => unknown) => callback(),
    };
    getInstanceMock.mockResolvedValue({
      newPage: jest.fn<() => Promise<typeof page>>().mockResolvedValue(page),
    } as never);
    document.body.textContent = "A".repeat(2_000);
    Object.defineProperty(document.body, "innerText", {
      configurable: true,
      value: "A".repeat(2_000),
    });

    const result = await fetchWebpage({
      url: "https://example.com/long-page",
      maxCharacters: 1_000,
    });

    expect(result).toMatchObject({
      success: true,
      text: "A".repeat(1_000),
    });
  });

  it("rejects non-HTTP URLs without opening a browser page", async () => {
    const result = await fetchWebpage({ url: "file:///tmp/example.html" });

    expect(result).toEqual({
      success: false,
      error: "Only HTTP and HTTPS URLs are supported",
    });
    expect(getInstanceMock).not.toHaveBeenCalled();
  });

  it.each([
    ["http://127.0.0.1:8080/health", "127.0.0.1"],
    ["http://localhost:8080/health", "127.0.0.1"],
    ["http://10.0.0.5/internal", "10.0.0.5"],
    ["http://[::1]/health", "::1"],
  ])("rejects local or private target %s", async (url, address) => {
    lookupMock.mockResolvedValue([
      { address, family: address.includes(":") ? 6 : 4 },
    ] as never);

    const result = await fetchWebpage({ url });

    expect(result).toEqual({
      success: false,
      error: "Fetching private or local network addresses is not allowed",
    });
    expect(getInstanceMock).not.toHaveBeenCalled();
  });

  it("returns fetch errors and closes the page", async () => {
    const page = {
      goto: jest.fn<() => Promise<void>>().mockRejectedValue(new Error("navigation failed")),
      close: closeMock,
      evaluate: jest.fn(),
    };
    getInstanceMock.mockResolvedValue({
      newPage: jest.fn<() => Promise<typeof page>>().mockResolvedValue(page),
    } as never);

    const result = await fetchWebpage({ url: "https://example.com/failing" });

    expect(result).toEqual({
      success: false,
      error: "navigation failed",
    });
    expect(closeMock).toHaveBeenCalledTimes(1);
  });
});
