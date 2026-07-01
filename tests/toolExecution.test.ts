jest.mock("../src/library/tauri", () => ({
  isTauri: jest.fn(() => false),
}));

const mockGetWorkspaceInfo = jest.fn();

jest.mock("../src/library/tauriTools", () => ({
  TAURI_LOCAL_TOOLS: ["getWorkspaceInfo"],
  tauriTools: {
    getWorkspaceInfo: (...args: unknown[]) => mockGetWorkspaceInfo(...args),
  },
}));

import { executeToolCalls } from "../src/containers/chat/toolExecution";

describe("executeToolCalls", () => {
  beforeEach(() => {
    mockGetWorkspaceInfo.mockReset();
  });

  it("converts relative workspace paths before local getWorkspaceInfo execution", async () => {
    mockGetWorkspaceInfo.mockResolvedValue({
      success: true,
      workspaceName: "iris",
    });

    let messages = [
      {
        isUserSubmitted: false,
        message: "",
        thoughtSteps: [] as string[],
        toolResults: [] as unknown[],
      },
    ];

    const setMessages = (updater: (prev: typeof messages) => typeof messages) => {
      messages = updater(messages);
    };

    const result = await executeToolCalls({
      toolCalls: [
        {
          name: "getWorkspaceInfo",
          args: { workspacePath: "src" },
        },
      ],
      aiResponse: "Checking workspace",
      normalizedThoughtSteps: ["inspect workspace"],
      setMessages,
      workspaceRoot: "/Users/uka.osim/iris",
    });

    expect(mockGetWorkspaceInfo).toHaveBeenCalledWith(
      expect.objectContaining({
        workspacePath: "/Users/uka.osim/iris",
      }),
    );
    expect(result).toEqual([
      {
        tool: "getWorkspaceInfo",
        name: "getWorkspaceInfo",
        args: { workspacePath: "src" },
        status: "completed",
        result: {
          success: true,
          workspaceName: "iris",
        },
      },
    ]);
    expect(messages[0]).toMatchObject({
      message: "Checking workspace",
      thoughtSteps: ["inspect workspace"],
      isLoading: true,
      toolResults: [
        expect.objectContaining({
          name: "getWorkspaceInfo",
          status: "completed",
        }),
      ],
    });
  });

  it("marks unsupported tools as failed without attempting local execution", async () => {
    const result = await executeToolCalls({
      toolCalls: [
        {
          name: "readFile",
          args: { path: "README.md" },
        },
      ],
      aiResponse: "Reading file",
      normalizedThoughtSteps: [],
      setMessages: jest.fn(),
      workspaceRoot: "/Users/uka.osim/iris",
    });

    expect(mockGetWorkspaceInfo).not.toHaveBeenCalled();
    expect(result).toEqual([
      {
        tool: "readFile",
        name: "readFile",
        args: { path: "README.md" },
        status: "failed",
        result: {
          success: false,
          error: "Tool readFile is not available for execution in this environment",
        },
      },
    ]);
  });
});
