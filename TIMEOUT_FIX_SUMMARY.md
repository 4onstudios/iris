# 504 Gateway Timeout Fix - Summary

## Issue Diagnosed

You were experiencing a **504 Gateway Timeout** error when making requests to `/api/agent/chat`. The investigation revealed two critical issues:

### 1. **Backend Server Crash** (Primary Issue)

```
Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/Users/uka.osim/iris/src/library/eventBus'
```

The server was failing to start due to **missing `.js` file extensions** in ES module imports. Node.js ES modules (type: "module") require explicit file extensions.

### 2. **Insufficient Timeout** (Secondary Issue)

- **Default server timeout**: ~2 minutes (120 seconds)
- **LSP operations**: Can take longer due to:
  - Language server initialization (typescript-language-server, pyright)
  - Large codebase analysis
  - Multiple tool executions in sequence
  - Agent reasoning with complex prompts

## Fixes Applied

### ✅ Fixed Missing Module Extensions

**File: `src/library/knowledgeGraph.js`**

```javascript
// Before (caused crash):
import { eventBus, Events } from "./eventBus";
import { createDefaultMatcher } from "./patternMatcher";

// After (fixed):
import { eventBus, Events } from "./eventBus.js";
import { createDefaultMatcher } from "./patternMatcher.js";
```

**File: `src/library/useKnowledgeGraph.js`**

```javascript
// Before (would cause crash if loaded server-side):
import { knowledgeGraph } from "./knowledgeGraph";
import { eventBus, Events } from "./eventBus";

// After (fixed):
import { knowledgeGraph } from "./knowledgeGraph.js";
import { eventBus, Events } from "./eventBus.js";
```

### ✅ Increased Server Timeout

**File: `server.js`**

```javascript
// Added 5-minute timeout for long-running operations
const TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

const server = app.listen(port, () => {
  console.log(`Server running on port ${port}`);
  console.log(`Request timeout set to ${TIMEOUT_MS / 1000} seconds`);
});

server.timeout = TIMEOUT_MS;
```

**File: `api/agent.js`**

```javascript
router.post("/chat", async (req, res) => {
  // Set longer timeout for this specific route
  req.setTimeout(5 * 60 * 1000);
  res.setTimeout(5 * 60 * 1000);

  // ... rest of handler
});
```

**File: `src/containers/ChatBot.js`**

```javascript
const response = await axios.post(
  "/api/agent/chat",
  {
    /* request body */
  },
  {
    signal: abortSignal,
    timeout: 5 * 60 * 1000, // 5 minutes client-side timeout
  }
);
```

## Why This Happened

### Missing Extensions

ES modules in Node.js **require explicit file extensions** for relative imports. This is different from:

- **CommonJS** (require): Extensions are optional
- **Webpack/React**: Extensions are optional (handled by bundler)
- **TypeScript**: Extensions are optional (handled by compiler)

When you run `node server.js` with ES modules, Node.js needs exact file paths.

### Timeout Issues

The default Express/HTTP timeout (2 minutes) is too short for:

1. **First LSP call**: Spawns language server (~1-2 seconds)
2. **Large projects**: More files to analyze
3. **Complex queries**: Multiple tool calls in sequence
4. **AI reasoning**: GPT-4 can take 10-30 seconds per response

With 5-10 tool calls, you can easily exceed 2 minutes.

## Current Status ✅

- ✅ **Server running**: Port 8080
- ✅ **Timeout configured**: 300 seconds (5 minutes)
- ✅ **Module imports fixed**: All `.js` extensions added
- ✅ **Client timeout increased**: 5 minutes for axios
- ✅ **Changes committed**: Commit `804a003`

## Verification

Check terminal output:

```
Server running on port 8080
Request timeout set to 300 seconds
```

## Testing Recommendations

1. **Try a simple query first**: "What files are in this workspace?"
2. **Test LSP tools**: "What are the symbols in src/agent/index.js?"
3. **Test complex operations**: "Analyze the codebase and suggest improvements"

If you still see timeouts with the 5-minute limit, consider:

- Breaking up very large queries
- Using streaming responses (currently disabled)
- Optimizing LSP tool usage (caching, batching)

## Next Steps

If issues persist:

1. **Check backend logs**: Look for errors in the node server terminal
2. **Monitor LSP processes**: `ps aux | grep "typescript-language-server\|pyright"`
3. **Test LSP directly**: Use tools individually to isolate issues
4. **Increase timeout further**: Adjust `TIMEOUT_MS` if needed

## Files Modified

- ✅ `server.js` - Added server timeout configuration
- ✅ `api/agent.js` - Added route-specific timeouts
- ✅ `src/containers/ChatBot.js` - Increased client timeout
- ✅ `src/library/knowledgeGraph.js` - Fixed module imports
- ✅ `src/library/useKnowledgeGraph.js` - Fixed module imports

---

**The server is now ready to handle long-running LSP operations!** 🚀
