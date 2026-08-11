import {
  serializeToolResultForContinuation as serializeClientToolResult,
  serializeToolResultsForContinuation as serializeClientToolResults,
} from "../src/containers/chat/toolResultSerialization";
import {
  serializeToolResultForContinuation as serializeApiToolResult,
  serializeToolResultsForContinuation as serializeApiToolResults,
} from "../api/core/containers/chat/toolResultSerialization";

const implementations = [
  {
    label: "client serializer",
    serializeOne: serializeClientToolResult,
    serializeMany: serializeClientToolResults,
  },
  {
    label: "api serializer",
    serializeOne: serializeApiToolResult,
    serializeMany: serializeApiToolResults,
  },
];

describe("serializeToolResultForContinuation", () => {
  implementations.forEach(({ label, serializeOne, serializeMany }) => {
    describe(label, () => {
      it("includes stderr in the output fallback chain", () => {
        const serialized = serializeOne({
          tool: "runTerminalCommand",
          name: "runTerminalCommand",
          status: "completed",
          result: {
            success: false,
            exitCode: 1,
            stdout: "",
            stderr: "PackagesNotFoundError: torch not found",
            error: "Command failed",
          },
        });

        expect(serialized).toContain("PackagesNotFoundError: torch not found");
        expect(serialized).toContain("Status: failed");
      });

      it("marks status as failed when success is false", () => {
        const serialized = serializeOne({
          tool: "executeCommand",
          name: "executeCommand",
          status: "completed",
          result: {
            success: false,
            exitCode: 1,
          },
        });

        expect(serialized).toContain("Status: failed");
      });

      it("marks status as failed for non-zero exitCode", () => {
        const serialized = serializeOne({
          tool: "executeCommand",
          name: "executeCommand",
          status: "completed",
          result: {
            success: true,
            exitCode: 127,
          },
        });

        expect(serialized).toContain("Status: failed");
      });

      it("keeps provided status when result indicates success", () => {
        const serialized = serializeOne({
          tool: "executeCommand",
          name: "executeCommand",
          status: "completed",
          result: {
            success: true,
            exitCode: 0,
            stdout: "ok",
          },
        });

        expect(serialized).toContain("Status: completed");
      });

      it("truncates oversized single-tool serialization for synthesis", () => {
        const serialized = serializeOne({
          tool: "readFile",
          status: "completed",
          result: {
            output: "x".repeat(20_000),
          },
        });

        expect(serialized.length).toBeLessThanOrEqual(12_000);
        expect(serialized).toContain("[truncated for final-answer synthesis]");
      });

      it("caps aggregate continuation payload and omits oldest results", () => {
        const toolResults = Array.from({ length: 40 }, (_, index) => ({
          tool: `tool-${index}`,
          status: "completed",
          result: {
            output: `${String(index).padStart(2, "0")}:` + "a".repeat(11_500),
          },
        }));

        const serialized = serializeMany(toolResults);
        expect(serialized).toContain("omitted for payload safety");
        expect(serialized).toContain("Tool: tool-39");
        expect(serialized).not.toContain("Tool: tool-0");
      });
    });
  });
});
