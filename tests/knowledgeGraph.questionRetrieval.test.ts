import { knowledgeGraph } from "../api/core/library/knowledgeGraph";
import { queryKnowledgeGraph } from "../api/core/agent/tools/queryKnowledgeGraph";

describe("knowledge graph question retrieval", () => {
  beforeEach(() => {
    knowledgeGraph.clear();
  });

  it("returns multi-hop question context with anchors and preview", async () => {
    knowledgeGraph.indexFile({
      path: "/workspace/src/b.ts",
      name: "b.ts",
      language: "javascript",
      content: `
export function getUserData() {
  return { id: 1, name: "Ada" };
}
`,
    });

    knowledgeGraph.indexFile({
      path: "/workspace/src/a.ts",
      name: "a.ts",
      language: "javascript",
      content: `
import { getUserData } from "./b";

export function loadUser() {
  return getUserData();
}
`,
    });

    const result = await queryKnowledgeGraph({
      queryType: "question",
      filePath: "/workspace/src/a.ts",
      question: "Where is getUserData used and what file defines it?",
      maxDepth: 2,
      maxTokens: 2000,
    });

    expect(result.success).toBe(true);
    if (!result.success) {
      throw new Error("queryKnowledgeGraph failed");
    }

    expect(result.queryType).toBe("question");
    expect(result.data).toMatchObject({
      question: "Where is getUserData used and what file defines it?",
    });

    const data = result.data as {
      matchedTerms: string[];
      anchorNodes: Array<{ id: string; type: string; name: unknown }>;
      nodeCount: number;
      tokenCount: number;
      contextPreview: string;
    };

    expect(data.matchedTerms.length).toBeGreaterThan(0);
    expect(data.anchorNodes.length).toBeGreaterThan(0);
    expect(data.nodeCount).toBeGreaterThan(0);
    expect(data.tokenCount).toBeGreaterThan(0);
    expect(data.contextPreview).toContain("getUserData");

    const anchorIds = data.anchorNodes.map((node) => node.id);
    expect(anchorIds.some((id) => id.includes("a.ts") || id.includes("b.ts"))).toBe(true);
  });

  it("returns empty context for unmatched question", async () => {
    knowledgeGraph.indexFile({
      path: "/workspace/src/only.ts",
      name: "only.ts",
      language: "javascript",
      content: `
export const answer = 42;
`,
    });

    const result = await queryKnowledgeGraph({
      queryType: "question",
      question: "quantum harmonics in astrophysical spectrogram lattices",
      maxDepth: 2,
      maxTokens: 1000,
    });

    expect(result.success).toBe(true);
    if (!result.success) {
      throw new Error("queryKnowledgeGraph failed");
    }

    const data = result.data as {
      anchorNodes: Array<{ id: string }>;
      nodeCount: number;
      tokenCount: number;
      contextPreview: string;
    };

    expect(data.anchorNodes.length).toBe(0);
    expect(data.nodeCount).toBe(0);
    expect(data.tokenCount).toBe(0);
    expect(data.contextPreview).toBe("");
  });
});
