import { toolDetailFromArgs } from "../src/containers/ChatBot";

describe("toolDetailFromArgs", () => {
  it.each(["readFile", "read_file"])(
    "surfaces chunk ranges for %s timeline steps",
    (toolName) => {
      expect(
        toolDetailFromArgs(toolName, {
          filePath: "/workspace/src/agent.ts",
          startLine: 201,
          endLine: 400,
        }),
      ).toBe("agent.ts, lines 201 to 400");
    },
  );

  it("keeps whole-file reads compact", () => {
    expect(
      toolDetailFromArgs("read_file", {
        filePath: "/workspace/src/agent.ts",
      }),
    ).toBe("agent.ts");
  });
});