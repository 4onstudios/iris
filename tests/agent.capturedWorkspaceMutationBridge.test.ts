import fs from "fs/promises";
import os from "os";
import path from "path";
import {
  createWorkspaceTools,
  LocalFilesystem,
  Workspace,
  WORKSPACE_TOOLS,
} from "@mastra/core/workspace";
import { CapturedWorkspaceMutationBridge } from "../api/core/agent/utils/capturedWorkspaceMutationBridge";

describe("CapturedWorkspaceMutationBridge", () => {
  it("drains the canonical mutation result once", async () => {
    const basePath = await fs.mkdtemp(path.join(os.tmpdir(), "iris-captured-bridge-"));
    const filePath = path.join(basePath, "example.ts");
    const bridge = new CapturedWorkspaceMutationBridge(basePath, async () => null);
    const context = { toolCallId: "call-edit" };

    try {
      await fs.writeFile(filePath, "export const value = 1;\n", "utf8");
      const workspace = new Workspace({
        filesystem: new LocalFilesystem({ basePath }),
        tools: {
          hooks: bridge.hooks,
          [WORKSPACE_TOOLS.FILESYSTEM.EDIT_FILE]: { name: "editFile" },
        },
      });
      const tools = await createWorkspaceTools(workspace);
      const result = await tools.editFile.execute(
        { path: "example.ts", old_string: "value = 1", new_string: "value = 2" },
        context,
      );

      const messageList = { updateToolInvocation: jest.fn() };
      const processedMessageList = await bridge.processToolResult({
        toolName: "editFile",
        toolCallId: "call-edit",
        args: { path: "example.ts" },
        result,
        messageList,
      } as never);

      expect(processedMessageList).toBe(messageList);
      expect(bridge.takeProcessedResults(["call-edit"])).toEqual([
        {
          toolCallId: "call-edit",
          result: expect.objectContaining({
            success: true,
            filePath,
            oldContent: "export const value = 1;\n",
            newContent: "export const value = 2;\n",
            linesAdded: 1,
            linesRemoved: 1,
          }),
        },
      ]);
      expect(bridge.takeProcessedResults(["call-edit"])).toEqual([]);
    } finally {
      await fs.rm(basePath, { recursive: true, force: true });
    }
  });

  it("clears captured results that have no stream tool id to drain", async () => {
    const basePath = await fs.mkdtemp(path.join(os.tmpdir(), "iris-captured-bridge-"));
    const bridge = new CapturedWorkspaceMutationBridge(basePath, async () => null);
    const messageList = { updateToolInvocation: jest.fn() };

    try {
      await bridge.processToolResult({
        toolName: "createDirectory",
        toolCallId: "call-non-stream",
        args: {},
        result: { success: true },
        messageList,
      } as never);

      bridge.clearProcessedResults();

      expect(bridge.takeProcessedResults(["call-non-stream"])).toEqual([]);
    } finally {
      await fs.rm(basePath, { recursive: true, force: true });
    }
  });
});
