/**
 * Core LSP manager for language intelligence.
 * Connects to language servers via JSON-RPC 2.0 and delegates server startup
 * to the shared server manager.
 */

import { spawn, type ChildProcessWithoutNullStreams } from "child_process";
import { EventEmitter } from "events";
import path from "path";
import { pathToFileURL } from "url";
import { serverManager } from "./serverManager";
import type {
  JsonRpcId,
  LspMessage,
  LspPosition,
  LspSemanticLegend,
  LspSemanticTokensResult,
  PendingRequestHandlers,
} from "./protocol";

class LSPClient extends EventEmitter {
  process: ChildProcessWithoutNullStreams;
  languageId: string;
  messageId: number;
  pendingRequests: Map<JsonRpcId, PendingRequestHandlers>;
  buffer: Buffer;
  initialized: boolean;
  semanticLegend: LspSemanticLegend | null;

  constructor(serverProcess: ChildProcessWithoutNullStreams, languageId: string) {
    super();
    this.process = serverProcess;
    this.languageId = languageId;
    this.messageId = 0;
    this.pendingRequests = new Map();
    this.buffer = Buffer.alloc(0);
    this.initialized = false;
    this.semanticLegend = null;

    this.setupProcessHandlers();
  }

  setupProcessHandlers() {
    this.process.stdout.on("data", (data) => {
      this.buffer = Buffer.concat([this.buffer, data as Buffer]);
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
    const headerDelimiter = Buffer.from("\r\n\r\n");

    for (;;) {
      const headerEnd = this.buffer.indexOf(headerDelimiter);
      if (headerEnd === -1) break;

      const headers = this.buffer.subarray(0, headerEnd).toString("utf8");
      const contentLengthMatch = headers.match(/Content-Length:\s*(\d+)/i);

      if (!contentLengthMatch) {
        console.error("No Content-Length header found");
        this.buffer = this.buffer.subarray(headerEnd + headerDelimiter.length);
        continue;
      }

      const contentLength = Number.parseInt(contentLengthMatch[1] || "0", 10);
      const messageStart = headerEnd + headerDelimiter.length;

      if (this.buffer.length < messageStart + contentLength) {
        break;
      }

      const messageBytes = this.buffer.subarray(messageStart, messageStart + contentLength);
      const messageStr = messageBytes.toString("utf8");
      this.buffer = this.buffer.subarray(messageStart + contentLength);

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
      const messageBuffer = Buffer.from(messageStr, "utf8");
      const headers = Buffer.from(
        `Content-Length: ${messageBuffer.byteLength}\r\n\r\n`,
        "utf8",
      );

      this.process.stdin.write(Buffer.concat([headers, messageBuffer]));

      this.pendingRequests.set(id, { resolve, reject });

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
    const messageBuffer = Buffer.from(messageStr, "utf8");
    const headers = Buffer.from(
      `Content-Length: ${messageBuffer.byteLength}\r\n\r\n`,
      "utf8",
    );

    this.process.stdin.write(Buffer.concat([headers, messageBuffer]));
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
            requests: { full: true, range: false },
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

    if (semanticProvider?.legend?.tokenTypes && semanticProvider?.legend?.tokenModifiers) {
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
      textDocument: { uri, languageId, version, text },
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

  async getReferences(uri: string, position: LspPosition, includeDeclaration = true) {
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

class CoreLsp {
  private servers: Map<string, LSPClient>;
  private rootPath: string | null;

  constructor() {
    this.servers = new Map();
    this.rootPath = null;
  }

  connect(rootPath: string | null) {
    this.rootPath = rootPath;
    serverManager.setWorkspaceRoot(rootPath);
  }

  setRootPath(rootPath: string | null) {
    this.connect(rootPath);
  }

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

  async spawnServer(languageId: string): Promise<LSPClient | null> {
    if (this.servers.has(languageId)) {
      return this.servers.get(languageId) ?? null;
    }

    try {
      const launchSpec = await serverManager.resolveLaunchSpec(languageId);

      if (!launchSpec) {
        console.warn(`No LSP server configured for language: ${languageId}`);
        return null;
      }

      const serverProcess = spawn(launchSpec.command, launchSpec.args, {
        cwd: launchSpec.cwd || this.rootPath || process.cwd(),
        stdio: ["pipe", "pipe", "pipe"],
      });

      const client = new LSPClient(serverProcess, languageId);
      const rootUri = pathToFileURL(this.rootPath || process.cwd()).toString();
      await client.initialize(rootUri);

      this.servers.set(languageId, client);
      return client;
    } catch (error) {
      const err = error as Error;
      console.error(`Failed to start LSP server for ${languageId}:`, err.message);
      return null;
    }
  }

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

  toPosition(line: number, character: number): LspPosition {
    return {
      line: line - 1,
      character: character - 1,
    };
  }

  async getHover(filePath: string, line: number, character: number) {
    const client = await this.getClientForFile(filePath);
    if (!client || !client.initialized) {
      return null;
    }

    const uri = pathToFileURL(path.resolve(filePath)).toString();
    try {
      return await client.getHover(uri, this.toPosition(line, character));
    } catch (error) {
      console.error("LSP hover failed:", (error as Error).message);
      return null;
    }
  }

  async getDefinition(filePath: string, line: number, character: number) {
    const client = await this.getClientForFile(filePath);
    if (!client || !client.initialized) {
      return null;
    }

    const uri = pathToFileURL(path.resolve(filePath)).toString();
    try {
      return await client.getDefinition(uri, this.toPosition(line, character));
    } catch (error) {
      console.error("LSP definition failed:", (error as Error).message);
      return null;
    }
  }

  async getReferences(filePath: string, line: number, character: number, includeDeclaration = true) {
    const client = await this.getClientForFile(filePath);
    if (!client || !client.initialized) {
      return null;
    }

    const uri = pathToFileURL(path.resolve(filePath)).toString();
    try {
      return await client.getReferences(uri, this.toPosition(line, character), includeDeclaration);
    } catch (error) {
      console.error("LSP references failed:", (error as Error).message);
      return null;
    }
  }

  async getDocumentSymbols(filePath: string) {
    const client = await this.getClientForFile(filePath);
    if (!client || !client.initialized) {
      return null;
    }

    const uri = pathToFileURL(path.resolve(filePath)).toString();
    try {
      return await client.getDocumentSymbols(uri);
    } catch (error) {
      console.error("LSP document symbols failed:", (error as Error).message);
      return null;
    }
  }

  async getCompletion(filePath: string, line: number, character: number) {
    const client = await this.getClientForFile(filePath);
    if (!client || !client.initialized) {
      return null;
    }

    const uri = pathToFileURL(path.resolve(filePath)).toString();
    try {
      return await client.getCompletion(uri, this.toPosition(line, character));
    } catch (error) {
      console.error("LSP completion failed:", (error as Error).message);
      return null;
    }
  }

  async getSemanticTokensForCode(filePath: string, languageId: string, code: string) {
    const client = await this.getClientForLanguage(languageId);
    if (!client || !client.initialized || !client.semanticLegend) {
      return null;
    }

    const uri = pathToFileURL(path.resolve(filePath)).toString();

    try {
      await client.openDocument(uri, languageId, 1, code);
      const result = (await client.getSemanticTokens(uri)) as LspSemanticTokensResult | null;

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
      } catch {
        // Ignore close errors for transient semantic-token requests.
      }
    }
  }

  async shutdown() {
    const shutdownPromises = Array.from(this.servers.values()).map((client) =>
      client.shutdown().catch((err) => console.error("Shutdown error:", err)),
    );

    await Promise.all(shutdownPromises);

    this.servers.forEach((client) => {
      try {
        client.kill();
      } catch {
        // Ignore
      }
    });

    this.servers.clear();
  }
}

export const coreLsp = new CoreLsp();

export default CoreLsp;