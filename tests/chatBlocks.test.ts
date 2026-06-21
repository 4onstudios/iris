/**
 * @jest-environment jsdom
 */

import { buildChatBlocks } from "../src/library/chatBlocks";

describe("buildChatBlocks", () => {
  it("produces an empty array for a plain user message with no content", () => {
    const blocks = buildChatBlocks({
      isUserSubmitted: true,
      messageContent: "",
    });
    expect(blocks).toHaveLength(0);
  });

  it("produces a markdown block for a user message with content", () => {
    const blocks = buildChatBlocks({
      isUserSubmitted: true,
      messageContent: "Hello, world!",
    });
    expect(blocks).toHaveLength(1);
    expect(blocks[0].kind).toBe("markdown");
  });

  it("produces a thinking block when loading with no content", () => {
    const blocks = buildChatBlocks({
      isLoading: true,
      isUserSubmitted: false,
      messageContent: "",
      turn: { state: "streaming", timeline: { events: [] } },
    });
    const thinking = blocks.find((b) => b.kind === "thinking");
    expect(thinking).toBeDefined();
    if (thinking?.kind === "thinking") {
      expect(thinking.active).toBe(true);
      expect(thinking.isStreaming).toBe(true);
    }
  });

  it("produces a markdown block for assistant content", () => {
    const blocks = buildChatBlocks({
      isUserSubmitted: false,
      isComplete: true,
      messageContent: "Here is the answer.",
      turn: { state: "complete" },
    });
    const markdown = blocks.find((b) => b.kind === "markdown");
    expect(markdown).toBeDefined();
  });

  it("produces a command_confirmation block when payload is present", () => {
    const payload = {
      type: "command_confirmation" as const,
      command: "rm -rf /",
      onApprove: () => {},
      onSkip: () => {},
    };
    const blocks = buildChatBlocks({
      isUserSubmitted: false,
      commandConfirmation: payload,
    });
    const confirm = blocks.find((b) => b.kind === "command_confirmation");
    expect(confirm).toBeDefined();
  });

  it("produces a metadata block when autoFix is attempted", () => {
    const blocks = buildChatBlocks({
      isUserSubmitted: false,
      autoFixAttempted: true,
      autoFixFailureCount: 2,
      messageContent: "Fixed it.",
    });
    const meta = blocks.find((b) => b.kind === "metadata");
    expect(meta).toBeDefined();
    if (meta?.kind === "metadata") {
      expect(meta.autoFixAttempted).toBe(true);
      expect(meta.autoFixFailureCount).toBe(2);
    }
  });

  it("produces a warning block when content starts with ⚠️", () => {
    const blocks = buildChatBlocks({
      isUserSubmitted: false,
      messageContent: "⚠️ Something went wrong",
    });
    const warning = blocks.find((b) => b.kind === "warning");
    expect(warning).toBeDefined();
    if (warning?.kind === "warning") {
      expect(warning.message).toContain("Something went wrong");
    }
  });

  it("produces an actions block for the last complete assistant message", () => {
    const onRetry = jest.fn();
    const blocks = buildChatBlocks({
      isUserSubmitted: false,
      isComplete: true,
      isLastMessage: true,
      messageContent: "Done.",
      onRegenerateResponse: onRetry,
    });
    const actions = blocks.find((b) => b.kind === "actions");
    expect(actions).toBeDefined();
    if (actions?.kind === "actions") {
      expect(actions.canRetry).toBe(true);
      expect(actions.canCopy).toBe(true);
    }
  });

  it("does not produce an actions block for non-last messages", () => {
    const blocks = buildChatBlocks({
      isUserSubmitted: false,
      isComplete: true,
      isLastMessage: false,
      messageContent: "Done.",
    });
    const actions = blocks.find((b) => b.kind === "actions");
    expect(actions).toBeUndefined();
  });

  it("produces a regex_search block for regexSearch tool results", () => {
    const blocks = buildChatBlocks({
      isUserSubmitted: false,
      isComplete: true,
      messageContent: "Found results.",
      toolResults: [
        {
          name: "regexSearch",
          status: "completed",
          result: {
            pattern: "function",
            results: [{ path: "a.ts", line: 1 }],
          },
        },
      ],
    });
    const search = blocks.find((b) => b.kind === "regex_search");
    expect(search).toBeDefined();
  });

  it("produces a code_reference block for readFile tool results", () => {
    const blocks = buildChatBlocks({
      isUserSubmitted: false,
      isComplete: true,
      messageContent: "Here's the file.",
      toolResults: [
        {
          name: "readFile",
          status: "completed",
          args: { filePath: "src/app.ts", startLine: 1, endLine: 10 },
          result: {
            content: "const app = 1;",
            filePath: "src/app.ts",
          },
        },
      ],
    });
    const ref = blocks.find((b) => b.kind === "code_reference");
    expect(ref).toBeDefined();
  });

  it("produces a file_changes block for multi-file tool results", () => {
    const blocks = buildChatBlocks({
      isUserSubmitted: false,
      isComplete: true,
      messageContent: "Made changes.",
      toolResults: [
        {
          name: "editFile",
          status: "completed",
          result: {
            files: [
              { path: "a.ts", diff: "@@ -1 +1 @@", linesAdded: 1, linesRemoved: 1 },
              { path: "b.ts", diff: "@@ -1 +1 @@", linesAdded: 1, linesRemoved: 0 },
            ],
          },
        },
      ],
    });
    const changes = blocks.find((b) => b.kind === "file_changes");
    expect(changes).toBeDefined();
    if (changes?.kind === "file_changes") {
      expect(changes.files).toHaveLength(2);
    }
  });

  it("produces blocks in the correct order: metadata → thinking → markdown → actions", () => {
    const blocks = buildChatBlocks({
      isUserSubmitted: false,
      isLoading: false,
      isComplete: true,
      isLastMessage: true,
      autoFixAttempted: true,
      messageContent: "Here is the answer.",
      turn: { state: "complete", timeline: { events: [], thinking: ["Step 1"] } },
      onRegenerateResponse: () => {},
    });

    const kinds = blocks.map((b) => b.kind);
    const metaIdx = kinds.indexOf("metadata");
    const thinkingIdx = kinds.indexOf("thinking");
    const markdownIdx = kinds.indexOf("markdown");
    const actionsIdx = kinds.indexOf("actions");

    expect(metaIdx).toBeGreaterThanOrEqual(0);
    expect(thinkingIdx).toBeGreaterThan(metaIdx);
    expect(markdownIdx).toBeGreaterThan(thinkingIdx);
    expect(actionsIdx).toBeGreaterThan(markdownIdx);
  });
});
