/**
 * Core LSP manager for language intelligence.
 * Connects to language servers via JSON-RPC 2.0 and delegates server startup
 * to the shared server manager.
 */

import { spawn, type ChildProcessWithoutNullStreams } from "child_process";
import { EventEmitter } from "events";
import fs from "fs/promises";
import path from "path";
import { pathToFileURL } from "url";
import { serverManager } from "./serverManager.js";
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
  textDocumentSyncKind: 0 | 1 | 2;

  constructor(serverProcess: ChildProcessWithoutNullStreams, languageId: string) {
    super();
    this.process = serverProcess;
    this.languageId = languageId;
    this.messageId = 0;
    this.pendingRequests = new Map();
    this.buffer = Buffer.alloc(0);
    this.initialized = false;
    this.semanticLegend = null;
    this.textDocumentSyncKind = 1;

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
          codeAction: {
            codeActionLiteralSupport: {
              codeActionKind: {
                valueSet: ["quickfix", "refactor", "source"],
              },
            },
          },
          rename: { prepareSupport: true },
          formatting: {},
          signatureHelp: {
            signatureInformation: {
              documentationFormat: ["plaintext", "markdown"],
            },
          },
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
        workspace: {
          symbol: {},
          didChangeConfiguration: { dynamicRegistration: true },
          didChangeWatchedFiles: { dynamicRegistration: true },
        },
      },
    });

    const capabilitiesResult = result as {
      capabilities?: {
        semanticTokensProvider?: { legend?: LspSemanticLegend };
        textDocumentSync?:
          | number
          | {
              change?: number;
            };
      };
    };

    const semanticProvider = capabilitiesResult?.capabilities?.semanticTokensProvider;

    if (semanticProvider?.legend?.tokenTypes && semanticProvider?.legend?.tokenModifiers) {
      this.semanticLegend = {
        tokenTypes: semanticProvider.legend.tokenTypes,
        tokenModifiers: semanticProvider.legend.tokenModifiers,
      };
    }

    const textDocumentSync = capabilitiesResult?.capabilities?.textDocumentSync;
    if (typeof textDocumentSync === "number") {
      this.textDocumentSyncKind = textDocumentSync === 2 ? 2 : 1;
    } else if (typeof textDocumentSync?.change === "number") {
      this.textDocumentSyncKind = textDocumentSync.change === 2 ? 2 : 1;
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

  async changeDocument(
    uri: string,
    version: number,
    text: string,
    range?: {
      start: LspPosition;
      end: LspPosition;
    },
  ) {
    const contentChanges =
      this.textDocumentSyncKind === 2 && range
        ? [{ range, text }]
        : [{ text }];

    this.sendNotification("textDocument/didChange", {
      textDocument: { uri, version },
      contentChanges,
    });
  }

  async saveDocument(uri: string, text?: string) {
    this.sendNotification("textDocument/didSave", {
      textDocument: { uri },
      ...(typeof text === "string" ? { text } : {}),
    });
  }

  async didChangeConfiguration(settings: Record<string, unknown>) {
    this.sendNotification("workspace/didChangeConfiguration", {
      settings,
    });
  }

  async didChangeWatchedFiles(changes: Array<{ uri: string; type: 1 | 2 | 3 }>) {
    this.sendNotification("workspace/didChangeWatchedFiles", {
      changes,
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

  async getCodeActions(
    uri: string,
    range: { start: LspPosition; end: LspPosition },
    context: { diagnostics?: unknown[]; only?: string[]; triggerKind?: number } = {},
  ) {
    return this.sendRequest("textDocument/codeAction", {
      textDocument: { uri },
      range,
      context,
    });
  }

  async rename(uri: string, position: LspPosition, newName: string) {
    return this.sendRequest("textDocument/rename", {
      textDocument: { uri },
      position,
      newName,
    });
  }

  async formatting(
    uri: string,
    options: {
      tabSize: number;
      insertSpaces: boolean;
      trimTrailingWhitespace?: boolean;
      insertFinalNewline?: boolean;
      trimFinalNewlines?: boolean;
    },
  ) {
    return this.sendRequest("textDocument/formatting", {
      textDocument: { uri },
      options,
    });
  }

  async workspaceSymbol(query: string) {
    return this.sendRequest("workspace/symbol", {
      query,
    });
  }

  async signatureHelp(uri: string, position: LspPosition) {
    return this.sendRequest("textDocument/signatureHelp", {
      textDocument: { uri },
      position,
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

type LspDiagnostic = {
  range?: {
    start?: LspPosition;
    end?: LspPosition;
  };
  severity?: number;
  code?: string | number;
  source?: string;
  message?: string;
};

type LspDiagnosticsPayload = {
  uri?: string;
  diagnostics?: LspDiagnostic[];
};

class CoreLsp extends EventEmitter {
  private servers: Map<string, LSPClient>;
  private rootPath: string | null;
  private documentVersions: Map<string, number>;
  private openDocumentLanguages: Map<string, string>;
  private lastDocumentText: Map<string, string>;
  private diagnosticsByUri: Map<string, LspDiagnostic[]>;

  constructor() {
    super();
    this.servers = new Map();
    this.rootPath = null;
    this.documentVersions = new Map();
    this.openDocumentLanguages = new Map();
    this.lastDocumentText = new Map();
    this.diagnosticsByUri = new Map();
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
      ".gd": "gdscript",
      ".gdshader": "gdscript",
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
      await serverManager.recordServerStarted(languageId, launchSpec.sha256);

      client.on("notification", (message: LspMessage & { params?: unknown }) => {
        if (message.method !== "textDocument/publishDiagnostics") {
          return;
        }

        const payload = message.params as LspDiagnosticsPayload | undefined;
        if (!payload?.uri) {
          return;
        }

        const diagnostics = Array.isArray(payload.diagnostics) ? payload.diagnostics : [];
        this.diagnosticsByUri.set(payload.uri, diagnostics);
        this.emit("diagnostics", {
          languageId,
          uri: payload.uri,
          diagnostics,
        });
      });

      this.servers.set(languageId, client);
      client.on("exit", () => {
        void serverManager.recordServerStopped(languageId, launchSpec.sha256);
      });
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

  private async ensureDocumentSynced(filePath: string): Promise<{
    client: LSPClient;
    uri: string;
    languageId: string;
  } | null> {
    const languageId = this.getLanguageId(filePath);
    if (!languageId) {
      return null;
    }

    const client = await this.getClientForLanguage(languageId);
    if (!client || !client.initialized) {
      return null;
    }

    const uri = pathToFileURL(path.resolve(filePath)).toString();

    let text: string;
    try {
      text = await fs.readFile(filePath, "utf8");
    } catch {
      return null;
    }

    const currentVersion = this.documentVersions.get(uri) ?? 0;
    const previousText = this.lastDocumentText.get(uri);

    if (currentVersion === 0) {
      await client.openDocument(uri, languageId, 1, text);
      this.documentVersions.set(uri, 1);
      this.openDocumentLanguages.set(uri, languageId);
      this.lastDocumentText.set(uri, text);
      return { client, uri, languageId };
    }

    if (previousText !== text) {
      const nextVersion = currentVersion + 1;
      await client.changeDocument(uri, nextVersion, text);
      this.documentVersions.set(uri, nextVersion);
      this.lastDocumentText.set(uri, text);
    }

    return { client, uri, languageId };
  }

  async openDocument(filePath: string, text?: string) {
    const languageId = this.getLanguageId(filePath);
    if (!languageId) {
      return false;
    }

    const client = await this.getClientForLanguage(languageId);
    if (!client || !client.initialized) {
      return false;
    }

    const uri = pathToFileURL(path.resolve(filePath)).toString();
    let docText = text;
    if (typeof docText !== "string") {
      docText = await fs.readFile(filePath, "utf8");
    }

    await client.openDocument(uri, languageId, 1, docText);
    this.documentVersions.set(uri, 1);
    this.openDocumentLanguages.set(uri, languageId);
    this.lastDocumentText.set(uri, docText);
    return true;
  }

  async changeDocument(filePath: string, text: string) {
    const synced = await this.ensureDocumentSynced(filePath);
    if (!synced) {
      return false;
    }

    const currentVersion = this.documentVersions.get(synced.uri) ?? 1;
    const nextVersion = currentVersion + 1;
    await synced.client.changeDocument(synced.uri, nextVersion, text);
    this.documentVersions.set(synced.uri, nextVersion);
    this.lastDocumentText.set(synced.uri, text);
    return true;
  }

  async saveDocument(filePath: string) {
    const synced = await this.ensureDocumentSynced(filePath);
    if (!synced) {
      return false;
    }

    const text = this.lastDocumentText.get(synced.uri);
    await synced.client.saveDocument(synced.uri, text);
    return true;
  }

  async closeDocument(filePath: string) {
    const languageId = this.getLanguageId(filePath);
    if (!languageId) {
      return false;
    }

    const client = await this.getClientForLanguage(languageId);
    if (!client || !client.initialized) {
      return false;
    }

    const uri = pathToFileURL(path.resolve(filePath)).toString();
    await client.closeDocument(uri);
    this.documentVersions.delete(uri);
    this.openDocumentLanguages.delete(uri);
    this.lastDocumentText.delete(uri);
    this.diagnosticsByUri.delete(uri);
    return true;
  }

  async didChangeConfiguration(settings: Record<string, unknown>) {
    const calls = Array.from(this.servers.values()).map((client) =>
      client.didChangeConfiguration(settings),
    );
    await Promise.all(calls);
  }

  async didChangeWatchedFiles(changes: Array<{ filePath: string; type: 1 | 2 | 3 }>) {
    const byLanguage = new Map<string, Array<{ uri: string; type: 1 | 2 | 3 }>>();

    for (const change of changes) {
      const languageId = this.getLanguageId(change.filePath);
      if (!languageId) {
        continue;
      }

      if (!byLanguage.has(languageId)) {
        byLanguage.set(languageId, []);
      }

      byLanguage.get(languageId)?.push({
        uri: pathToFileURL(path.resolve(change.filePath)).toString(),
        type: change.type,
      });
    }

    const calls: Promise<void>[] = [];
    for (const [languageId, languageChanges] of byLanguage.entries()) {
      const client = await this.getClientForLanguage(languageId);
      if (!client || !client.initialized || languageChanges.length === 0) {
        continue;
      }

      calls.push(client.didChangeWatchedFiles(languageChanges));
    }

    await Promise.all(calls);
  }

  onDiagnostics(listener: (event: { languageId: string; uri: string; diagnostics: LspDiagnostic[] }) => void): () => void {
    this.on("diagnostics", listener);
    return () => {
      this.off("diagnostics", listener);
    };
  }

  getDiagnosticsForFile(filePath: string): LspDiagnostic[] {
    const uri = pathToFileURL(path.resolve(filePath)).toString();
    return this.diagnosticsByUri.get(uri) ?? [];
  }

  toPosition(line: number, character: number): LspPosition {
    return {
      line: line - 1,
      character: character - 1,
    };
  }

  async getHover(filePath: string, line: number, character: number) {
    const synced = await this.ensureDocumentSynced(filePath);
    if (!synced) {
      return null;
    }

    try {
      return await synced.client.getHover(synced.uri, this.toPosition(line, character));
    } catch (error) {
      console.error("LSP hover failed:", (error as Error).message);
      return null;
    }
  }

  async getDefinition(filePath: string, line: number, character: number) {
    const synced = await this.ensureDocumentSynced(filePath);
    if (!synced) {
      return null;
    }

    try {
      return await synced.client.getDefinition(synced.uri, this.toPosition(line, character));
    } catch (error) {
      console.error("LSP definition failed:", (error as Error).message);
      return null;
    }
  }

  async getReferences(filePath: string, line: number, character: number, includeDeclaration = true) {
    const synced = await this.ensureDocumentSynced(filePath);
    if (!synced) {
      return null;
    }

    try {
      return await synced.client.getReferences(
        synced.uri,
        this.toPosition(line, character),
        includeDeclaration,
      );
    } catch (error) {
      console.error("LSP references failed:", (error as Error).message);
      return null;
    }
  }

  async getDocumentSymbols(filePath: string) {
    const synced = await this.ensureDocumentSynced(filePath);
    if (!synced) {
      return null;
    }

    try {
      return await synced.client.getDocumentSymbols(synced.uri);
    } catch (error) {
      console.error("LSP document symbols failed:", (error as Error).message);
      return null;
    }
  }

  async getCompletion(filePath: string, line: number, character: number) {
    const synced = await this.ensureDocumentSynced(filePath);
    if (!synced) {
      return null;
    }

    try {
      return await synced.client.getCompletion(synced.uri, this.toPosition(line, character));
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

  async getCodeActions(
    filePath: string,
    startLine: number,
    startCharacter: number,
    endLine: number,
    endCharacter: number,
    context: { diagnostics?: unknown[]; only?: string[]; triggerKind?: number } = {},
  ) {
    const synced = await this.ensureDocumentSynced(filePath);
    if (!synced) {
      return null;
    }

    return synced.client.getCodeActions(
      synced.uri,
      {
        start: this.toPosition(startLine, startCharacter),
        end: this.toPosition(endLine, endCharacter),
      },
      context,
    );
  }

  async renameSymbol(filePath: string, line: number, character: number, newName: string) {
    const synced = await this.ensureDocumentSynced(filePath);
    if (!synced) {
      return null;
    }

    return synced.client.rename(synced.uri, this.toPosition(line, character), newName);
  }

  async formatDocument(
    filePath: string,
    options: {
      tabSize: number;
      insertSpaces: boolean;
      trimTrailingWhitespace?: boolean;
      insertFinalNewline?: boolean;
      trimFinalNewlines?: boolean;
    },
  ) {
    const synced = await this.ensureDocumentSynced(filePath);
    if (!synced) {
      return null;
    }

    return synced.client.formatting(synced.uri, options);
  }

  async getWorkspaceSymbols(query: string, languageId?: string) {
    if (languageId) {
      const client = await this.getClientForLanguage(languageId);
      if (!client || !client.initialized) {
        return null;
      }

      return client.workspaceSymbol(query);
    }

    const clients = Array.from(this.servers.values());
    const results = await Promise.all(clients.map((client) => client.workspaceSymbol(query)));
    return results.flatMap((result) => (Array.isArray(result) ? result : [result]));
  }

  async getSignatureHelp(filePath: string, line: number, character: number) {
    const synced = await this.ensureDocumentSynced(filePath);
    if (!synced) {
      return null;
    }

    return synced.client.signatureHelp(synced.uri, this.toPosition(line, character));
  }

  async shutdown() {
    const openDocs = Array.from(this.openDocumentLanguages.keys());
    const closePromises = openDocs.map(async (uri) => {
      const languageId = this.openDocumentLanguages.get(uri);
      if (!languageId) {
        return;
      }

      const client = this.servers.get(languageId);
      if (!client) {
        return;
      }

      try {
        await client.closeDocument(uri);
      } catch {
        // Ignore close errors during shutdown.
      }
    });
    await Promise.all(closePromises);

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
    this.documentVersions.clear();
    this.openDocumentLanguages.clear();
    this.lastDocumentText.clear();
    this.diagnosticsByUri.clear();
  }
}

export const coreLsp = new CoreLsp();

export default CoreLsp;