import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  deleteFileViaServer,
  writeFileViaServer,
} from "../src/library/fileOperations";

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

afterEach(() => {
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

    assert.equal(result.success, true);
    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.url, "/api/agent/write-file");
    assert.equal(calls[1]?.url, "/api/agent/write-file");
    assert.equal(calls[0]?.body.workspaceRoot, "/workspace/virtual-root");
    assert.equal(Object.hasOwn(calls[1]?.body || {}, "workspaceRoot"), false);
  });

  it("writeFileViaServer does not retry when no workspaceRoot is provided", async () => {
    let callCount = 0;

    const mockFetch: MockFetch = async () => {
      callCount += 1;
      return makeResponse(false, 500, { error: "server error" });
    };

    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const result = await writeFileViaServer("src/index.tsx", "content");

    assert.equal(result.success, false);
    assert.equal(callCount, 1);
    assert.match(result.message || "", /server error|HTTP 500/i);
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

    assert.equal(result.success, true);
    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.workspaceRoot, "/workspace/virtual-root");
    assert.equal(Object.hasOwn(calls[1] || {}, "workspaceRoot"), false);
  });
});
