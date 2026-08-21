import { WorkspaceMutationBridge } from "./workspaceMutationBridge";

type CapturedResult = {
  toolCallId: string;
  result: Record<string, unknown>;
};

type ToolInvocationUpdate = {
  toolInvocation?: {
    state?: string;
    toolCallId?: string;
    result?: unknown;
  };
};

export class CapturedWorkspaceMutationBridge extends WorkspaceMutationBridge {
  private readonly processedResults = new Map<string, Record<string, unknown>>();

  takeProcessedResults(toolCallIds: string[]): CapturedResult[] {
    const results: CapturedResult[] = [];

    for (const toolCallId of toolCallIds) {
      const result = this.processedResults.get(toolCallId);
      if (!result) continue;
      this.processedResults.delete(toolCallId);
      results.push({ toolCallId, result });
    }

    return results;
  }

  clearProcessedResults(): void {
    this.processedResults.clear();
  }

  override async processToolResult(
    args: Parameters<WorkspaceMutationBridge["processToolResult"]>[0],
  ) {
    const messageList = args.messageList;
    const originalUpdateToolInvocation = messageList.updateToolInvocation;
    messageList.updateToolInvocation = (update: ToolInvocationUpdate) => {
      const invocation = update.toolInvocation;
      if (
        invocation?.state === "result" &&
        typeof invocation.toolCallId === "string" &&
        invocation.result &&
        typeof invocation.result === "object"
      ) {
        this.processedResults.set(
          invocation.toolCallId,
          invocation.result as Record<string, unknown>,
        );
      }
      return originalUpdateToolInvocation.call(messageList, update as never);
    };

    try {
      return await super.processToolResult(args);
    } finally {
      messageList.updateToolInvocation = originalUpdateToolInvocation;
    }
  }
}
