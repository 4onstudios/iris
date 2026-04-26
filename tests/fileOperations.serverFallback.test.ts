jest.mock("../src/library/agentApi", () => ({
  initDesktopConnection: jest.fn(async () => {}),
  agentHeaders: jest.fn(() => ({ "X-Desktop-Token": "test-token" })),
  resolveApiUrl: jest.fn((path: string) => path),
}));

import {
  deleteFileViaServer,
  writeFileViaServer,
} from "../src/library/fileOperations";
import { agentHeaders } from "../src/library/agentApi";

type MockResponse = {
  ok: boolean;
  status: number;
  json: () => Promise<Record<string, unknown>>;
};

type MockFetch = (
  // eslint-disable-next-line no-unused-vars
  input: RequestInfo | URL,
  // eslint-disable-next-line no-unused-vars
  init?: RequestInit,
) => Promise<MockResponse>;

const makeResponse = (
  ok: boolean,
  status: number,
  body: Record<string, unknown> = {},
): MockResponse => ({
  ok,
  status,
  json: async () => body,
});

const originalFetch = globalThis.fetch;
const mockedAgentHeaders = agentHeaders as jest.MockedFunction<typeof agentHeaders>;

afterEach(() => {
  mockedAgentHeaders.mockReturnValue({ "X-Desktop-Token": "test-token" });

  if (originalFetch) {
    globalThis.fetch = originalFetch;
  } else {
    // Keep test environment clean when fetch is absent.
    delete (globalThis as { fetch?: unknown }).fetch;
  }
});

describe("fileOperations server fallback", () => {
  it("writeFileViaServer retries without workspaceRoot when first attempt fails", async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];

    const mockFetch: MockFetch = async (input, init) => {
      const url = String(input);
      const body = JSON.parse((init?.body as string) || "{}");
      calls.push({ url, body });

      if (calls.length === 1) {
        return makeResponse(false, 400, { error: "bad root" });
      }
      return makeResponse(true, 200);
    };

    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const result = await writeFileViaServer(
      "src/routes/App.tsx",
      "content",
      "/workspace/virtual-root",
    );

    expect(result.success).toBe(true);
    expect(calls.length).toBe(2);
    expect(calls[0]?.url).toBe("/api/agent/write-file");
    expect(calls[1]?.url).toBe("/api/agent/write-file");
    expect(calls[0]?.body.workspaceRoot).toBe("/workspace/virtual-root");
    expect(Object.hasOwn(calls[1]?.body || {}, "workspaceRoot")).toBe(false);
  });

  it("writeFileViaServer does not retry when no workspaceRoot is provided", async () => {
    let callCount = 0;

    const mockFetch: MockFetch = async () => {
      callCount += 1;
      return makeResponse(false, 500, { error: "server error" });
    };

    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const result = await writeFileViaServer("src/index.tsx", "content");

    expect(result.success).toBe(false);
    expect(callCount).toBe(1);
    expect(result.message || "").toMatch(/server error|HTTP 500/i);
  });

  it("deleteFileViaServer retries without workspaceRoot when first attempt fails", async () => {
    const calls: Array<Record<string, unknown>> = [];

    const mockFetch: MockFetch = async (_input, init) => {
      const body = JSON.parse((init?.body as string) || "{}");
      calls.push(body);

      if (calls.length === 1) {
        return makeResponse(false, 400, { error: "bad root" });
      }
      return makeResponse(true, 200);
    };

    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const result = await deleteFileViaServer(
      "src/new-file.ts",
      "/workspace/virtual-root",
    );

    expect(result.success).toBe(true);
    expect(calls.length).toBe(2);
    expect(calls[0]?.workspaceRoot).toBe("/workspace/virtual-root");
    expect(Object.hasOwn(calls[1] || {}, "workspaceRoot")).toBe(false);
  });

  it("short-circuits writeFileViaServer when desktop auth token is unavailable", async () => {
    mockedAgentHeaders.mockReturnValue({});

    const mockFetch = jest.fn<ReturnType<MockFetch>, Parameters<MockFetch>>(
      async () => makeResponse(true, 200),
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const result = await writeFileViaServer("src/index.tsx", "content");

    expect(result.success).toBe(false);
    expect(result.message).toMatch(/token unavailable/i);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("short-circuits deleteFileViaServer when desktop auth token is unavailable", async () => {
    mockedAgentHeaders.mockReturnValue({});

    const mockFetch = jest.fn<ReturnType<MockFetch>, Parameters<MockFetch>>(
      async () => makeResponse(true, 200),
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const result = await deleteFileViaServer("src/index.tsx");

    expect(result.success).toBe(false);
    expect(result.message).toMatch(/token unavailable/i);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
