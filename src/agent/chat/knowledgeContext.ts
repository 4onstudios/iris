import { knowledgeGraph } from "../../library/knowledgeGraph";
import type { AnyRecord } from "./types";

const isToolResultsContinuationMessage = (
  message: AnyRecord | undefined,
): boolean => {
  if (!message || message.role !== "user") {
    return false;
  }

  return message.continuationType === "tool_results";
};

const buildQuestionKnowledgeGraphContext = ({
  question,
  anchorId,
  relatedFiles,
}: {
  question: string;
  anchorId?: string;
  relatedFiles: string[];
}): Array<{ id: string; preview: string }> => {
  const normalizedQuestion = (question || "").trim();
  if (!normalizedQuestion || normalizedQuestion.length < 8) {
    return [];
  }

  try {
    const kgContext = knowledgeGraph.queryByQuestion({
      question: normalizedQuestion,
      anchorId,
      relatedFiles,
      maxDepth: 2,
      maxTokens: 1500,
    });

    if (!kgContext.nodes || kgContext.nodes.length === 0) {
      return [];
    }

    const matchedTerms = kgContext.retrieval?.matchedTerms || [];
    const anchorNodeIds = kgContext.retrieval?.anchorNodeIds || [];
    const relevanceScore =
      anchorNodeIds.length * 3 +
      Math.min(matchedTerms.length, 8) +
      Math.min(kgContext.nodes.length, 5);

    const isHighConfidence =
      relevanceScore >= 7 &&
      (anchorNodeIds.length >= 1 || matchedTerms.length >= 3) &&
      kgContext.nodes.length >= 2;

    if (!isHighConfidence) {
      return [];
    }

    const anchorNames = anchorNodeIds
      .map(
        (nodeId: string) =>
          knowledgeGraph.nodes.get(nodeId)?.metadata?.name || nodeId,
      )
      .slice(0, 5)
      .join(", ");

    const headerPreview = [
      `question=${normalizedQuestion.slice(0, 140)}`,
      `terms=${matchedTerms.slice(0, 8).join(", ") || "none"}`,
      `anchors=${anchorNames || "none"}`,
      `nodes=${kgContext.nodes.length}`,
      `tokens=${kgContext.tokenCount}`,
      `score=${relevanceScore}`,
    ].join(" | ");

    const excerpt = kgContext.contextText
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 1000);

    return [
      {
        id: "knowledge_graph_question",
        preview: headerPreview,
      },
      {
        id: "knowledge_graph_context",
        preview: excerpt,
      },
    ];
  } catch (error) {
    console.warn("Failed to build question-aware KG context:", error);
    return [];
  }
};

export {
  isToolResultsContinuationMessage,
  buildQuestionKnowledgeGraphContext,
};
