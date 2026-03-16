import { z } from "zod";
import {
  knowledgeGraph,
  type KnowledgeNode,
  type KnowledgeRelationship,
} from "../../library/knowledgeGraph";

type QueryType =
  | "summary"
  | "relationships"
  | "components"
  | "related-files"
  | "stats";

type QueryKnowledgeGraphParams = {
  filePath: string;
  queryType?: QueryType;
};

type ComponentSummary = {
  type: string;
  name: string;
  line: number | undefined;
  tokenCount: number;
};

type RelationshipInfo = {
  nodeId: string;
  type: string;
  name: string;
  metadata?: Record<string, unknown>;
};

type FileSummary = {
  fileName: unknown;
  language: unknown;
  tokenCount: number;
  accessCount: number;
  lastAccessed: string;
  componentCount: number;
  components: ComponentSummary[];
  relationshipCount: number;
};

type RelationshipSummary = {
  imports: RelationshipInfo[];
  exports: RelationshipInfo[];
  calls: RelationshipInfo[];
  usedBy: Array<{
    nodeId: string;
    type: string;
    name: string;
  }>;
  contains: RelationshipInfo[];
};

type ComponentGroups = {
  functions: Array<Record<string, unknown>>;
  classes: Array<Record<string, unknown>>;
  imports: Array<Record<string, unknown>>;
  methods: Array<Record<string, unknown>>;
  other: Array<Record<string, unknown>>;
};

type RelatedFilesSummary = {
  imports: string[];
  importedBy: string[];
  allDependencies: string[];
};

type GraphStatistics = {
  nodeCount: number;
  cacheSize: number;
  cacheHits: number;
  cacheMisses: number;
  hitRate: string;
  totalTokensSaved: number;
  estimatedCostSaved: string;
};

type QueryKnowledgeGraphData =
  | FileSummary
  | RelationshipSummary
  | ComponentGroups
  | RelatedFilesSummary
  | GraphStatistics;

type QueryKnowledgeGraphResult =
  | {
      success: true;
      filePath: string;
      queryType: QueryType;
      data: QueryKnowledgeGraphData;
    }
  | {
      success: false;
      error: string;
    };

/**
 * Query the knowledge graph for code insights
 * @param {Object} params
 * @param {string} params.filePath - The file path to query
 * @param {string} [params.queryType] - Type of query: 'summary', 'relationships', 'components', 'related-files'
 * @returns {Promise<Object>} Query results from knowledge graph
 */
export async function queryKnowledgeGraph({
  filePath,
  queryType = "summary",
}: QueryKnowledgeGraphParams): Promise<QueryKnowledgeGraphResult> {
  try {
    if (!filePath) {
      return {
        success: false,
        error: "File path is required",
      };
    }

    const node = knowledgeGraph.nodes.get(filePath);

    if (!node) {
      return {
        success: false,
        error: `File not found in knowledge graph: ${filePath}. Make sure to read the file first.`,
      };
    }

    let result: QueryKnowledgeGraphData;

    switch (queryType) {
      case "summary":
        result = getFileSummary(filePath, node);
        break;

      case "relationships":
        result = getRelationships(filePath, node);
        break;

      case "components":
        result = getComponents(filePath);
        break;

      case "related-files":
        result = getRelatedFiles(filePath, node);
        break;

      case "stats":
        result = knowledgeGraph.getStatistics();
        break;

      default:
        result = getFileSummary(filePath, node);
    }

    return {
      success: true,
      filePath,
      queryType,
      data: result,
    };
  } catch (error) {
    const err = error as Error;
    return {
      success: false,
      error: err.message,
    };
  }
}

/**
 * Get file summary with basic info
 */
function getFileSummary(filePath: string, node: KnowledgeNode): FileSummary {
  const components: ComponentSummary[] = [];
  knowledgeGraph.nodes.forEach((n) => {
    if (n.metadata.filePath === filePath && n.id !== filePath) {
      components.push({
        type: n.type,
        name: n.metadata.name || n.id.split(":").pop(),
        line: n.metadata.startLine,
        tokenCount: n.tokenCount,
      });
    }
  });

  return {
    fileName: node.metadata.name,
    language: node.metadata.language,
    tokenCount: node.tokenCount,
    accessCount: node.accessCount,
    lastAccessed: new Date(node.lastAccessed).toLocaleString(),
    componentCount: components.length,
    components,
    relationshipCount: node.relationships.size,
  };
}

