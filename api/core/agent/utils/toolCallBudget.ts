import type { RequestContext } from "@mastra/core/request-context";

export type ToolCallBudget = {
  limit: number;
  admitted: number;
};

type ToolExecutionContext = {
  requestContext?: RequestContext<{ toolCallBudget?: ToolCallBudget }>;
};

type ExecutableTool = {
  // eslint-disable-next-line no-unused-vars
  execute?: (...args: never[]) => unknown;
};

// eslint-disable-next-line no-unused-vars
type BudgetedExecute = (input: unknown, context: ToolExecutionContext) => unknown;

const admitToolCall = (context: ToolExecutionContext | undefined): void => {
  const budget = context?.requestContext?.get("toolCallBudget");
  if (!budget) {
    return;
  }

  if (budget.admitted >= budget.limit) {
    throw new Error(`Tool call budget exhausted (${budget.limit})`);
  }

  budget.admitted += 1;
};

export const enforceToolCallBudget = <TTool>(tool: TTool): TTool => {
  if (typeof tool !== "object" || tool === null) {
    return tool;
  }

  const executableTool = tool as TTool & ExecutableTool;
  if (typeof executableTool.execute !== "function") {
    return tool;
  }

  const execute = executableTool.execute as BudgetedExecute;
  const budgetedExecute = async (input: unknown, context: ToolExecutionContext) => {
    admitToolCall(context);
    return execute.call(tool, input, context);
  };

  return new Proxy(tool, {
    get(target, property) {
      if (property === "execute") {
        return budgetedExecute;
      }

      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
};

export const enforceToolCallBudgetForTools = <TTools extends Record<string, unknown>>(
  tools: TTools,
): TTools => Object.fromEntries(
  Object.entries(tools).map(([name, tool]) => [name, enforceToolCallBudget(tool)]),
) as TTools;
