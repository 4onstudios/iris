# Knowledge Graph Integration

The knowledge graph is now fully integrated into the Iris code editor! Here's what has been implemented:

## 🎯 What's New

### 1. **Automatic File Parsing**

When you open any code file (JavaScript, TypeScript, Python, Java, etc.), it's automatically parsed by the knowledge graph:

- **Functions** are extracted and indexed
- **Classes** and their methods are mapped
- **Imports** and dependencies are tracked
- **Relationships** between code components are established

### 2. **Enhanced `readFile` Tool**

The agent's `readFile` tool now automatically:

- Parses code files with the knowledge graph
- Returns component breakdown (functions, classes, imports)
- Provides token count for optimization
- Builds relationship maps

### 3. **New `queryKnowledgeGraph` Tool**

The agent can now query the knowledge graph for insights:

```javascript
// Query types available:
- "summary" - Get file overview, components count, tokens
- "components" - List all functions, classes, methods
- "relationships" - See imports, exports, function calls
- "related-files" - Find files that depend on this file
- "stats" - Get overall graph statistics
- "question" - Resolve natural-language questions via entity matching + multi-hop traversal
```

For question-aware retrieval, the tool now accepts:

- `question` - The natural language query to resolve
- `maxDepth` - Graph traversal depth (default `2`, max `4`)
- `maxTokens` - Token budget for assembled context

This enables multi-hop reasoning such as:

1. Match entity anchors from the question (files/functions/classes/methods)
2. Walk relationship edges (`calls`, `imports`, `contains`, `extends`, etc.)
3. Rank by lexical relevance, relationship confidence, and graph distance
4. Return compact context for downstream LLM prompts

### 4. **Knowledge Graph Hook**

React components can use the `useKnowledgeGraph` hook:

```javascript
import { useKnowledgeGraph } from '../library/useKnowledgeGraph';

const MyComponent = () => {
  const { parseFile, queryContext, getStats } = useKnowledgeGraph();

  // Parse a file
  await parseFile(filePath, content);

  // Get statistics
  const stats = getStats();
};
```

## 📊 Features

### **Code Analysis**

- Extracts functions, classes, methods, imports
- Tracks function calls and dependencies
- Maps class inheritance and interfaces
- Identifies variable usage patterns

### **Intelligent Caching**

- LRU (Least Recently Used) cache eviction
- Token-based optimization
- Cache hit/miss tracking
- Cost savings estimation

### **Relationship Tracking**

- Import/export relationships
- Function call graphs
- Class inheritance chains
- File dependency mapping

## 🚀 How to Use

### **For Users**

1. Open any code file in the editor
2. The file is automatically parsed
3. View statistics in the Observability Dashboard (🕸️ Knowledge Graph tab)

### **For the Agent**

The agent automatically uses the knowledge graph when reading files:

```
User: "What functions are in App.js?"

Agent:
1. Calls readFile("App.js") - automatically parses with knowledge graph
2. Sees component breakdown in response
3. Can call queryKnowledgeGraph for detailed analysis
```

### **Agent Instructions**

When the agent reads a file, it now receives:

```json
{
  "success": true,
  "content": "...",
  "knowledgeGraph": {
    "parsed": true,
    "language": "javascript",
    "components": [
      {"type": "function", "name": "handleClick", "line": 45},
      {"type": "class", "name": "App", "line": 12}
    ],
    "tokenCount": 1250,
    "relationships": [...]
  }
}
```

## 📈 Benefits

1. **Token Optimization**: Reuse cached analysis instead of re-parsing
2. **Better Context**: Agent understands code structure without reading entire files
3. **Faster Analysis**: Pre-indexed components and relationships
4. **Cost Savings**: Cache hits save API token costs
5. **Smarter Editing**: Understand dependencies before making changes

## 🔍 Example Workflow

```
User: "Find all places where getUserData is called"

Agent:
1. searchFiles for function definition
2. readFile (auto-parses with knowledge graph)
3. queryKnowledgeGraph with type="relationships"
4. Identifies all call sites from relationships
5. Returns complete list without reading every file
```

## 🎨 Observability

View real-time knowledge graph statistics in the Observability Dashboard:

- Total nodes indexed
- Cache hit rate
- Tokens saved
- Estimated cost savings
- Graph visualization

## 🔧 Technical Details

**Supported Languages**:

- JavaScript / JSX
- TypeScript / TSX
- Python
- Java
- Go
- C/C++

**Node Types**:

- File
- Function
- Class
- Method
- Import
- Variable

**Relationship Types**:

- imports
- exports
- calls
- extends
- implements
- uses
- contains
- belongsTo

## 🎯 Next Steps

The knowledge graph is now ready to use! Try:

1. Opening several code files
2. Checking the Observability Dashboard for stats
3. Asking the agent to analyze code relationships
4. Observing cache hits as files are re-analyzed

Enjoy faster, smarter code analysis! 🚀
