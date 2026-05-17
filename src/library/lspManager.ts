/**
 * Language Server Protocol (LSP) Manager
 * Spawns and manages language servers for code intelligence
 *
 * Supported Language Servers:
 * - TypeScript/JavaScript: typescript-language-server
 * - Python: pyright
 * - More can be added as needed
 */

import {
  spawn,
  type ChildProcessWithoutNullStreams,
} from "child_process";
import { existsSync } from "fs";
import path from "path";
import { EventEmitter } from "events";

type JsonRpcId = number;

type PendingRequestHandlers = {
  // eslint-disable-next-line no-unused-vars
  resolve: (value: unknown) => void;
  // eslint-disable-next-line no-unused-vars
  reject: (reason?: unknown) => void;
};

type LspMessage = {
  id?: JsonRpcId;
  method?: string;
  result?: unknown;
  error?: {
    message?: string;
  };
};

type LspPosition = {
  line: number;
  character: number;
};

type LspSemanticLegend = {
  tokenTypes: string[];
  tokenModifiers: string[];
};

type LspSemanticTokensResult = {
  data?: number[];
};

/**
 * LSP client for communicating with language servers via JSON-RPC 2.0
 */
class LSPClient extends EventEmitter {
  process: ChildProcessWithoutNullStreams;
  languageId: string;
  messageId: number;
  pendingRequests: Map<JsonRpcId, PendingRequestHandlers>;
  buffer: string;
  initialized: boolean;
  semanticLegend: LspSemanticLegend | null;