/**
 * Get all relationships for a file
 */
function getRelationships(
  filePath: string,
  node: KnowledgeNode
): RelationshipSummary {
  const relationships: RelationshipSummary = {
    imports: [],
    exports: [],
    calls: [],
    usedBy: [],
    contains: [],
  };

  // Direct relationships
  node.relationships.forEach(({ nodeId, type, metadata }: KnowledgeRelationship) => {
    const relNode = knowledgeGraph.nodes.get(nodeId);
    const relInfo = {
      nodeId,
      type,
      name: relNode?.metadata?.name || nodeId.split(":").pop(),
      metadata,
    };

    if (type === "imports") {
      relationships.imports.push(relInfo);
    } else if (type === "contains") {
      relationships.contains.push(relInfo);
    } else if (type === "calls") {
      relationships.calls.push(relInfo);
    }
  });

  // Reverse relationships (files that import this)
  knowledgeGraph.nodes.forEach((n) => {
    n.relationships.forEach(({ nodeId, type }) => {
      if (nodeId === filePath) {
        relationships.usedBy.push({
          nodeId: n.id,
          type,
          name: n.metadata.name || n.id.split(":").pop(),
        });
      }
    });
  });

  return relationships;
}

/**
 * Get all components in a file
 */
function getComponents(filePath: string): ComponentGroups {
  const components: ComponentGroups = {
    functions: [],
    classes: [],
    imports: [],
    methods: [],
    other: [],
  };

  knowledgeGraph.nodes.forEach((node) => {
    if (node.metadata.filePath === filePath && node.id !== filePath) {
      const component = {
        name: node.metadata.name || node.id.split(":").pop(),
        type: node.type,
        line: node.metadata.startLine,
        tokenCount: node.tokenCount,
        metadata: node.metadata,
        relationships: Array.from(node.relationships).map((rel) => ({
          type: rel.type,
          target: rel.nodeId.split(":").pop(),
        })),
      };

      switch (node.type) {
        case "function":
          components.functions.push(component);
          break;
        case "class":
          components.classes.push(component);
          break;
        case "import":
          components.imports.push(component);
          break;
        case "method":
          components.methods.push(component);
          break;
        default:
          components.other.push(component);
      }
    }
  });

  return components;
}

/**
 * Get files related to this file
 */
function getRelatedFiles(
  filePath: string,
  node: KnowledgeNode
): RelatedFilesSummary {
  const related = {
    imports: [] as string[],
    importedBy: [] as string[],
    dependencies: new Set<string>(),
  };

  // Files this file imports
  node.relationships.forEach(({ nodeId, type }) => {
    if (type === "imports") {
      const importNode = knowledgeGraph.nodes.get(nodeId);
      if (importNode?.metadata?.filePath) {
        related.imports.push(importNode.metadata.filePath);
        related.dependencies.add(importNode.metadata.filePath);
      }
    }
  });

  // Files that import this file
  knowledgeGraph.nodes.forEach((n) => {
    if (n.type === "file" && n.id !== filePath) {
      n.relationships.forEach(({ nodeId, type }) => {
        // Check if this node imports anything from our file
        const targetNode = knowledgeGraph.nodes.get(nodeId);
        if (targetNode?.metadata?.filePath === filePath) {
          related.importedBy.push(n.id);
          related.dependencies.add(n.id);
        }
      });
    }
  });

  return {
    imports: related.imports,
    importedBy: related.importedBy,
    allDependencies: Array.from(related.dependencies),
  };
}

/**
 * Tool metadata for agent system
 */
export const queryKnowledgeGraphTool = {
  description:
    "Query the knowledge graph for code insights, relationships, and component analysis. The file must be read first before querying.",
  parameters: z.object({
    filePath: z
      .string()
      .describe("The path to the file to query in the knowledge graph"),
    queryType: z
      .enum([
        "summary",
        "relationships",
        "components",
        "related-files",
        "stats",
      ])
      .default("summary")
      .describe(
        "Type of query: 'summary' (basic file info), 'relationships' (imports/exports/calls), 'components' (functions/classes), 'related-files' (dependencies), 'stats' (graph statistics)"
      ),
  }),
  execute: queryKnowledgeGraph,
};

export default queryKnowledgeGraphTool;
