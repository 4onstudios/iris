/**
 * @jest-environment node
 */

import { execFileSync } from "node:child_process";

const validateInputs = (
  schema: Record<string, unknown>,
  inputs: Array<Record<string, unknown>>,
): Array<string | null> => JSON.parse(execFileSync(process.execPath, [
  "--input-type=module",
  "-e",
  `
    import { validateMcpToolInput } from "@4onstudios/iris-agent/api/core/agent/tools/mcpTools";
    const { schema, inputs } = JSON.parse(process.argv[1]);
    console.log(JSON.stringify(inputs.map(input => validateMcpToolInput("inspect_address", schema, input))));
  `,
  JSON.stringify({ schema, inputs }),
], { cwd: process.cwd(), encoding: "utf8" }));

describe("installed ACP MCP schema validation", () => {
  it.each([
    "https://json-schema.org/draft/2019-09/schema",
    "https://json-schema.org/draft/2020-12/schema",
  ])("accepts and validates %s tool inputs", ($schema) => {
    const schema = {
      $schema,
      type: "object",
      properties: { address: { type: "string" } },
      required: ["address"],
      unevaluatedProperties: false,
    };
    const [valid, missing, wrongType, extra] = validateInputs(schema, [
      { address: "0x1000" }, {}, { address: 42 }, { address: "0x1000", extra: true },
    ]);
    expect(valid).toBeNull();
    expect(missing).toContain("Invalid arguments");
    expect(wrongType).toContain("must be string");
    expect(extra).toContain("Invalid arguments");
  });

  it("reports invalid schemas as tool errors", () => {
    expect(validateInputs({ type: "not-a-type" }, [{}])[0])
      .toContain("Invalid input schema");
  });
});