  constructor(serverProcess: ChildProcessWithoutNullStreams, languageId: string) {
    super();
    this.process = serverProcess;
    this.languageId = languageId;
    this.messageId = 0;
    this.pendingRequests = new Map();
    this.buffer = "";
    this.initialized = false;
    this.semanticLegend = null;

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
      this.rejectAllPendingRequests(new Error(`LSP ${this.languageId} exited`));
      this.emit("exit", code);
    });

    this.process.on("error", (error) => {
      console.error(`LSP ${this.languageId} process error:`, error);
      this.rejectAllPendingRequests(error);
      this.emit("error", error);
    });
  }

  private rejectAllPendingRequests(error: Error) {
    for (const [id, handlers] of this.pendingRequests.entries()) {
      this.pendingRequests.delete(id);
      handlers.reject(error);
    }
  }

  processBuffer() {
    for (;;) {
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

  handleMessage(message: LspMessage) {
    if (message.id && this.pendingRequests.has(message.id)) {
      const handlers = this.pendingRequests.get(message.id);
      if (!handlers) {
        return;
      }

      const { resolve, reject } = handlers;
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

  sendRequest(method: string, params: unknown): Promise<unknown> {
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

  sendNotification(method: string, params: unknown) {
    const message = {
      jsonrpc: "2.0",
      method,
      params,
    };

    const messageStr = JSON.stringify(message);
    const headers = `Content-Length: ${messageStr.length}\r\n\r\n`;

    this.process.stdin.write(headers + messageStr);
  }

  async initialize(rootUri: string, capabilities: Record<string, unknown> = {}) {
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
          semanticTokens: {
            dynamicRegistration: false,
            requests: {
              full: true,
              range: false,
            },
            tokenTypes: [
              "namespace",
              "type",
              "class",
              "enum",
              "interface",
              "struct",
              "typeParameter",
              "parameter",
              "variable",
              "property",
              "enumMember",
              "event",
              "function",
              "method",
              "macro",
              "keyword",
              "modifier",
              "comment",
              "string",
              "number",
              "regexp",
              "operator",
              "decorator",
            ],
            tokenModifiers: [
              "declaration",
              "definition",
              "readonly",
              "static",
              "deprecated",
              "abstract",
              "async",
              "modification",
              "documentation",
              "defaultLibrary",
              "local",
            ],
            formats: ["relative"],
            overlappingTokenSupport: false,
            multilineTokenSupport: false,
          },
          ...capabilities,
        },
      },
    });

    const semanticProvider = (result as {
      capabilities?: { semanticTokensProvider?: { legend?: LspSemanticLegend } };
    })?.capabilities?.semanticTokensProvider;

    if (
      semanticProvider?.legend?.tokenTypes &&
      semanticProvider?.legend?.tokenModifiers
    ) {
      this.semanticLegend = {
        tokenTypes: semanticProvider.legend.tokenTypes,
        tokenModifiers: semanticProvider.legend.tokenModifiers,
      };
    }

    this.sendNotification("initialized", {});
    this.initialized = true;

    return result;
  }

  async openDocument(uri: string, languageId: string, version: number, text: string) {
    this.sendNotification("textDocument/didOpen", {
      textDocument: {
        uri,
        languageId,
        version,
        text,
      },
    });
  }

  async closeDocument(uri: string) {
    this.sendNotification("textDocument/didClose", {
      textDocument: { uri },
    });
  }

  async getHover(uri: string, position: LspPosition) {
    return this.sendRequest("textDocument/hover", {
      textDocument: { uri },
      position,
    });
  }

  async getDefinition(uri: string, position: LspPosition) {
    return this.sendRequest("textDocument/definition", {
      textDocument: { uri },
      position,
    });
  }

  async getReferences(
    uri: string,
    position: LspPosition,
    includeDeclaration = true
  ) {
    return this.sendRequest("textDocument/references", {
      textDocument: { uri },
      position,
      context: { includeDeclaration },
    });
  }

  async getCompletion(uri: string, position: LspPosition) {
    return this.sendRequest("textDocument/completion", {
      textDocument: { uri },
      position,
    });
  }

  async getDocumentSymbols(uri: string) {
    return this.sendRequest("textDocument/documentSymbol", {
      textDocument: { uri },
    });
  }

  async getSemanticTokens(uri: string) {
    return this.sendRequest("textDocument/semanticTokens/full", {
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
  servers: Map<string, LSPClient>;
  fileToServer: Map<string, string>;
  rootPath: string | null;

  constructor() {
    this.servers = new Map();
    this.fileToServer = new Map();
    this.rootPath = null;
  }

  /**
   * Initialize LSP manager with workspace root
   */
  setRootPath(rootPath: string | null) {
    this.rootPath = rootPath;
  }

  getLocalBinaryPath(binaryName: string): string {
    const binDir = path.join(this.rootPath || process.cwd(), "node_modules", ".bin");

    if (process.platform === "win32") {
      // Probe candidates in priority order: .cmd shim, .exe, bare name.
      // Different package managers (npm, pnpm, yarn) produce different shim types.
      for (const ext of [".cmd", ".exe", ""]) {
        const candidate = path.join(binDir, `${binaryName}${ext}`);
        if (existsSync(candidate)) {
          return candidate;
        }
      }
      // No candidate found — return the .cmd path so the caller's existsSync check fails cleanly.
      return path.join(binDir, `${binaryName}.cmd`);
    }

    return path.join(binDir, binaryName);
  }

  /**
   * Get language ID from file extension
   */
  getLanguageId(filePath: string): string | null {
    const ext = path.extname(filePath).toLowerCase();
    const languageMap: Record<string, string> = {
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
  async spawnServer(languageId: string): Promise<LSPClient | null> {
    if (this.servers.has(languageId)) {
      return this.servers.get(languageId) ?? null;
    }

    let serverProcess: ChildProcessWithoutNullStreams;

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
          // Prefer the local pyright binary to avoid npm registry lookup failures.
          {
            const pyrightLangserverPath = this.getLocalBinaryPath("pyright-langserver");
            if (existsSync(pyrightLangserverPath)) {
              serverProcess = spawn(pyrightLangserverPath, ["--stdio"], {
                cwd: this.rootPath || process.cwd(),
                stdio: ["pipe", "pipe", "pipe"],
              });
            } else {
              serverProcess = spawn(
                "npx",
                ["-y", "-p", "pyright", "pyright-langserver", "--stdio"],
                {
                  cwd: this.rootPath || process.cwd(),
                  stdio: ["pipe", "pipe", "pipe"],
                },
              );
            }
          }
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
      const err = error as Error;
      console.error(
        `Failed to start LSP server for ${languageId}:`,
        err.message
      );
      return null;
    }
  }

  /**
   * Get or create LSP client for a file
   */
  async getClientForFile(filePath: string): Promise<LSPClient | null> {
    const languageId = this.getLanguageId(filePath);
    if (!languageId) {
      return null;
    }

    let client: LSPClient | null = this.servers.get(languageId) ?? null;
    if (!client) {
      client = await this.spawnServer(languageId);
    }

    return client;
  }

  async getClientForLanguage(languageId: string): Promise<LSPClient | null> {
    let client: LSPClient | null = this.servers.get(languageId) ?? null;
    if (!client) {
      client = await this.spawnServer(languageId);
    }

    return client;
  }

  /**
   * Convert file position (line, character) to LSP position
   */
  toPosition(line: number, character: number): LspPosition {
    return {
      line: line - 1, // LSP uses 0-based lines
      character: character - 1, // LSP uses 0-based characters
    };
  }

  /**
   * Get hover information at position
   */
  async getHover(filePath: string, line: number, character: number) {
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
      console.error("LSP hover failed:", (error as Error).message);
      return null;
    }
  }

  /**
   * Get definition location(s)
   */
  async getDefinition(filePath: string, line: number, character: number) {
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
      console.error("LSP definition failed:", (error as Error).message);
      return null;
    }
  }

  /**
   * Find all references to symbol at position
   */
  async getReferences(
    filePath: string,
    line: number,
    character: number,
    includeDeclaration = true
  ) {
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
      console.error("LSP references failed:", (error as Error).message);
      return null;
    }
  }

  /**
   * Get document symbols (outline)
   */
  async getDocumentSymbols(filePath: string) {
    const client = await this.getClientForFile(filePath);
    if (!client || !client.initialized) {
      return null;
    }

    const uri = `file://${path.resolve(filePath)}`;

    try {
      const result = await client.getDocumentSymbols(uri);
      return result;
    } catch (error) {
      console.error("LSP document symbols failed:", (error as Error).message);
      return null;
    }
  }

  /**
   * Get code completion suggestions
   */
  async getCompletion(filePath: string, line: number, character: number) {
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
      console.error("LSP completion failed:", (error as Error).message);
      return null;
    }
  }

  async getSemanticTokensForCode(
    filePath: string,
    languageId: string,
    code: string,
  ): Promise<
    | {
        data: number[];
        legend: LspSemanticLegend | null;
        languageId: string;
      }
    | null
  > {
    const client = await this.getClientForLanguage(languageId);
    if (!client || !client.initialized) {
      return null;
    }

    // Skip the request if the server didn't advertise semantic token support
    // during initialization — sending the request would result in a
    // "Unhandled method textDocument/semanticTokens/full" error from the server.
    if (!client.semanticLegend) {
      return null;
    }

    const uri = `file://${path.resolve(filePath)}`;

    try {
      await client.openDocument(uri, languageId, 1, code);
      const result = (await client.getSemanticTokens(uri)) as
        | LspSemanticTokensResult
        | null;

      return {
        data: Array.isArray(result?.data) ? result.data : [],
        legend: client.semanticLegend,
        languageId,
      };
    } catch (error) {
      console.warn("LSP semantic tokens failed:", (error as Error).message);
      return null;
    } finally {
      try {
        await client.closeDocument(uri);
      } catch (_closeError) {
        // Ignore close errors for transient semantic-token requests.
      }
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
