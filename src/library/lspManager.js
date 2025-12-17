/**
 * Language Server Protocol (LSP) Manager
 * Spawns and manages language servers for code intelligence
 *
 * Supported Language Servers:
 * - TypeScript/JavaScript: typescript-language-server
 * - Python: pyright
 * - More can be added as needed
 */

import { spawn } from "child_process";
import path from "path";
import { EventEmitter } from "events";

/**
 * LSP client for communicating with language servers via JSON-RPC 2.0
 */
class LSPClient extends EventEmitter {
  constructor(serverProcess, languageId) {
    super();
    this.process = serverProcess;
    this.languageId = languageId;
    this.messageId = 0;
    this.pendingRequests = new Map();
    this.buffer = "";
    this.initialized = false;

    this.setupProcessHandlers();
  }

  setupProcessHandlers() {
    this.process.stdout.on("data", (data) => {
      this.buffer += data.toString();
      this.processBuffer();
    });

    this.process.stderr.on("data", (data) => {
      console.error(`LSP ${this.languageId} stderr:`, data.toString());
    });

    this.process.on("exit", (code) => {
      console.log(`LSP ${this.languageId} exited with code ${code}`);
      this.emit("exit", code);
    });
  }

  processBuffer() {
    while (true) {
      const headerEnd = this.buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) break;

      const headers = this.buffer.substring(0, headerEnd);
      const contentLengthMatch = headers.match(/Content-Length: (\d+)/);

      if (!contentLengthMatch) {
        console.error("No Content-Length header found");
        this.buffer = this.buffer.substring(headerEnd + 4);
        continue;
      }

      const contentLength = parseInt(contentLengthMatch[1]);
      const messageStart = headerEnd + 4;

      if (this.buffer.length < messageStart + contentLength) {
        break; // Not enough data yet
      }

      const messageStr = this.buffer.substring(
        messageStart,
        messageStart + contentLength
      );
      this.buffer = this.buffer.substring(messageStart + contentLength);

      try {
        const message = JSON.parse(messageStr);
        this.handleMessage(message);
      } catch (error) {
        console.error("Failed to parse LSP message:", error);
      }
    }
  }

  handleMessage(message) {
    if (message.id && this.pendingRequests.has(message.id)) {
      const { resolve, reject } = this.pendingRequests.get(message.id);
      this.pendingRequests.delete(message.id);

      if (message.error) {
        reject(new Error(message.error.message || "LSP request failed"));
      } else {
        resolve(message.result);
      }
    } else if (message.method) {
      // Handle notifications and requests from server
      this.emit("notification", message);
    }
  }

  sendRequest(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++this.messageId;
      const message = {
        jsonrpc: "2.0",
        id,
        method,
        params,
      };

      const messageStr = JSON.stringify(message);
      const headers = `Content-Length: ${messageStr.length}\r\n\r\n`;

      this.process.stdin.write(headers + messageStr);

      this.pendingRequests.set(id, { resolve, reject });

      // Timeout after 30 seconds
      setTimeout(() => {
        if (this.pendingRequests.has(id)) {
          this.pendingRequests.delete(id);
          reject(new Error("LSP request timeout"));
        }
      }, 30000);
    });
  }

  sendNotification(method, params) {
    const message = {
      jsonrpc: "2.0",
      method,
      params,
    };

    const messageStr = JSON.stringify(message);
    const headers = `Content-Length: ${messageStr.length}\r\n\r\n`;

    this.process.stdin.write(headers + messageStr);
  }

  async initialize(rootUri, capabilities = {}) {
    const result = await this.sendRequest("initialize", {
      processId: process.pid,
      rootUri,
      capabilities: {
        textDocument: {
          hover: { contentFormat: ["plaintext", "markdown"] },
          completion: { completionItem: { snippetSupport: true } },
          definition: { linkSupport: true },
          references: {},
          documentSymbol: {},
          ...capabilities,
        },
      },
    });

    this.sendNotification("initialized", {});
    this.initialized = true;

    return result;
  }

  async openDocument(uri, languageId, version, text) {
    this.sendNotification("textDocument/didOpen", {
      textDocument: {
        uri,
        languageId,
        version,
        text,
      },
    });
  }

  async closeDocument(uri) {
    this.sendNotification("textDocument/didClose", {
      textDocument: { uri },
    });
  }

  async getHover(uri, position) {
    return this.sendRequest("textDocument/hover", {
      textDocument: { uri },
      position,
    });
  }

  async getDefinition(uri, position) {
    return this.sendRequest("textDocument/definition", {
      textDocument: { uri },
      position,
    });
  }

  async getReferences(uri, position, includeDeclaration = true) {
    return this.sendRequest("textDocument/references", {
      textDocument: { uri },
      position,
      context: { includeDeclaration },
    });
  }

  async getCompletion(uri, position) {
    return this.sendRequest("textDocument/completion", {
      textDocument: { uri },
      position,
    });
  }

  async getDocumentSymbols(uri) {
    return this.sendRequest("textDocument/documentSymbol", {
      textDocument: { uri },
    });
  }

  async shutdown() {
    await this.sendRequest("shutdown", {});
    this.sendNotification("exit", {});
  }

  kill() {
    this.process.kill();
  }
}

/**
 * LSP Manager - manages multiple language server instances
 */
class LSPManager {
  constructor() {
    this.servers = new Map();
    this.fileToServer = new Map();
    this.rootPath = null;
  }

