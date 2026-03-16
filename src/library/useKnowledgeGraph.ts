/**
 * Hook for Knowledge Graph Integration
 * Automatically indexes and parses files as they are opened or edited
 */

import { useEffect, useCallback } from "react";
import { knowledgeGraph } from "./knowledgeGraph";
import { eventBus, Events } from "./eventBus";

type KnowledgeRelationship = {
  nodeId: string;
  type: string;
  metadata?: unknown;
};

type KnowledgeNodeView = {
  id: string;
  type: string;
  tokenCount: number;
  accessCount: number;
  lastAccessed: number;
  metadata: Record<string, unknown>;
  relationships: Set<KnowledgeRelationship>;
};

type KnowledgeGraphInternalView = {
  nodes: Map<string, KnowledgeNodeView>;
};

/**
 * Hook to integrate knowledge graph with file operations
 */
export const useKnowledgeGraph = () => {
  const internalGraph = knowledgeGraph as unknown as KnowledgeGraphInternalView;

  useEffect(() => {
    // Initialize knowledge graph event listeners
    console.log("Knowledge Graph initialized");

    return () => {
      // Cleanup if needed
    };
  }, []);

  /**
   * Parse and index a file in the knowledge graph
   */
  const parseFile = useCallback(async (filePath, content, language = null) => {
    try {
      if (!content) {
        console.warn("No content provided for parsing:", filePath);
        return null;
      }

      // Detect language if not provided
      const fileLanguage = language || detectLanguageFromPath(filePath);

      // Index the file in knowledge graph
      knowledgeGraph.indexFile({
        path: filePath,
        name: filePath.split("/").pop(),
        content,
        language: fileLanguage,
      });

      // Get statistics after indexing
      const stats = knowledgeGraph.getStatistics();

      console.log("File parsed by knowledge graph:", {
        file: filePath,
        language: fileLanguage,
        nodeCount: stats.nodeCount,
      });

      return {
        success: true,
        stats,
      };
    } catch (error) {
      console.error("Error parsing file with knowledge graph:", error);
      return {
        success: false,
        error: error.message,
      };
    }
  }, []);

  /**
   * Query context from knowledge graph
   */
  const queryContext = useCallback(
    (type, id, relatedFiles = [], maxTokens = 4000) => {
      return knowledgeGraph.queryContext({
        type,
        id,
        relatedFiles,
        maxTokens,
      });
    },
    []
  );

  /**
   * Get knowledge graph statistics
   */
  const getStats = useCallback(() => {
    return knowledgeGraph.getStatistics();
  }, []);

  /**
   * Export graph for visualization
   */
  const exportGraph = useCallback(() => {
    return knowledgeGraph.exportGraph();
  }, []);

  /**
   * Clear knowledge graph
   */
  const clearGraph = useCallback(() => {
    knowledgeGraph.clear();
  }, []);

  /**
   * Get related files based on imports and dependencies
   */
  const getRelatedFiles = useCallback((filePath) => {
    const node = internalGraph.nodes.get(filePath);
    if (!node) return [];

    const relatedFiles = new Set();

    // Get files this file imports
    node.relationships.forEach(({ nodeId, type }) => {
      if (type === "imports") {
        // Try to resolve the import to a file path
        const importNode = internalGraph.nodes.get(nodeId);
        if (importNode && importNode.metadata.filePath) {
          relatedFiles.add(String(importNode.metadata.filePath));
        }
      }
    });

    // Get files that import this file
    internalGraph.nodes.forEach((n) => {
      n.relationships.forEach(({ nodeId, type }) => {
        if (type === "imports" && nodeId === filePath) {
          relatedFiles.add(n.id);
        }
      });
    });

    return Array.from(relatedFiles);
  }, []);

  /**
   * Get code summary for a file
   */
  const getCodeSummary = useCallback((filePath) => {
    const node = internalGraph.nodes.get(filePath);
    if (!node) {
      return {
        exists: false,
        message: "File not indexed",
      };
    }

    const summary = {
      exists: true,
      filePath: node.id,
      type: node.type,
      tokenCount: node.tokenCount,
      accessCount: node.accessCount,
      lastAccessed: new Date(node.lastAccessed).toLocaleString(),
      components: [],
      relationships: [],
    };

    // Get component nodes
    internalGraph.nodes.forEach((n) => {
      if (n.metadata.filePath === filePath) {
        summary.components.push({
          type: n.type,
          name: n.metadata.name || n.id.split(":").pop(),
          tokenCount: n.tokenCount,
          metadata: n.metadata,
        });
      }
    });

    // Get relationships
    node.relationships.forEach(({ nodeId, type, metadata }) => {
      summary.relationships.push({
        target: nodeId,
        type,
        metadata,
      });
    });

    return summary;
  }, [internalGraph]);

  return {
    parseFile,
    queryContext,
    getStats,
    exportGraph,
    clearGraph,
    getRelatedFiles,
    getCodeSummary,
  };
};

/**
 * Detect language from file path
 */
function detectLanguageFromPath(filePath) {
  const ext = filePath.split(".").pop()?.toLowerCase();
  const langMap = {
    js: "javascript",
    jsx: "jsx",
    ts: "typescript",
    tsx: "tsx",
    py: "python",
    java: "java",
    go: "go",
    cpp: "cpp",
    c: "c",
    cs: "csharp",
    rb: "ruby",
    php: "php",
    swift: "swift",
    kt: "kotlin",
    rs: "rust",
  };
  return langMap[ext] || "text";
}

export default useKnowledgeGraph;
