import { describe, expect, it, jest } from "@jest/globals";

import CoreLsp from "../src/library/lsp/coreLsp";

describe("CoreLsp declaration fallback", () => {
  it("falls back to definition when declaration is unsupported", async () => {
    const coreLsp = new CoreLsp() as any;

    coreLsp.ensureDocumentSynced = jest.fn().mockResolvedValue({
      uri: "file:///tmp/project/src/example.ts",
      client: {
        getDeclaration: jest.fn().mockRejectedValue(new Error("Unhandled method textDocument/declaration")),
        getDefinition: jest.fn().mockResolvedValue([
          {
            uri: "file:///tmp/project/src/example.ts",
            range: { start: { line: 4, character: 2 } },
          },
        ]),
        getTypeDefinition: jest.fn().mockResolvedValue([]),
      },
    });

    const result = await coreLsp.getDeclaration("src/example.ts", 10, 3);

    expect(result).toEqual([
      {
        uri: "file:///tmp/project/src/example.ts",
        range: { start: { line: 4, character: 2 } },
      },
    ]);
    expect(coreLsp.ensureDocumentSynced).toHaveBeenCalledWith("src/example.ts", undefined);
  });
});

describe("CoreLsp definition sync", () => {
  it("uses live text when syncing a definition request", async () => {
    const coreLsp = new CoreLsp() as any;

    const sync = jest.fn().mockResolvedValue({
      uri: "file:///tmp/project/src/example.ts",
      client: {
        getDefinition: jest.fn().mockResolvedValue([]),
      },
    });
    coreLsp.ensureDocumentSynced = sync;

    await coreLsp.getDefinition("src/example.ts", 10, 3, "const value = 1;");

    expect(sync).toHaveBeenCalledWith("src/example.ts", "const value = 1;");
  });

  it("uses live text when syncing a declaration request", async () => {
    const coreLsp = new CoreLsp() as any;

    const sync = jest.fn().mockResolvedValue({
      uri: "file:///tmp/project/src/example.ts",
      client: {
        getDeclaration: jest.fn().mockResolvedValue([]),
      },
    });
    coreLsp.ensureDocumentSynced = sync;

    await coreLsp.getDeclaration("src/example.ts", 10, 3, "const value = 1;");

    expect(sync).toHaveBeenCalledWith("src/example.ts", "const value = 1;");
  });
});