  /**
   * Initialize LSP manager with workspace root
   */
  setRootPath(rootPath) {
    this.rootPath = rootPath;
  }

  /**
   * Get language ID from file extension
   */
  getLanguageId(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    const languageMap = {
      ".js": "javascript",
      ".jsx": "javascriptreact",
      ".ts": "typescript",
      ".tsx": "typescriptreact",
      ".py": "python",
      ".java": "java",
      ".cpp": "cpp",
      ".c": "c",
      ".go": "go",
      ".rs": "rust",
      ".rb": "ruby",
      ".php": "php",
    };
    return languageMap[ext] || null;
  }

  /**
   * Spawn appropriate language server for the given language
   */
  async spawnServer(languageId) {
    if (this.servers.has(languageId)) {
      return this.servers.get(languageId);
    }

    let serverProcess;
    let serverPath;

    try {
      switch (languageId) {
        case "typescript":
        case "typescriptreact":
        case "javascript":
        case "javascriptreact":
          // Try to use typescript-language-server
          serverProcess = spawn(
            "npx",
            ["typescript-language-server", "--stdio"],
            {
              cwd: this.rootPath || process.cwd(),
              stdio: ["pipe", "pipe", "pipe"],
            }
          );
          break;

        case "python":
          // Try to use pyright
          serverProcess = spawn("npx", ["pyright-langserver", "--stdio"], {
            cwd: this.rootPath || process.cwd(),
            stdio: ["pipe", "pipe", "pipe"],
          });
          break;

        default:
          console.warn(`No LSP server configured for language: ${languageId}`);
          return null;
      }

      const client = new LSPClient(serverProcess, languageId);

      // Initialize the server
      const rootUri = this.rootPath
        ? `file://${this.rootPath}`
        : `file://${process.cwd()}`;
      await client.initialize(rootUri);

      this.servers.set(languageId, client);
      console.log(`✓ LSP server started for ${languageId}`);

      return client;
    } catch (error) {
      console.error(
        `Failed to start LSP server for ${languageId}:`,
        error.message
      );
      return null;
    }
  }

  /**
   * Get or create LSP client for a file
   */
  async getClientForFile(filePath) {
    const languageId = this.getLanguageId(filePath);
    if (!languageId) {
      return null;
    }

    let client = this.servers.get(languageId);
    if (!client) {
      client = await this.spawnServer(languageId);
    }

    return client;
  }

  /**
   * Convert file position (line, character) to LSP position
   */
  toPosition(line, character) {
    return {
      line: line - 1, // LSP uses 0-based lines
      character: character - 1, // LSP uses 0-based characters
    };
  }

  /**
   * Get hover information at position
   */
  async getHover(filePath, line, character) {
    const client = await this.getClientForFile(filePath);
    if (!client || !client.initialized) {
      return null;
    }

    const uri = `file://${path.resolve(filePath)}`;
    const position = this.toPosition(line, character);

    try {
      const result = await client.getHover(uri, position);
      return result;
    } catch (error) {
      console.error("LSP hover failed:", error.message);
      return null;
    }
  }

  /**
   * Get definition location(s)
   */
  async getDefinition(filePath, line, character) {
    const client = await this.getClientForFile(filePath);
    if (!client || !client.initialized) {
      return null;
    }

    const uri = `file://${path.resolve(filePath)}`;
    const position = this.toPosition(line, character);

    try {
      const result = await client.getDefinition(uri, position);
      return result;
    } catch (error) {
      console.error("LSP definition failed:", error.message);
      return null;
    }
  }

  /**
   * Find all references to symbol at position
   */
  async getReferences(filePath, line, character, includeDeclaration = true) {
    const client = await this.getClientForFile(filePath);
    if (!client || !client.initialized) {
      return null;
    }

    const uri = `file://${path.resolve(filePath)}`;
    const position = this.toPosition(line, character);

    try {
      const result = await client.getReferences(
        uri,
        position,
        includeDeclaration
      );
      return result;
    } catch (error) {
      console.error("LSP references failed:", error.message);
      return null;
    }
  }

  /**
   * Get document symbols (outline)
   */
  async getDocumentSymbols(filePath) {
    const client = await this.getClientForFile(filePath);
    if (!client || !client.initialized) {
      return null;
    }

    const uri = `file://${path.resolve(filePath)}`;

    try {
      const result = await client.getDocumentSymbols(uri);
      return result;
    } catch (error) {
      console.error("LSP document symbols failed:", error.message);
      return null;
    }
  }

  /**
   * Get code completion suggestions
   */
  async getCompletion(filePath, line, character) {
    const client = await this.getClientForFile(filePath);
    if (!client || !client.initialized) {
      return null;
    }

    const uri = `file://${path.resolve(filePath)}`;
    const position = this.toPosition(line, character);

    try {
      const result = await client.getCompletion(uri, position);
      return result;
    } catch (error) {
      console.error("LSP completion failed:", error.message);
      return null;
    }
  }

  /**
   * Shutdown all language servers
   */
  async shutdown() {
    const shutdownPromises = Array.from(this.servers.values()).map((client) =>
      client.shutdown().catch((err) => console.error("Shutdown error:", err))
    );

    await Promise.all(shutdownPromises);

    // Kill any remaining processes
    this.servers.forEach((client) => {
      try {
        client.kill();
      } catch (err) {
        // Ignore
      }
    });

    this.servers.clear();
    this.fileToServer.clear();
  }
}

// Singleton instance
export const lspManager = new LSPManager();

export default LSPManager;
