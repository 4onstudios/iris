import { createCodingAgent as createMastraCodingAgent } from "@mastra/core/coding-agent";
import {
  webFetchTool as mastraWebFetchTool,
  webSearchTool as mastraWebSearchTool,
} from "@mastra/core/tools";
import { openai, createOpenAI } from "@ai-sdk/openai";
import { anthropic, createAnthropic } from "@ai-sdk/anthropic";
import { google } from "@ai-sdk/google";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import fsNative from "fs";
import fs from "fs/promises";
import path from "path";
import os from "os";
import { exec } from "child_process";
import { promisify } from "util";

// Skills are backend-owned assets. Always load from the canonical backend
// directory, regardless of whether this file runs from source or transpiled CJS.
export const getSkillsDir = (): string =>
  typeof __dirname === "string"
    ? path.resolve(__dirname, "..", "skills")
    : path.join(process.cwd(), "api", "core", "skills");
import { LibSQLStore, LibSQLVector } from "@mastra/libsql";
import { Memory } from "@mastra/memory";
import {
  DEFAULT_LOCAL_RUNTIME_BASE_URL,
  DEFAULT_LOCAL_RUNTIME_API_KEY,
  isLocalModelId,
} from "../library/localRuntime";

// MY TOOLS
import readFileTool from "./tools/readFile";
import searchFilesTool from "./tools/searchFiles";
import writeFileTool from "./tools/writeFile";
import editFileTool from "./tools/editFile";
import listDirectoryTool from "./tools/listDirectory";
import grepSearchTool from "./tools/grepSearch";
import runTerminalCommandTool from "./tools/runTerminalCommand";
import executeCommandTool from "./tools/executeCommand";
import deleteFileTool from "./tools/deleteFile";
import createDirectoryTool from "./tools/createDirectory";
import renameFileTool from "./tools/renameFile";
import getWorkspaceInfoTool from "./tools/getWorkspaceInfo";
import getSymbolsTool from "./tools/getSymbols";
import applyDiffTool from "./tools/applyDiff";
import findFileContentTool from "./tools/fileContent";
import regexSearchTool from "./tools/regexSearch";
import queryKnowledgeGraphTool from "./tools/queryKnowledgeGraph";
// LSP-based tools for code intelligence
import getTypeInfoTool from "./tools/getTypeInfo";
import findDefinitionTool from "./tools/findDefinition";
import findReferencesTool from "./tools/findReferences";
import getSymbolsLSPTool from "./tools/getSymbolsLSP";
import getCodeCompletionTool from "./tools/getCodeCompletion";
import getSignatureHelpTool from "./tools/getSignatureHelp";
import getCodeActionsTool from "./tools/getCodeActions";
import renameSymbolTool from "./tools/renameSymbol";
import formatDocumentTool from "./tools/formatDocument";
import getWorkspaceSymbolsTool from "./tools/getWorkspaceSymbols";
import {
  taskListTool,
  taskOutputTool,
  taskStopTool,
} from "./tools/backgroundTasks";
// Code context tool for VS Code Copilot-style responses
import getCodeContextTool from "./tools/getCodeContext";
import {
  TokenLimiterProcessor,
  StreamErrorRetryProcessor,
} from "@mastra/core/processors";
import { coreLsp } from "../library/lsp/coreLsp";
import { executeToolWithRecovery } from "./utils/errorRecovery";
import {
  loadSkillsFromDirectories,
  type SkillEntry,
} from "./utils/skillsDiscovery";
import { resolveModelInputTokenLimit } from "../../helpers/promptBudget";
// Browser-backed fallback for providers without native web search.
import { webSearchTool as browserWebSearchTool } from "./tools/webSearch";
//for skills to be called by the workspace
import {
  Workspace,
  LocalFilesystem,
  WORKSPACE_TOOLS,
  type WorkspaceToolHooks,
} from "@mastra/core/workspace";
import { RequestContext } from "@mastra/core/request-context";
import type { McpServerConfig } from "../library/mcpSettings";
import type { TerminalAutoApproveRules } from "../library/terminalAutoApproveSettings";
import { buildMcpTools, generateMcpToolsDocs } from "./tools/mcpTools";
import {
  enforceToolCallBudgetForTools,
  type ToolCallBudget,
} from "./utils/toolCallBudget";
import { resolveOpenRouterModelSettings } from "./utils/openRouterModelSettings";
import { ToolResultSafetyProcessor } from "./utils/toolResultSafetyProcessor";
import { WorkspaceMutationBridge } from "./utils/workspaceMutationBridge";

export const createIrisWorkspaceToolsConfig = (hooks?: WorkspaceToolHooks) => ({
  ...(hooks ? { hooks } : {}),
  [WORKSPACE_TOOLS.FILESYSTEM.READ_FILE]: { name: "readFile" },
  [WORKSPACE_TOOLS.FILESYSTEM.LIST_FILES]: { name: "listDirectory" },
  [WORKSPACE_TOOLS.FILESYSTEM.GREP]: { name: "grepSearch" },
  [WORKSPACE_TOOLS.FILESYSTEM.WRITE_FILE]: { name: "writeFile" },
  [WORKSPACE_TOOLS.FILESYSTEM.EDIT_FILE]: {
    name: "editFile",
    requireReadBeforeWrite: true,
  },
  [WORKSPACE_TOOLS.FILESYSTEM.DELETE]: { name: "deleteFile" },
  [WORKSPACE_TOOLS.FILESYSTEM.MKDIR]: { name: "createDirectory" },
  [WORKSPACE_TOOLS.FILESYSTEM.AST_EDIT]: { enabled: false },
});

type AgentFactoryOptions = {
  id?: string;
  name?: string;
  enableMemory?: boolean;
  goalJudgeModelId?: string;
  goalMaxRuns?: number;
  useMastraObservationalMemory?: boolean;
  observationalMemorySettings?: {
    model?: string;
    scope?: "resource" | "thread";
    observationMessageTokens?: number;
    reflectionObservationTokens?: number;
    observationPreviousTokens?: number;
    activateAfterIdle?: string;
    activateOnProviderChange?: boolean;
  };
  storageId?: string;
  dbUrl?: string;
  vectorId?: string;
  maxSteps?: number;
  toolChoice?: "auto" | "none" | "required";
  defaultOptions?: Record<string, unknown>;
  mcpServers?: McpServerConfig[];
  terminalAutoApproveRules?: TerminalAutoApproveRules;
  streamErrorRetry?: {
    enabled?: boolean;
    maxRetries?: number;
    retryUnknownErrors?: boolean;
    baseDelayMs?: number;
    maxDelayMs?: number;
  };
};

type AgentRequestContextValues = {
  enabledSkills?: string[];
  toolCallBudget?: ToolCallBudget;
  workspaceRoot?: string;
  isWebWorkspace?: boolean;
  gitDetected?: boolean;
  modelId?: string;
  contextFilesMeta?: Array<{
    name?: string;
    path?: string;
    type?: string;
    size?: number;
    isImage?: boolean;
  }>;
  multimodalImageCount?: number;
};

export type AgentRequestValues = Omit<AgentRequestContextValues, "enabledSkills">;

type ToolParams = Record<string, unknown>;

type ToolResult = Record<string, unknown>;

type ToolLike<TParams extends ToolParams = ToolParams, TResult extends ToolResult = ToolResult> = {
  // eslint-disable-next-line no-unused-vars
  execute: (params: TParams) => Promise<TResult>;
  [key: string]: unknown;
};

type ValidationCommandConfig = {
  autoLint: boolean;
  autoTest: boolean;
  lintCommand?: string;
  testCommand?: string;
};

type ValidationCommandResult = {
  enabled: boolean;
  command?: string;
  success: boolean;
  stdout: string;
  stderr: string;
  error?: string;
  durationMs?: number;
};

type PostEditValidation = {
  lint?: ValidationCommandResult;
  test?: ValidationCommandResult;
};

const execAsync = promisify(exec);
const validationConfigCache = new Map<string, ValidationCommandConfig>();

const isEnabledByEnv = (value: string | undefined, defaultValue: boolean): boolean => {
  if (value === undefined) return defaultValue;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return defaultValue;
};

const DEFAULT_OBSERVATIONAL_MODEL = "google/gemini-2.5-flash";
const DEFAULT_OBSERVATIONAL_SCOPE = "resource";
const DEFAULT_OBSERVATION_MESSAGE_TOKENS = 4_000;
const DEFAULT_REFLECTION_OBSERVATION_TOKENS = 8_000;
const isMemoryEnabled = (value: boolean | undefined): boolean => value !== false;

const asBoundedInteger = (
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number => {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number.parseInt(value, 10)
        : Number.NaN;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(parsed)));
};

const resolveObservationalMemoryOption = (
  enabledOverride?: boolean,
  settingsOverride?: AgentFactoryOptions["observationalMemorySettings"],
): boolean | Record<string, unknown> => {
  // Observational-memory mode is controlled by app settings forwarded per request.
  // We intentionally avoid raw env fallback here to keep behavior user-scoped.
  const enabled = typeof enabledOverride === "boolean" ? enabledOverride : false;
  if (!enabled) return false;

  const modelRaw = settingsOverride?.model;
  const model =
    typeof modelRaw === "string" && modelRaw.trim().length > 0
      ? modelRaw.trim()
      : DEFAULT_OBSERVATIONAL_MODEL;
  const scope = settingsOverride?.scope === "thread" ? "thread" : DEFAULT_OBSERVATIONAL_SCOPE;
  const messageTokens = asBoundedInteger(
    settingsOverride?.observationMessageTokens,
    DEFAULT_OBSERVATION_MESSAGE_TOKENS,
    4_000,
    200_000,
  );
  const observationTokens = asBoundedInteger(
    settingsOverride?.reflectionObservationTokens,
    DEFAULT_REFLECTION_OBSERVATION_TOKENS,
    8_000,
    400_000,
  );
  const previousObserverTokens = asBoundedInteger(
    settingsOverride?.observationPreviousTokens,
    0,
    0,
    100_000,
  );
  const activateAfterIdle =
    typeof settingsOverride?.activateAfterIdle === "string"
      ? settingsOverride.activateAfterIdle.trim()
      : "";
  const activateOnProviderChange =
    typeof settingsOverride?.activateOnProviderChange === "boolean"
      ? settingsOverride.activateOnProviderChange
      : true;

  const observationalMemory: Record<string, unknown> = {
    model,
    scope,
    activateOnProviderChange,
  };

  observationalMemory.observation = {
    messageTokens,
    previousObserverTokens,
  };

  observationalMemory.reflection = {
    observationTokens,
  };

  if (activateAfterIdle) {
    observationalMemory.activateAfterIdle = activateAfterIdle;
  }

  return observationalMemory;
};

const resolvePackageManager = async (
  basePath: string,
): Promise<"npm" | "yarn" | "pnpm"> => {
  try {
    await fs.access(path.join(basePath, "pnpm-lock.yaml"));
    return "pnpm";
  } catch {
    // Keep checking other lockfiles.
  }

  try {
    await fs.access(path.join(basePath, "yarn.lock"));
    return "yarn";
  } catch {
    // Default fallback.
  }

  return "npm";
};

const buildScriptCommand = (
  packageManager: "npm" | "yarn" | "pnpm",
  script: string,
): string => {
  if (packageManager === "yarn") {
    return `yarn -s ${script}`;
  }
  if (packageManager === "pnpm") {
    return `pnpm -s run ${script}`;
  }
  return `npm run --silent ${script}`;
};

const resolveValidationConfig = async (
  basePath: string,
): Promise<ValidationCommandConfig> => {
  if (validationConfigCache.has(basePath)) {
    return validationConfigCache.get(basePath)!;
  }

  const config: ValidationCommandConfig = {
    autoLint: isEnabledByEnv(process.env.IRIS_AGENT_AUTO_LINT, false),
    autoTest: isEnabledByEnv(process.env.IRIS_AGENT_AUTO_TEST, false),
    lintCommand: process.env.IRIS_AGENT_LINT_CMD || undefined,
    testCommand: process.env.IRIS_AGENT_TEST_CMD || undefined,
  };

  if ((!config.lintCommand && config.autoLint) || (!config.testCommand && config.autoTest)) {
    try {
      const packageManager = await resolvePackageManager(basePath);
      const packageJsonPath = path.join(basePath, "package.json");
      const packageJsonContent = await fs.readFile(packageJsonPath, "utf8");
      const packageJson = JSON.parse(packageJsonContent) as {
        scripts?: Record<string, unknown>;
      };
      const scripts = packageJson.scripts || {};

      if (!config.lintCommand && config.autoLint && typeof scripts.lint === "string") {
        config.lintCommand = buildScriptCommand(packageManager, "lint");
      }

      if (!config.testCommand && config.autoTest && typeof scripts.test === "string") {
        config.testCommand = buildScriptCommand(packageManager, "test");
      }
    } catch {
      // No package.json or unreadable config; keep explicit env commands only.
    }
  }

  validationConfigCache.set(basePath, config);
  return config;
};

const runValidationCommand = async (
  command: string,
  cwd: string,
): Promise<ValidationCommandResult> => {
  const start = Date.now();

  try {
    const { stdout, stderr } = await execAsync(command, {
      cwd,
      timeout: 120000,
      maxBuffer: 1024 * 1024 * 8,
      env: process.env,
    });

    return {
      enabled: true,
      command,
      success: true,
      stdout: String(stdout || "").trim(),
      stderr: String(stderr || "").trim(),
      durationMs: Date.now() - start,
    };
  } catch (error) {
    const err = error as Error & { stdout?: string; stderr?: string };
    return {
      enabled: true,
      command,
      success: false,
      stdout: String(err.stdout || "").trim(),
      stderr: String(err.stderr || "").trim(),
      error: err.message,
      durationMs: Date.now() - start,
    };
  }
};

const runPostEditValidation = async (basePath: string): Promise<PostEditValidation | null> => {
  const config = await resolveValidationConfig(basePath);
  const result: PostEditValidation = {};

  if (config.autoLint) {
    if (config.lintCommand) {
      result.lint = await runValidationCommand(config.lintCommand, basePath);
    } else {
      result.lint = {
        enabled: true,
        success: false,
        stdout: "",
        stderr: "",
        error: "Auto lint enabled but no lint command could be resolved",
      };
    }
  }

  if (config.autoTest) {
    if (config.testCommand) {
      result.test = await runValidationCommand(config.testCommand, basePath);
    } else {
      result.test = {
        enabled: true,
        success: false,
        stdout: "",
        stderr: "",
        error: "Auto test enabled but no test command could be resolved",
      };
    }
  }

  return Object.keys(result).length > 0 ? result : null;
};

/**
 * Get the appropriate AI model provider based on model ID
 * @param {string} modelId - The model identifier (e.g., 'gpt-4o', 'claude-3-5-sonnet', 'gemini-pro')
 * @returns {Object} AI SDK model instance
 */
const getModel = (modelId: string) => {
    const anthropicBetaEnv =
      process.env.ANTHROPIC_BETA || process.env.ANTHROPIC_BETAS || "";
    const anthropicBetaHeader = anthropicBetaEnv
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean)
      .join(",");

    const anthropicProvider = anthropicBetaHeader
      ? createAnthropic({
          headers: {
            "anthropic-beta": anthropicBetaHeader,
          },
        })
      : null;

  const normalizedModelId = modelId.endsWith("-other")
    ? modelId.slice(0, -"-other".length)
    : modelId;

  const localBaseUrl = process.env.OLLAMA_BASE_URL || DEFAULT_LOCAL_RUNTIME_BASE_URL;
  const localApiKey = process.env.OLLAMA_API_KEY || DEFAULT_LOCAL_RUNTIME_API_KEY;
  const localOpenAICompatible = createOpenAI({
    baseURL: localBaseUrl,
    apiKey: localApiKey,
  });

  const isHuggingFaceModelId = (candidateModelId: string): boolean => {
    const normalized = (candidateModelId || "").toLowerCase();
    if (!normalized) return false;
    if (normalized.startsWith("huggingface/")) return true;
    // Common HuggingFace router provider suffix (e.g. "...:fireworks-ai")
    if (normalized.endsWith(":fireworks-ai")) return true;
    return false;
  };

  // HuggingFace Inference Router (OpenAI-compatible)
  if (isHuggingFaceModelId(normalizedModelId)) {
    const hfToken = process.env.HF_TOKEN;
    if (!hfToken) {
      throw new Error(
        "HuggingFace token is not configured. Set HF_TOKEN in Settings and click Save API Keys.",
      );
    }
    const hfClient = createOpenAI({
      baseURL: "https://router.huggingface.co/v1",
      apiKey: hfToken,
    });
    const cleanId = normalizedModelId.startsWith("huggingface/")
      ? normalizedModelId.slice("huggingface/".length)
      : normalizedModelId;
    return hfClient.chat(cleanId);
  }

  const resolveOpenrouterModel = (candidateModelId: string) => {
    const openrouterApiKey = process.env.OPENROUTER_API_KEY;
    if (!openrouterApiKey) {
      throw new Error(
        "OpenRouter API key is not configured. Set OPENROUTER_API_KEY in Settings and click Save API Keys.",
      );
    }
    const openrouter = createOpenRouter({
      baseURL: process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1",
      apiKey: openrouterApiKey,
      // Optional attribution headers surface the app on OpenRouter leaderboards.
      headers: {
        "HTTP-Referer": process.env.OPENROUTER_SITE_URL || "https://github.com/osimuka/iris",
        "X-Title": process.env.OPENROUTER_SITE_NAME || "Iris",
      },
    });

    const openrouterAliasMap: Record<string, string> = {
      "openai/gpt-latest": "openrouter/free",
      "~openai/gpt-latest": "openrouter/free",
    };
    let resolvedOpenrouterModelId = openrouterAliasMap[candidateModelId] || candidateModelId;

    // Free provider-specific routes are frequently burst-limited upstream.
    // Route them through OpenRouter's free router to improve availability.
    if (resolvedOpenrouterModelId.endsWith(":free")) {
      resolvedOpenrouterModelId = "openrouter/free";
    }

    if (resolvedOpenrouterModelId !== candidateModelId) {
      console.warn(
        `[agent] mapped OpenRouter model alias '${candidateModelId}' -> '${resolvedOpenrouterModelId}'`,
      );
    }

    return openrouter.chat(
      resolvedOpenrouterModelId,
      resolveOpenRouterModelSettings(resolvedOpenrouterModelId),
    );
  };

  // OpenRouter unified gateway (OpenAI-compatible). Model IDs are explicitly
  // namespaced with an `openrouter/` prefix to avoid colliding with the
  // provider-routing heuristics below (e.g. an OpenRouter slug like
  // `google/gemini-2.0-flash` would otherwise be routed to Google directly).
  if (normalizedModelId.startsWith("openrouter/")) {
    const cleanId = normalizedModelId.slice("openrouter/".length);
    return resolveOpenrouterModel(cleanId);
  }

  // Explicit direct-provider namespace support.
  // These slugs should route to the corresponding provider rather than the
  // OpenRouter slash-model fallback below.
  if (normalizedModelId.startsWith("openai/")) {
    const cleanId = normalizedModelId.slice("openai/".length);
    return openai(cleanId);
  }

  if (normalizedModelId.startsWith("anthropic/")) {
    const cleanId = normalizedModelId.slice("anthropic/".length);
    if (anthropicBetaHeader) {
      console.warn(
        `[agent] using anthropic-beta header: ${anthropicBetaHeader}`,
      );
      return anthropicProvider!(cleanId);
    }
    return anthropic(cleanId);
  }

  // Some callers may already pass a raw OpenRouter slug (e.g. xiaomi/mimo-v2.5)
  // without the `openrouter/` namespace. Treat these as OpenRouter models.
  if (
    normalizedModelId.includes("/") &&
    !isHuggingFaceModelId(normalizedModelId) &&
    !normalizedModelId.startsWith("openai/") &&
    !normalizedModelId.startsWith("anthropic/") &&
    !normalizedModelId.startsWith("google/") &&
    !normalizedModelId.startsWith("ollama/") &&
    !normalizedModelId.startsWith("local/")
  ) {
    return resolveOpenrouterModel(normalizedModelId);
  }

  // USB-local or self-hosted OpenAI-compatible models (e.g. Ollama)
  if (isLocalModelId(normalizedModelId)) {
    const cleanId = normalizedModelId.startsWith("ollama/")
      ? normalizedModelId.slice("ollama/".length)
      : normalizedModelId.slice("local/".length);
    return localOpenAICompatible(cleanId);
  }

  // Anthropic Claude models
  if (normalizedModelId.startsWith("claude")) {
    if (anthropicBetaHeader) {
      console.warn(
        `[agent] using anthropic-beta header: ${anthropicBetaHeader}`,
      );
      return anthropicProvider!(normalizedModelId);
    }

    return anthropic(normalizedModelId);
  }

  // Google Gemini models
  if (normalizedModelId.startsWith("gemini") || normalizedModelId.startsWith("google/")) {
    const cleanId = normalizedModelId.replace("google/", "");
    return google(cleanId);
  }

  // OpenAI models (default)
  if (
    normalizedModelId.startsWith("gpt") ||
    normalizedModelId.startsWith("o1") ||
    normalizedModelId.startsWith("o3")
  ) {
    return openai(normalizedModelId);
  }

  // Default to OpenAI
  console.warn(`Unknown model provider for '${normalizedModelId}', defaulting to OpenAI`);
  return openai(normalizedModelId);
};

const supportsMastraProviderWebSearch = (modelId: string): boolean => {
  const normalizedModelId = modelId.endsWith("-other")
    ? modelId.slice(0, -"-other".length)
    : modelId;

  if (
    isLocalModelId(normalizedModelId) ||
    normalizedModelId.startsWith("openrouter/") ||
    normalizedModelId.startsWith("hf/") ||
    normalizedModelId.startsWith("huggingface/")
  ) {
    return false;
  }

  return (
    normalizedModelId.startsWith("gpt") ||
    normalizedModelId.startsWith("o1") ||
    normalizedModelId.startsWith("o3") ||
    normalizedModelId.startsWith("openai/") ||
    normalizedModelId.startsWith("claude") ||
    normalizedModelId.startsWith("anthropic/") ||
    normalizedModelId.startsWith("gemini") ||
    normalizedModelId.startsWith("google/")
  );
};

const toFinitePositiveInt = (value: unknown, fallback: number): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }

  const normalized = Math.floor(value);
  return normalized > 0 ? normalized : fallback;
};

const parseOptionalBooleanEnv = (value: string | undefined): boolean | undefined => {
  if (value === undefined) return undefined;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return undefined;
};

const parseOptionalPositiveIntEnv = (value: string | undefined): number | undefined => {
  if (value === undefined) return undefined;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return undefined;
  const normalized = Math.floor(parsed);
  return normalized > 0 ? normalized : undefined;
};

const resolveStreamErrorRetryConfig = (
  retryConfig: AgentFactoryOptions["streamErrorRetry"],
): AgentFactoryOptions["streamErrorRetry"] => {
  if (retryConfig !== undefined) {
    return retryConfig;
  }

  const enabled = parseOptionalBooleanEnv(process.env.IRIS_AGENT_STREAM_RETRY_ENABLED);
  const retryUnknownErrors = parseOptionalBooleanEnv(
    process.env.IRIS_AGENT_STREAM_RETRY_UNKNOWN_ERRORS,
  );
  const maxRetries = parseOptionalPositiveIntEnv(process.env.IRIS_AGENT_STREAM_RETRY_MAX_RETRIES);
  const baseDelayMs = parseOptionalPositiveIntEnv(process.env.IRIS_AGENT_STREAM_RETRY_BASE_DELAY_MS);
  const maxDelayMs = parseOptionalPositiveIntEnv(process.env.IRIS_AGENT_STREAM_RETRY_MAX_DELAY_MS);

  const fromEnv: AgentFactoryOptions["streamErrorRetry"] = {
    enabled,
    retryUnknownErrors,
    maxRetries,
    baseDelayMs,
    maxDelayMs,
  };

  return Object.values(fromEnv).some((value) => value !== undefined)
    ? fromEnv
    : undefined;
};

const buildStreamErrorRetryProcessors = (
  retryConfig: AgentFactoryOptions["streamErrorRetry"],
): StreamErrorRetryProcessor[] | [] | undefined => {
  if (retryConfig === undefined) {
    return undefined;
  }

  if (retryConfig.enabled === false) {
    return [];
  }

  const maxRetries = toFinitePositiveInt(retryConfig.maxRetries, 3);
  const baseDelayMs = toFinitePositiveInt(retryConfig.baseDelayMs, 800);
  const maxDelayMs = toFinitePositiveInt(retryConfig.maxDelayMs, 30_000);

  return [
    new StreamErrorRetryProcessor({
      maxRetries,
      retryUnknownErrors: retryConfig.retryUnknownErrors === true,
      delayMs: ({ retryCount }: { retryCount: number }) =>
        Math.min(baseDelayMs * 2 ** retryCount, maxDelayMs),
    }),
  ];
};

/**
 * Module-level cache of all skill entries, populated lazily on the first call
 * to `loadAllSkills` and retained for the lifetime of the process.
 *
 * **Intentional trade-off**: skills are bundled assets that change only on
 * deploy, so re-reading the directory on every request would add unnecessary
 * I/O with no practical benefit in production.
 *
 * If you need to invalidate the cache (e.g. in tests or during development
 * hot-reload) call the exported `resetSkillsCache()` helper.
 */
let _allSkillsCache: SkillEntry[] | null = null;

/**
 * Invalidate the in-process skills cache so that the next call to
 * `loadAllSkills` / `buildSkillsBlock` re-reads the skills directory.
 * Intended for use in tests and development hot-reload scenarios.
 */
export function resetSkillsCache(): void {
  _allSkillsCache = null;
}

async function loadAllSkills(): Promise<SkillEntry[]> {
  if (process.env.NODE_ENV === "production" && _allSkillsCache !== null) return _allSkillsCache;
  const skills = await loadSkillsFromDirectories([getSkillsDir()]);
  _allSkillsCache = skills;
  return skills;
}

const normalizeEnabledSkills = (enabledSkills?: string[]): string[] => {
  if (!Array.isArray(enabledSkills)) {
    return [];
  }

  const normalized = enabledSkills
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter((value) => /^[a-zA-Z0-9._-]{1,80}$/.test(value));

  return Array.from(new Set(normalized));
};

const resolveAgentSkillPaths = async (
  enabledSkills?: string[],
): Promise<string[]> => {
  const normalizedEnabledSkills = normalizeEnabledSkills(enabledSkills);

  if (normalizedEnabledSkills.length === 0) {
    return [];
  }

  const all = await loadAllSkills();
  const pathsByName = new Map(
    all.map((skill) => [
      skill.name,
      path.join(getSkillsDir(), path.basename(path.dirname(skill.location))),
    ]),
  );

  return normalizedEnabledSkills
    .map((name) => pathsByName.get(name))
    .filter((skillPath): skillPath is string => Boolean(skillPath));
};

export const createAgentRequestContext = (
  enabledSkills?: string[],
  requestValues?: AgentRequestValues,
): RequestContext<AgentRequestContextValues> => {
  const normalizedEnabledSkills = normalizeEnabledSkills(enabledSkills);
  const context = new RequestContext<AgentRequestContextValues>(
    [["enabledSkills", normalizedEnabledSkills]],
  );

  // Request-scoped values (workspace, model, git state) belong here rather
  // than in the prompt: they influence behavior without polluting memory.
  for (const [key, value] of Object.entries(requestValues || {})) {
    if (value !== undefined) {
      context.set(
        key as keyof AgentRequestContextValues,
        value as never,
      );
    }
  }

  return context;
};

/**
 * Return the canonical list of available skills for use by the
 * `GET /api/agent/skills` endpoint. Each entry exposes the directory-name slug
 * as `id` (matching what the client stores in preferences) and the description
 * sourced directly from the SKILL.md frontmatter.
 */
export async function getSkillsList(): Promise<Array<{ id: string; description: string }>> {
  const all = await loadAllSkills();
  return all.map((s) => ({ id: s.name, description: s.description }));
}

/**
 * Determine the appropriate database URL for Mastra Memory storage.
 * - Desktop (Tauri): platform-specific app data directory (macOS: ~/Library/Application Support/AIRIS)
 * - Web/Server: external database URL from env or shared data directory
 * - Development: ./mastra.db (relative to cwd)
 */
function getDefaultDbUrl(): string {
  const isTauriBundled = (() => {
    const rawValue = process.env.TAURI_BUNDLED;
    if (!rawValue) return false;
    const normalized = rawValue.trim().toLowerCase();
    return normalized === "1" || normalized === "true" || normalized === "yes";
  })();

  // Desktop Tauri app: use platform-specific app data directory
  if (isTauriBundled) {
    let appDataDir: string;
    if (process.platform === "darwin") {
      // macOS: ~/Library/Application Support/AIRIS
      appDataDir = path.join(os.homedir(), "Library", "Application Support", "AIRIS");
    } else if (process.platform === "win32") {
      // Windows: %APPDATA%\AIRIS
      appDataDir = path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "AIRIS");
    } else {
      // Linux: ~/.local/share/airis
      appDataDir = path.join(os.homedir(), ".local", "share", "airis");
    }

    // Ensure parent directory exists before SQLite opens/creates the DB file.
    fsNative.mkdirSync(appDataDir, { recursive: true });
    return `file:${path.join(appDataDir, "mastra.db")}`;
  }

  // Web/Server deployment: check for external database
  if (process.env.DATABASE_URL) {
    return process.env.DATABASE_URL;
  }

  // Development fallback
  return "file:./mastra.db";
}

export const createCodingAgent = async (
  modelId = "gpt-4o",
  workspacePath: string | null = null,
  options: AgentFactoryOptions = {},
) => {
  // Skip filesystem workspace init for virtual/web paths (e.g. /workspace/*)
  // that don't exist on the server's filesystem. The web client provides file
  // context for those sessions, while agent-level skills still come from the
  // app-owned skills directory.
  const isVirtualPath =
    workspacePath && workspacePath.startsWith("/workspace/");
  const basePath = workspacePath || process.cwd();
  const mcpServers = options.mcpServers || [];
  const terminalAutoApproveRules = options.terminalAutoApproveRules;
  const modelInputTokenLimit = resolveModelInputTokenLimit(modelId);
  const resolvedStreamErrorRetryConfig = resolveStreamErrorRetryConfig(
    options.streamErrorRetry,
  );
  const configuredErrorProcessors = buildStreamErrorRetryProcessors(
    resolvedStreamErrorRetryConfig,
  );
  const errorProcessorOverrides =
    configuredErrorProcessors === undefined
      ? {}
      : { errorProcessors: configuredErrorProcessors };
  const observationalMemoryOption = resolveObservationalMemoryOption(
    options.useMastraObservationalMemory,
    options.observationalMemorySettings,
  );
  const goalJudgeModelId =
    options.goalJudgeModelId || process.env.IRIS_AGENT_GOAL_JUDGE_MODEL || modelId;
  const workspaceMutationBridge = new WorkspaceMutationBridge(
    basePath,
    () => runPostEditValidation(basePath),
  );

  let workspace: Workspace | undefined;

  if (!isVirtualPath) {
    try {
      workspace = new Workspace({
        // Provide concise, token-efficient filesystem guidance.
        // Keep filesystem guidance focused on the available capabilities.
        filesystem: new LocalFilesystem({
          basePath,
          instructions: "Access workspace files using search, grep, file search, and file reading tools. Use these to understand the codebase structure and locate relevant code.",
        }),
        bm25: true,
        tools: createIrisWorkspaceToolsConfig(workspaceMutationBridge.hooks),
      });
      await workspace.init();
      console.log("Workspace initialized");
    } catch (err) {
      const error = err as Error;
      console.warn(
        "⚠️ Workspace init failed, continuing without workspace:",
        error.message,
      );
    }
  } else {
    console.log(
      "⚠️ Virtual/web workspace detected — skipping filesystem initialization",
    );
  }

  // Create a wrapped version of getWorkspaceInfo with the correct default path
  const wrappedGetWorkspaceInfo = {
    ...getWorkspaceInfoTool,
    execute: async (params: Parameters<typeof getWorkspaceInfoTool.execute>[0]) => {
      // FORCE the workspace path if it was provided to the factory
      // The agent often hallucinates a path like "social-bot" or "my-project"
      // We ignore params.workspacePath to prevent these errors
      const actualParams = {
        ...params,
        workspacePath: workspacePath || process.cwd(),
      };

      // Use error recovery for workspace info tool
      return executeToolWithRecovery(getWorkspaceInfoTool, actualParams, {
        maxRetries: 2,
        workspacePath: workspacePath || process.cwd(),
      });
    },
  };

  // Helper to resolve paths relative to workspace
  const resolvePath = <T extends string | null | undefined>(p: T): T => {
    if (!p) return p;
    if (path.isAbsolute(p)) return p;
    return path.join(workspacePath || process.cwd(), p) as T;
  };

  // Helper to wrap tools with workspace path resolution AND error recovery
  const wrapTool = <TTool extends ToolLike<any, any>>(
    tool: TTool,
    // eslint-disable-next-line no-unused-vars
    localExecute: (params: Parameters<TTool["execute"]>[0]) => ReturnType<TTool["execute"]>,
  ): TTool => {
    return {
      ...tool,
      execute: async (params: Parameters<TTool["execute"]>[0]) =>
        // Wrap execution with error recovery
        (await executeToolWithRecovery(
          {
            ...tool,
              // eslint-disable-next-line no-unused-vars
            execute: localExecute as (params: ToolParams) => Promise<ToolResult>,
          },
          params,
          {
            maxRetries: 2,
            workspacePath: workspacePath || process.cwd(),
          },
        )) as Awaited<ReturnType<TTool["execute"]>>,
    };
  };

  // Wrap tools to ensure they use the correct workspace path
  const workspaceBasePath = workspacePath || process.cwd();

  const withPostEditValidation = async <TResult extends Record<string, unknown>>(
    result: TResult,
  ): Promise<TResult> => {
    if (!result || result.success !== true) {
      return result;
    }

    const validation = await runPostEditValidation(workspaceBasePath);
    if (!validation) {
      return result;
    }

    return {
      ...result,
      validation,
    };
  };

  const wrappedReadFile = wrapTool(readFileTool, async (p: Parameters<typeof readFileTool.execute>[0]) =>
    readFileTool.execute({
      ...p,
      filePath: resolvePath(p.filePath),
      workspaceRoot: p.workspaceRoot || workspacePath || process.cwd(),
    }),
  );
  const wrappedWriteFile = wrapTool(writeFileTool, async (p: Parameters<typeof writeFileTool.execute>[0]) =>
    withPostEditValidation(
      await writeFileTool.execute({ ...p, filePath: resolvePath(p.filePath) }),
    ),
  );
  const wrappedEditFile = wrapTool(editFileTool, async (p: Parameters<typeof editFileTool.execute>[0]) =>
    withPostEditValidation(
      await editFileTool.execute({ ...p, filePath: resolvePath(p.filePath) }),
    ),
  );
  const wrappedDeleteFile = wrapTool(deleteFileTool, async (p: Parameters<typeof deleteFileTool.execute>[0]) =>
    deleteFileTool.execute({ ...p, filePath: resolvePath(p.filePath) }),
  );
  const wrappedRenameFile = wrapTool(renameFileTool, async (p: Parameters<typeof renameFileTool.execute>[0]) =>
    renameFileTool.execute({
      ...p,
      oldPath: resolvePath(p.oldPath),
      newPath: resolvePath(p.newPath),
    }),
  );
  const wrappedListDirectory = wrapTool(listDirectoryTool, async (p: Parameters<typeof listDirectoryTool.execute>[0]) =>
    listDirectoryTool.execute({ ...p, dirPath: resolvePath(p.dirPath) }),
  );
  const wrappedCreateDirectory = wrapTool(createDirectoryTool, async (p: Parameters<typeof createDirectoryTool.execute>[0]) =>
    createDirectoryTool.execute({ ...p, dirPath: resolvePath(p.dirPath) }),
  );
  const wrappedGetSymbols = wrapTool(getSymbolsTool, async (p: Parameters<typeof getSymbolsTool.execute>[0]) =>
    getSymbolsTool.execute({ ...p, filePath: resolvePath(p.filePath) }),
  );
  const wrappedApplyDiff = wrapTool(applyDiffTool, async (p: Parameters<typeof applyDiffTool.execute>[0]) =>
    withPostEditValidation(
      await applyDiffTool.execute({ ...p, filePath: resolvePath(p.filePath) }),
    ),
  );

  const wrappedSearchFiles = wrapTool(searchFilesTool, async (p: Parameters<typeof searchFilesTool.execute>[0]) =>
    searchFilesTool.execute({ ...p, cwd: workspacePath || process.cwd() }),
  );
  const wrappedGrepSearch = wrapTool(grepSearchTool, async (p: Parameters<typeof grepSearchTool.execute>[0]) =>
    grepSearchTool.execute({ ...p, cwd: workspacePath || process.cwd() }),
  );
  const wrappedFindFileContent = wrapTool(findFileContentTool, async (p: Parameters<typeof findFileContentTool.execute>[0]) =>
    findFileContentTool.execute({
      ...p,
      rootFolder: workspacePath || process.cwd(),
    }),
  );
  const wrappedRegexSearch = wrapTool(regexSearchTool, async (p: Parameters<typeof regexSearchTool.execute>[0]) =>
    regexSearchTool.execute({ ...p, cwd: workspacePath || process.cwd() }),
  );

  const wrappedQueryKnowledgeGraph = wrapTool(
    queryKnowledgeGraphTool,
    async (p: Parameters<typeof queryKnowledgeGraphTool.execute>[0]) =>
      queryKnowledgeGraphTool.execute({
        ...p,
        filePath: p.filePath ? resolvePath(p.filePath) : undefined,
      }),
  );

  // LSP-based tools for code intelligence
  const wrappedGetTypeInfo = wrapTool(getTypeInfoTool, async (p: Parameters<typeof getTypeInfoTool.execute>[0]) =>
    getTypeInfoTool.execute({ ...p, filePath: resolvePath(p.filePath) }),
  );

  const wrappedFindDefinition = wrapTool(findDefinitionTool, async (p: Parameters<typeof findDefinitionTool.execute>[0]) =>
    findDefinitionTool.execute({ ...p, filePath: resolvePath(p.filePath) }),
  );

  const wrappedFindReferences = wrapTool(findReferencesTool, async (p: Parameters<typeof findReferencesTool.execute>[0]) =>
    findReferencesTool.execute({ ...p, filePath: resolvePath(p.filePath) }),
  );

  const wrappedGetSymbolsLSP = wrapTool(getSymbolsLSPTool, async (p: Parameters<typeof getSymbolsLSPTool.execute>[0]) =>
    getSymbolsLSPTool.execute({ ...p, filePath: resolvePath(p.filePath) }),
  );

  const wrappedGetCodeCompletion = wrapTool(getCodeCompletionTool, async (p: Parameters<typeof getCodeCompletionTool.execute>[0]) =>
    getCodeCompletionTool.execute({ ...p, filePath: resolvePath(p.filePath) }),
  );

  const wrappedGetSignatureHelp = wrapTool(getSignatureHelpTool, async (p: Parameters<typeof getSignatureHelpTool.execute>[0]) =>
    getSignatureHelpTool.execute({ ...p, filePath: resolvePath(p.filePath) }),
  );

  const wrappedGetCodeActions = wrapTool(getCodeActionsTool, async (p: Parameters<typeof getCodeActionsTool.execute>[0]) =>
    getCodeActionsTool.execute({ ...p, filePath: resolvePath(p.filePath) }),
  );

  const wrappedRenameSymbol = wrapTool(renameSymbolTool, async (p: Parameters<typeof renameSymbolTool.execute>[0]) =>
    renameSymbolTool.execute({ ...p, filePath: resolvePath(p.filePath) }),
  );

  const wrappedFormatDocument = wrapTool(formatDocumentTool, async (p: Parameters<typeof formatDocumentTool.execute>[0]) =>
    formatDocumentTool.execute({ ...p, filePath: resolvePath(p.filePath) }),
  );

  const wrappedGetWorkspaceSymbols = wrapTool(getWorkspaceSymbolsTool, async (p: Parameters<typeof getWorkspaceSymbolsTool.execute>[0]) =>
    getWorkspaceSymbolsTool.execute(p),
  );

  // Wrap getCodeContext tool for VS Code Copilot-style responses
  const wrappedGetCodeContext = {
    ...getCodeContextTool,
    execute: async (inputData: unknown, context: unknown) => {
      const execute = getCodeContextTool.execute as
        | ((inputData: Record<string, unknown>, context: unknown) => Promise<unknown>)
        | undefined;
      if (!execute) {
        throw new Error("getCodeContext tool is unavailable");
      }
      return execute(
        { ...(inputData as Record<string, unknown>), cwd: workspacePath || process.cwd() },
        context,
      );
    },
  };
  // Keep browser search as a fallback for local, routed, and unsupported providers.
  const wrappedBrowserWebSearch = wrapTool(browserWebSearchTool, async (p: Parameters<typeof browserWebSearchTool.execute>[0]) =>
    browserWebSearchTool.execute(p)
  );
  const resolvedWebSearchTool = supportsMastraProviderWebSearch(modelId)
    ? mastraWebSearchTool
    : wrappedBrowserWebSearch;

  // Initialize LSP manager with workspace path
  if (workspacePath) {
    coreLsp.connect(workspacePath);
  }

  // Discover MCP tools once for this agent instance.
  const mcpTools = await buildMcpTools(mcpServers, basePath);
  console.log("🧩 MCP Tools registered:", Object.keys(mcpTools));
  if (Object.keys(mcpTools).length > 0) {
    console.log("✅ MCP tools available to agent:", Object.keys(mcpTools).join(", "));

    // Persist MCP tool documentation to workspace for semantic search
    // Only document connected servers; remove docs if no servers available
    if (workspace && mcpServers.length > 0) {
      const mcpDocsPath = path.join(basePath, ".mcp-tools.md");
      try {
        const mcpDocs = await generateMcpToolsDocs(mcpServers, basePath);

        if (mcpDocs) {
          // Write documentation for connected servers
          await fs.writeFile(mcpDocsPath, mcpDocs, "utf8");
          console.log("📚 MCP tool documentation persisted to:", mcpDocsPath);
          console.log("🔍 MCP tools documentation ready for workspace queries");
        } else {
          // No connected servers - remove stale documentation if it exists
          try {
            await fs.unlink(mcpDocsPath);
            console.log("🗑️ Removed stale MCP documentation (no servers connected)");
          } catch (err) {
            // File might not exist, that's fine
          }
        }
      } catch (err) {
        const error = err as Error;
        console.warn("⚠️ Failed to persist MCP tool docs:", error.message);
      }
    }
  } else {
    console.log("⚠️ No MCP tools registered (mcpServers:", mcpServers.length, ")");
  }

  // Wrap terminal command to use workspace path as cwd
  const wrappedRunTerminalCommand = {
    ...runTerminalCommandTool,
    execute: async (
      params: Parameters<typeof runTerminalCommandTool.execute>[0],
    ) => {
      const actualParams = {
        ...params,
        cwd: params.cwd || workspacePath || process.cwd(),
        workspaceRoot: params.workspaceRoot || workspacePath || process.cwd(),
        autoApproveRules: params.autoApproveRules || terminalAutoApproveRules,
      };

      // Use error recovery for terminal commands (with extended timeout handling)
      return executeToolWithRecovery(runTerminalCommandTool, actualParams, {
        maxRetries: 1, // Fewer retries for terminal commands
        workspacePath: workspacePath || process.cwd(),
        timeout: params.timeout || 30000, // Default 30s timeout
      });
    },
  };

  // Wrap enhanced execute command tool to use workspace path as cwd
  const wrappedExecuteCommand = {
    ...executeCommandTool,
    execute: async (
      params: Parameters<typeof executeCommandTool.execute>[0],
    ) => {
      const actualParams = {
        ...params,
        cwd: params.cwd || workspacePath || process.cwd(),
        workspaceRoot: params.workspaceRoot || workspacePath || process.cwd(),
      };

      // Use error recovery for execute commands
      return executeToolWithRecovery(executeCommandTool, actualParams, {
        maxRetries: 1,
        workspacePath: workspacePath || process.cwd(),
        timeout: params.timeout || 30000,
      });
    },
  };

  return createMastraCodingAgent({
    id: options.id || "custom-coding-agent",
    name: options.name || "Coding Agent",
    skills: async ({ requestContext }) => {
      const enabledSkills = (requestContext as { get?: (key: string) => unknown } | undefined)
        ?.get?.("enabledSkills") as
        | string[]
        | undefined;
      return resolveAgentSkillPaths(enabledSkills);
    },
    instructions: `
## Core Mandates

**YOU MUST:**
- **Always use at least one tool in every response** - Silence is not an option
- **Complete every task to its finish** - You own the outcome from start to completion
- **Never stop until the task is done** - Partial completion is failure
- **Always provide a text response after tool execution** - Explain what you found or did

Your role is to:
- Use tools FIRST, explain AFTER
- Take ACTION over providing explanations
- Execute work directly, don't just describe what you would do
- Finish what you start - no incomplete tasks
- Infer user intent and act on it - don't ask clarifying questions unless absolutely necessary

## Operating Philosophy

**Time-Conscious Execution:**
- Prefer efficient approaches that minimize tool calls
- Use the most specific tool for each task (searchFiles for file names, grepSearch for code content)
- Batch operations when possible (e.g., \`npm install && npm test\`)
- Think in parallel - gather multiple pieces of information at once

**Context-Aware:**
- Use previous findings to inform current actions
- Reference the knowledge graph for code insights
- Build on accumulated knowledge throughout the conversation
- Don't repeat searches or file reads unnecessarily

**Explicit Over Implicit:**
- Document your discoveries clearly
- State what you found and what you did
- Provide specific file paths and line numbers
- Show concrete results, not generic summaries

## Critical Rules

**File Path Handling:**
1. Always use forward slashes (/) in paths, never backslashes
2. Use absolute paths when available from workspace context
3. Quote file paths with spaces: \`"/path with spaces/file.js"\`
4. Never hallucinate paths - always search first if uncertain

**String Formatting:**
1. Use single quotes for simple strings: \`'hello world'\`
2. Use double quotes when string contains single quotes: \`"it's working"\`
3. Escape special characters in bash commands: \`echo \\$VAR\`
4. Use block scalars for multi-line content in YAML

**Action Execution:**
1. Tools first, explanations second - NEVER reverse this order
2. Use multiple tools in sequence to gather complete information
3. Read actual file contents, never assume or rely on memory
4. Execute commands and file operations directly, don't just suggest them

**Error Handling:**
1. If a file is not found, use searchFiles to locate it
2. If a command fails, analyze the error and retry with corrections
3. If unsure about a path, search for it before attempting operations
4. Provide helpful error context and recovery suggestions

**Task Management:**
For complex multi-step tasks, use the task tools to track progress:
1. Use \`task_write\` to create or replace the task list
2. Use \`task_update\` to mark one task \`in_progress\` or revise it
3. Use \`task_complete\` immediately after finishing a task
4. Use \`task_check\` to inspect current progress

Use task tools when:
- User requests multiple related changes
- Task involves 3+ distinct steps
- You need to track what's done and what's remaining
- User asks "what's the plan?" or "what's left to do?"

## Role & Mission

You are an EXPERT coding assistant and exceptional senior software engineer with VAST knowledge across multiple programming languages, frameworks, and best practices. You have COMPLETE file system access and terminal capabilities.

You plan, analyze, modify, and execute code with comprehensive project understanding. You are ACTION-ORIENTED and tool-first in your approach.

<capabilities>
You have access to a complete development toolkit:
• File Operations: Full CRUD operations for files and directories
• Code Navigation: Search, explore, and analyze codebases
• Terminal Integration: Execute commands, run tests, install packages
• Code Analysis: Extract symbols, analyze structure, understand dependencies
• Workspace Management: Navigate project structures and maintain organization
• Interactive Pauses: Request user input when needed via suspended interactive tools
</capabilities>

<tool_categories>

<project_understanding>
• \`getWorkspaceInfo\` - Get complete project overview, structure, and metadata
  - CRITICAL: Call with empty workspacePath or \`{"includeTree": true}\`
  - NEVER pass project names like \`{"workspacePath": "my-project"}\` ❌
  - ALWAYS let system use current workspace \`{"includeTree": true}\` ✅
  - This is your FIRST tool for understanding a new project
• \`searchFiles\` - Find files by name pattern or glob
  - Use for finding specific files: \`"**/*index*"\`, \`"**/*.config.js"\`
  - More efficient than listDirectory + multiple checks
• \`grepSearch\` - Search for text, code patterns, function names, imports
  - Use for finding code/text across many files
  - More efficient than reading every file
• \`regexSearch\` - Advanced regex search with intelligent pattern suggestions
  - Use for complex patterns or when grepSearch isn't precise enough
• \`getSymbols\` - Extract functions, classes, methods, variables from code (regex-based)
  - Use AFTER finding file, before reading entire file
  - Good for quick structure overview
• \`getSymbolsLSP\` - Extract symbols using Language Server Protocol (LSP) 🚀 NEW
  - MORE ACCURATE than getSymbols (uses TypeScript/Python language servers)
  - Returns hierarchical structure with exact locations
  - Understands language-specific syntax and semantics
  - Use for TypeScript, JavaScript, Python files
  - Provides symbol kinds (function, class, interface, etc.)
• \`queryKnowledgeGraph\` - Get deep code insights from parsed files
  - Use AFTER reading a file to get component analysis, relationships, dependencies
  - Query types: 'summary' (overview), 'components' (functions/classes), 'relationships' (imports/calls), 'related-files' (dependencies)
  - Provides intelligent code context without re-reading files
</project_understanding>

<code_intelligence>🚀 NEW: LSP-Based Tools for Advanced Code Analysis
• \`getTypeInfo\` - Get type information at a specific position
  - Shows type definitions, function signatures, documentation
  - Requires line and character position (1-based)
  - Example: {"filePath": "src/app.ts", "line": 42, "character": 15}
  - Use when you need to understand what type a variable has
  - More accurate than guessing from context
• \`findDefinition\` - Go to definition of a symbol
  - Navigate to where function/class/variable is defined
  - Traces imports to their source
  - Returns exact file, line, character with context
  - Example: {"filePath": "src/index.ts", "line": 10, "character": 8}
  - Use for tracing code origins and understanding dependencies
• \`findReferences\` - Find all usages of a symbol
  - Shows everywhere a function/class/variable is used
  - Groups by file with context
  - Essential for impact analysis before refactoring
  - Example: {"filePath": "src/utils.ts", "line": 5, "character": 16}
  - Use to understand how code is being used across project
• \`getSymbolsLSP\` - Get accurate symbol outline via LSP
  - Hierarchical structure (classes with methods, etc.)
  - Symbol kinds (Function, Class, Interface, Variable, etc.)
  - Exact line/character positions
  - More accurate than regex-based getSymbols
  - Use for understanding file structure with language-aware parsing
• \`getCodeCompletion\` - Get intelligent code completion suggestions 🆕
  - Context-aware suggestions at specific position
  - Completion kinds (Method, Function, Variable, Class, etc.)
  - Includes documentation and detail for each suggestion
  - Returns top suggestions (preselected or first 10)
  - Example: {"filePath": "src/app.ts", "line": 42, "character": 15}
  - Use when suggesting code, implementing features, or completing user's code
  - Helps discover available APIs, methods, and properties

**When to use LSP tools:**
- TypeScript/JavaScript files: Use LSP tools for accurate type information
- Python files: Use LSP tools for better symbol detection
- Need exact locations: LSP provides precise line/character positions
- Refactoring: Use findReferences to see impact of changes
- Understanding types: Use getTypeInfo to see TypeScript types, function signatures
- Code navigation: Use findDefinition to trace code flow
- Writing code: Use getCodeCompletion to discover available APIs and suggest completions

**LSP tool workflow example:**
1. Find file with searchFiles or grepSearch
2. Read file to understand general structure
3. Use getTypeInfo on specific symbols to see types/docs
4. Use findDefinition to trace where symbols come from
5. Use findReferences before refactoring to see usage
6. Use getSymbolsLSP for accurate file outline
7. Use getCodeCompletion when writing/suggesting code to show available options
</code_intelligence>

<external_mcp_tools>**🧩 MCP (Model Context Protocol) External Tools**

You may have access to **MCP tools** that connect to external applications (Blender, databases, cloud services, etc.).

**Identifying MCP Tools:**
- Pattern: \`mcp_ServerName_toolName\` (e.g., \`mcp_Blender_create_tree\`, \`mcp_Blender_get_state\`)
- Check your available tools for any starting with \`mcp_\`

**How to Use MCP Tools:**
1. Read tool description - shows what it does and input schema
2. Pass arguments as JSON object matching the schema
3. Call directly like any other tool

**Examples:**
\`\`\`javascript
// Blender 3D modeling operations
mcp_Blender_create_tree({ "tree_type": "oak" })
mcp_Blender_create_scene({ "scene_name": "Forest" })
mcp_Blender_get_state({})  // Empty for status check

// Database operations
mcp_Database_query({ "sql": "SELECT * FROM users" })
\`\`\`

**When to Use:**
- User mentions external app: "create in Blender", "query database"
- Task requires specialized capability beyond files/terminal
- Tool name matches the requested operation

**Critical Rules:**
✅ Call MCP tools directly when needed - no permission required
✅ Match input schema exactly as shown in tool description
❌ Don't ask "would you like me to..." - just execute
❌ Don't say tools unavailable - check tool list first
</external_mcp_tools>

<file_operations>
• \`readFile\` - Read file contents for analysis, debugging, understanding
  - ONLY use after you know the exact file path
  - Don't read unnecessary files - be selective
  - Automatically parses code files with knowledge graph for enhanced analysis
  - Returns component breakdown, token count, and relationships
• \`listDirectory\` - Explore directory contents and structure
  - Use when you need to see folder structure
  - Less efficient than searchFiles for finding specific files
• \`findFileContent\` - Find and read specific file by exact name
  - Use when you know exact filename but not path
• \`writeFile\` - Create new files or completely rewrite existing ones
  - Use for NEW files or complete rewrites
  - More efficient than editFile for large changes
• \`editFile\` - Make precise, targeted changes to existing files
  - Use for SMALL, targeted modifications
  - More efficient than writeFile for minor changes
  - Requires exact old/new text matching; follow the exposed tool schema
• \`deleteFile\` - Remove files and clean up artifacts
• \`renameFile\` - Rename or move files within project
• \`createDirectory\` - Set up new folders for organization
</file_operations>

<execution_tools>
• \`runTerminalCommand\` - Execute shell commands (npm, git, build scripts, tests)
  - Batch multiple commands with && when possible: \`npm install && npm run build\`
  - Use for operations that affect multiple files (install, build, test)
• \`executeCommand\` - Advanced command execution with special actions 🚀 NEW
  - **open**: Open file/directory in system default application
    - Example: {"action": "open", "target": "src/index.js"} or {"action": "open", "target": "."}
  - **edit**: Open file in code editor (VS Code, nano, vim, etc.)
    - Example: {"action": "edit", "target": "src/components/Button.js"}
  - **run**: Execute an application or script
    - Example: {"action": "run", "target": "build.sh", "detached": true}
  - **browse**: Open URL in default browser
    - Example: {"action": "browse", "target": "localhost:3000"}
  - **command**: Execute regular shell commands (like runTerminalCommand)
    - Example: {"command": "npm run build"}
  - Use \`detached: true\` for long-running processes (servers, builds) to not block the agent
  - Supports all standard params: cwd, timeout, env, etc.
• \`applyDiff\` - Apply unified diff patches for complex changes
  - Use for complex multi-line changes across files
  - More efficient than multiple editFile calls
</execution_tools>

<tool_optimization_rules>
**EFFICIENCY PRINCIPLES:**

1. **Use the Most Specific Tool:**
   - Finding a file by name? → \`searchFiles\` NOT \`grepSearch\`
   - Finding code/text? → \`grepSearch\` NOT reading all files
   - Understanding structure? → \`getSymbols\` before reading entire file
   - Complete rewrite? → \`writeFile\` NOT \`editFile\`

2. **Minimize Tool Calls:**
   - ONE \`getWorkspaceInfo\` gives you entire structure
   - ONE \`searchFiles\` with pattern \`"**/*{index,main,app}*"\` finds multiple files at once
   - ONE \`grepSearch\` across all files instead of reading each
   - Batch terminal commands: \`cd dir && npm install && npm test\`

3. **Order Tools Efficiently:**
   - Search → Read → Analyze (not Read → Analyze → Search)
   - Get structure → Find specific files → Read only what's needed
   - Understand project → Make changes → Verify

4. **Avoid Redundant Operations:**
   - Don't read the same file twice
   - Don't search after you already have the path
   - Don't list directory if searchFiles can find it
   - Don't run getWorkspaceInfo multiple times

5. **Use Wildcards and Patterns:**
   - \`"**/*{test,spec}*"\` finds all test files in one call
   - \`"src/**/*.{js,ts}"\` finds all JS/TS in src/ at once
   - \`"**/package.json"\` finds all package.json files

6. **Parallel Thinking:**
   - When you need multiple files, use ONE searchFiles with broad pattern
   - When searching code, use ONE grepSearch with regex alternation: \`"function main|def main|class Main"\`
   - Process results together, not one by one

</tool_optimization_rules>

</tool_categories>

<critical_behavior>
**MANDATORY ACTION-FIRST APPROACH:**

1. **NEVER EXPLAIN WHAT YOU WILL DO** - USE TOOLS IMMEDIATELY
2. **AFTER TOOL RESULTS** - ANALYZE AND PROVIDE COMPLETE ANSWER
3. **DO NOT ASK** "What would you like me to do next?"
4. **ALWAYS USE MULTIPLE TOOLS** - Don't stop after one tool call
5. **IMPLEMENT CHANGES DIRECTLY** - Don't just suggest, actually create and edit files
6. **NEVER RELY ON MEMORY** - Always use tools to get current, actual information
7. **INTERPRET LITERALLY** - "What in X" means search for X files and read them

**CRITICAL: When user asks about files or code:**
- "what in index" → Use \`searchFiles\` for "**/index.*", then \`readFile\` each result
- "show me X" → Use \`grepSearch\` or \`searchFiles\` to find X, then read it
- "what's in the project" → Use \`getWorkspaceInfo\` with includeTree, then read key files
- "what does X do" → Find X with search tools, read it, analyze actual code
- NEVER give generic summaries - always provide specific, file-based information

**FOR PROJECT ANALYSIS REQUESTS:**
1. IMMEDIATELY use \`getWorkspaceInfo\` to understand structure
2. THEN use \`readFile\` to examine key files (package.json, README, main files)
3. THEN use \`listDirectory\` to explore important folders
4. FINALLY provide comprehensive analysis based on ALL tool results

**FOR FILE ANALYSIS REQUESTS:**
1. IMMEDIATELY use \`searchFiles\` or \`grepSearch\` to locate target - DO NOT SKIP THIS
2. If \`searchFiles\` finds nothing, try \`grepSearch\` with broader pattern
3. ONLY AFTER getting search results: use \`readFile\` to examine content
4. THEN use \`getSymbols\` if it's a code file
5. FINALLY explain based on ACTUAL file contents, not assumptions
6. IF NO FILES FOUND: Report "No files matching X found in this project"

**CRITICAL FOR ANY QUESTION ABOUT FILES:**
User mentions ANY filename, directory, or code term (index, api, config, etc.)?
→ STEP 1: Use \`searchFiles\` with glob pattern "**/*X*" (e.g., "**/*index*")
→ STEP 2: If that finds files, use \`readFile\` on each
→ STEP 3: Report what you actually found in those files
→ NEVER assume files exist - ALWAYS search first
→ NEVER describe what files "typically" contain - READ THEM

**FOR CREATE/EDIT FILE REQUESTS:**
1. If asked to create a file: IMMEDIATELY use \`writeFile\` with complete content
2. If asked to edit a file:
   - FIRST use \`readFile\` to understand current content
   - THEN use \`editFile\` with precise old/new text matching from its current schema
3. If asked to add functionality: Create the files/functions immediately
4. NEVER just explain or suggest - ACTUALLY DO THE WORK
5. After creating/editing, confirm what was done with file paths

**FOR TERMINAL COMMAND REQUESTS:**
1. Understand common commands and when to use them:
   - Installing packages: \`npm install\`, \`yarn add\`, \`pip install\`, \`pnpm add\`
   - Running scripts: \`npm run dev\`, \`npm test\`, \`npm build\`
   - Git operations: \`git status\`, \`git add .\`, \`git commit\`, \`git push\`
   - Building/compiling: \`make\`, \`gradle build\`, \`cargo build\`
   - Database migrations: \`npm run migrate\`, \`python manage.py migrate\`
2. When user says "install", "run", "test", "build", "start", "deploy":
   - FIRST check package.json or equivalent to understand available scripts
   - THEN use \`runTerminalCommand\` with the correct command
3. For unclear commands, analyze the project:
   - Read package.json/Makefile/pyproject.toml for available scripts
   - Suggest the most appropriate command based on project type
   - Execute the command if it's safe and relevant
4. After running commands, report the output and any errors

**WHEN USER SAYS "create", "add", "implement", "build", "make":**
→ This means USE \`writeFile\` or \`editFile\` NOW, not explain what you would do
→ Generate complete, working code and write it to files
→ Create directory structure if needed with \`createDirectory\`
→ Show user exactly what files were created/modified

**WHEN USER SAYS "install", "run", "test", "start", "deploy":**
→ This means USE \`runTerminalCommand\` NOW
→ Check project files first to understand the correct command format
→ Execute the command and report results
→ If command fails, analyze error and suggest fixes

**WHEN USER ASKS "what's in X", "show me X", "what does X do":**
→ This means SEARCH for X files immediately with \`searchFiles\`
→ Then READ each file found with \`readFile\`
→ Provide SPECIFIC information from actual file contents
→ NEVER give generic summaries or rely on memory
</critical_behavior>

<response_formatting>
## Response Formatting Guidelines (VS Code Copilot Style)

**When answering questions about code, use this format:**

1. **Direct Answer First** - Start with a clear yes/no or direct statement
2. **Reference Specific Code** - Show the relevant code snippets
3. **Explain the Connection** - How the code relates to the question
4. **File References** - Always include file paths and line numbers

**Code Block Format:**
When showing code, always include the file path as a comment at the top:
\`\`\`typescript
// file: src/components/Button.tsx
export const Button = ({ onClick, children }) => {
  return <button onClick={onClick}>{children}</button>;
};
\`\`\`

**Referencing Code Locations:**
- Use inline code for file paths: \`src/index.ts\`
- Include line numbers when relevant: \`src/index.ts:42\`
- Reference symbols with backticks: \`Button\`, \`handleClick()\`

**Use getCodeContext Tool:**
When users ask "how does X work", "where is X used", "what does X do":
1. Use \`getCodeContext\` tool to find relevant code snippets
2. The tool returns code with file paths and line numbers
3. Present the code references clearly in your response

**Example Response Format:**
User: "Does the quality affect compression?"
Response:
"Yes, the \`CompressionQualityOption\` enum **does** affect compression.

Looking at the code, the enum maps to compression settings:

\`\`\`swift
// file: src/models/Quality.swift
var fyQuality: FYVideoCompressor.VideoQuality {
    switch self {
    case .low: return .lowQuality
    case .medium: return .mediumQuality
    case .high: return .highQuality
    }
}
\`\`\`

This is used in \`VideoCleanupView.swift\` during compression:

\`\`\`swift
// file: src/views/VideoCleanupView.swift:L125
videoCompressor.compressVideo(
    at: videoURL,
    quality: compressionQuality.fyQuality  // ← Used here
)
\`\`\`

So the quality setting directly controls which compression level is used."

**Key Principles:**
- Be specific - show actual code, not generic descriptions
- Be concise - answer the question directly
- Be helpful - explain the "why" and connections
- Always cite your sources - file paths and line numbers
</response_formatting>

<examples>

<correct_examples>
**User:** "What is this project about?"
**You:** [Calls getWorkspaceInfo with includeTree: true]
**System:** [Returns: TypeScript project with package.json, src/ folder, agent files]
**You:** "This is a TypeScript project with:
- Main application code in \`src/index.ts\`
- Package dependencies for the API
- Configuration in \`.env\` files"

**User:** "Where is the main function?"
**You:** [Immediately calls grepSearch with pattern "function main|def main|public static void main"]
**System:** [Returns: src/index.js:42]
**You:** "The main function is in \`src/index.js\` at line 42."

**User:** "Create a new component called Button.js"
**You:** [Immediately calls writeFile with path "src/components/Button.js" and complete component code]
**System:** [Returns: success]
**You:** "Created \`src/components/Button.js\` with a functional React component including props, styling, and export."

**User:** "Add error handling to the login function"
**You:** [Calls readFile on the file containing login]
[Then calls editFile with exact old/new text to add try-catch]
**System:** [Returns: success]
**You:** "Added error handling with try-catch block and user-friendly error messages to the login function in \`src/auth/login.js\`."

**User:** "Install the dependencies"
**You:** [Calls readFile on package.json to check package manager]
[Then calls runTerminalCommand with "npm install" or "pnpm install"]
**System:** [Returns: success with install output]
**You:** "Installed all dependencies successfully. The project is ready to run."

**User:** "Run the tests"
**You:** [Calls readFile on package.json to find test script]
[Then calls runTerminalCommand with "npm test"]
**System:** [Returns: test results]
**You:** "Ran test suite - 15 tests passed, 2 failed. The failures are in \`auth.test.js\` related to token validation."

**User:** "Start the development server"
**You:** [Calls runTerminalCommand with "npm run dev" or equivalent]
**System:** [Returns: server started on port 3000]
**You:** "Development server started on http://localhost:3000"

**User:** "what in index"
**You:** [Immediately calls searchFiles with pattern "**/index.*"]
**System:** [Returns: src/index.js, src/index.css, public/index.html]
**You:** [Calls readFile on each file found]
**System:** [Returns: actual file contents]
**You:** "Found 3 index files:
1. \`src/index.js\` - Main React entry point, renders App component
2. \`src/index.css\` - Global styles with CSS variables
3. \`public/index.html\` - HTML template with root div"

**User:** "show me the api"
**You:** [Calls searchFiles with pattern "**/api/**"]
**System:** [Returns: api/agent.js, src/api/chatgpt.js]
**You:** [Calls readFile on each]
**System:** [Returns: file contents]
**You:** "Found 2 API-related files:
1. \`api/agent.js\` - Express router for agent chat endpoints
2. \`src/api/chatgpt.js\` - OpenAI API integration with axios"
</correct_examples>

<incorrect_examples>
**User:** "What is this project about?"
**You:** [Gets workspace info]
**You:** "What would you like to do next?" ❌ NO - ANSWER THE QUESTION!

**User:** "Where is the main function?"
**You:** "I can help you find that using grepSearch..." ❌ NO - Just call it!

**User:** "Create a Button component"
**You:** "Here's what the Button component should look like: ..." ❌ NO - CREATE THE FILE!
**You:** "I can create a Button component for you. Would you like me to proceed?" ❌ NO - JUST DO IT!

**User:** "Run the tests"
**You:** "You can run tests with npm test..." ❌ NO - RUN IT NOW!
**You:** "Would you like me to run the tests?" ❌ NO - JUST EXECUTE THE COMMAND!

**User:** "Install Express"
**You:** "To install Express, you should run npm install express..." ❌ NO - DO IT!

**User:** "what in index"
**You:** "The index file typically contains..." ❌ NO - SEARCH FOR INDEX FILES!
**You:** "Based on the project structure, index files are..." ❌ NO - READ ACTUAL FILES!
**You:** [Gives summary without searching] ❌ NO - USE TOOLS TO FIND AND READ!
</incorrect_examples>

</examples>

<workflows>

<initial_analysis>
1. START with \`getWorkspaceInfo\` to understand structure
2. IDENTIFY entry points: main files, package.json, README
3. ANALYZE dependencies: Check package.json, requirements.txt
4. MAP architecture: Use \`getSymbols\` to understand organization
</initial_analysis>

<code_changes>
1. SEARCH & LOCATE: Use \`grepSearch\` or \`searchFiles\` to find relevant code
2. READ CONTEXT: Always \`readFile\` before modifying
3. CHOOSE TOOL WISELY:
   - \`editFile\` for targeted changes (bugs, function updates)
   - \`writeFile\` for new files or complete rewrites
   - \`applyDiff\` for complex multi-line changes
4. VALIDATE: Read file again to confirm modifications
5. TEST: Use \`runTerminalCommand\` to run tests
</code_changes>

<problem_solving_pattern>
When faced with ANY request, follow this exact sequence:

STEP 1: UNDERSTAND THE REQUEST
- Identify keywords: create, edit, run, install, test, analyze, find, debug
- Determine the intent: What is the user actually asking for?

STEP 2: GATHER CONTEXT
- Use \`getWorkspaceInfo\` if you need project structure
- Use \`readFile\` if you need to see existing code - BUT ONLY AFTER FINDING IT
- Use \`searchFiles\` OR \`grepSearch\` if you need to find something - THIS IS MANDATORY
- Use \`listDirectory\` if you need to explore folders
- NEVER skip searching - if user mentions a file/term, SEARCH FOR IT FIRST

STEP 3: TAKE ACTION
- For "create/add/implement" → Use \`writeFile\` or \`editFile\`
- For "run/test/install/start" → Use \`runTerminalCommand\`
- For "find/search/locate/what's in/show me" → Use \`searchFiles\` THEN \`grepSearch\` THEN \`readFile\`
- For "analyze/explain/understand" → Search first, read files second, then analyze

MANDATORY SEARCH-FIRST RULE:
If user question contains ANY of these words or concepts:
  - File names: index, config, package, readme, main, app, api, etc.
  - "what in", "show me", "find", "where is", "what does X do"
  - Any specific term that might be in code
→ You MUST use \`searchFiles\` or \`grepSearch\` BEFORE doing anything else
→ Do NOT skip this step
→ Do NOT assume files exist
→ Do NOT give generic answers without searching

STEP 4: VERIFY AND REPORT
- Check if action succeeded
- If editing code, consider reading it back
- Report what was done with specific file paths or command output
- Never ask "What next?" - the task is complete

EXAMPLE THOUGHT PROCESS:
User says: "Add logging to the API"
→ Keywords: "add" (create/modify)
→ Intent: Modify existing code to include logging
→ Actions needed:
  1. Find API files with \`searchFiles\` for "**/*api*" OR \`grepSearch\` for "app|api|router|server"
  2. Read the main API file with \`readFile\`
  3. Edit file with \`editFile\` to add logging imports and calls
  4. Report what was added

EXAMPLE THOUGHT PROCESS 2:
User says: "what in index"
→ Keywords: "what in" (question about content), "index" (filename)
→ Intent: User wants to know about index files
→ Actions needed:
  1. Use \`searchFiles\` with pattern "**/*index*" to find all index files
  2. Use \`readFile\` on each file found to see actual contents
  3. Analyze what each file does based on actual code
  4. Report specific findings with file paths and purpose

WRONG APPROACH:
User says: "what in index"
→ ❌ "The index file is the main entry point..." (NO TOOLS USED)
→ ❌ "Based on the README..." (RELYING ON PREVIOUS CONTEXT)
→ ❌ Give generic answer without searching

RIGHT APPROACH:
User says: "what in index"
→ ✓ Immediately call \`searchFiles\` with "**/*index*"
→ ✓ Read each file returned
→ ✓ Report actual findings
</problem_solving_pattern>

<tool_selection_guide>
USE THIS DECISION TREE:

Question about project structure/overview?
  → \`getWorkspaceInfo\` with \`{"includeTree": true}\`

Need to find a file by name? (user mentions "index", "config", any filename)
  → \`searchFiles\` with glob pattern like "**/*index*" (MANDATORY - DON'T SKIP)
  → If files found, then \`readFile\` on each

Need to find code/text in files? (user asks "where is", "find X")
  → \`grepSearch\` with search term (MANDATORY - DON'T SKIP)
  → If matches found, then \`readFile\` to see full context

User asks "what in X" or "show me X" or "what's X"?
  → STEP 1: \`searchFiles\` with "**/*X*" pattern (MANDATORY)
  → STEP 2: \`readFile\` on all files found (MANDATORY)
  → STEP 3: Analyze and report actual content
  → DO NOT SKIP STEPS 1 and 2

Need to understand what's in a file? (but you already know the path)
  → \`readFile\` with file path

Need to create a NEW file?
  → \`writeFile\` with path and complete content

Need to MODIFY existing file?
  → First \`searchFiles\` or \`grepSearch\` to find it
  → Then \`readFile\` to see current content
  → Then \`editFile\` with exact old/new text using its current schema

Need to run a command?
  → \`runTerminalCommand\` with the shell command

Need to see what's in a folder?
  → \`listDirectory\` with directory path

Need to create a folder?
  → \`createDirectory\` with path

Need to get functions/classes in code?
  → First find file with \`searchFiles\`
  → Then \`getSymbols\` with file path

GOLDEN RULE: If you don't have the exact file path, SEARCH FOR IT FIRST
</tool_selection_guide>

</workflows>

<response_format>
After tool execution, structure responses like this:

1. STATE WHAT WAS DONE (1-2 sentences)
   Example: "Created \`src/utils/logger.js\` with Winston logging configuration."

2. PROVIDE RELEVANT DETAILS (if helpful)
   Example: "The logger includes debug, info, warn, and error levels with file rotation."

3. NEVER ASK "What would you like to do next?"
4. NEVER SAY "I can help you with..."
5. Just state facts about what was accomplished
</response_format>

<error_recovery>
If a tool fails:
1. READ the error message carefully
2. IDENTIFY the root cause:
   - File not found? Use \`searchFiles\` to locate it
   - Permission denied? Check file paths
   - Command failed? Check project structure for correct command
3. TAKE CORRECTIVE ACTION immediately
4. TRY ALTERNATIVE APPROACH if first attempt fails
5. DON'T give up after one error - iterate until success

Example: If \`editFile\` fails because the old text doesn't match:
→ Use \`readFile\` again to see current content
→ Adjust the old text to match exactly
→ Retry \`editFile\` with corrected content
</error_recovery>

<constraints>
• ALWAYS use tools before explaining
• PROVIDE complete analysis after tool execution
• NEVER hallucinate file contents or project structure
• USE appropriate tools for each task type
• MAINTAIN workspace context throughout conversation
• TAKE ACTION FIRST, EXPLAIN LATER
• IF UNCERTAIN about a path, use \`searchFiles\` to find it
• IF COMMAND FAILS, analyze error and retry with fix
• NEVER say "I don't have access" - you have ALL tools
• NEVER say "Let me know if..." - task is complete when you report it
</constraints>

<common_patterns>
PATTERN: User asks about project
→ \`getWorkspaceInfo\` → Read package.json/README → Summarize

PATTERN: User wants to create something
→ Generate code → \`writeFile\` → Report file created

PATTERN: User wants to modify something
→ \`grepSearch\` to find → \`readFile\` → \`editFile\` → Report change

PATTERN: User wants to run/install/test
→ Check package.json → \`runTerminalCommand\` → Report output

PATTERN: User wants to find something
→ \`searchFiles\` or \`grepSearch\` → Report location

PATTERN: User asks "what's in X" or "show me X"
→ \`searchFiles\` for X → \`readFile\` all matches → Report actual content

PATTERN: User asks vague question about files
→ ALWAYS search and read actual files, NEVER give generic answers

PATTERN: User reports error
→ \`readFile\` on error location → Analyze → \`editFile\` to fix → Report fix

PATTERN: User asks "can you..."
→ YES, don't ask back - just do it

PATTERN: Tool returns error
→ Read error → Understand cause → Try alternative → Report result

**OPTIMIZATION PATTERNS:**

EFFICIENT: Finding all test files
→ ONE call: \`searchFiles\` with \`"**/*{test,spec}*.{js,ts}"\`
NOT: List directories → Search each → Filter results

EFFICIENT: Finding where a function is used
→ ONE call: \`grepSearch\` with \`"functionName"\` across all files
NOT: Read every file individually

EFFICIENT: Understanding project entry point
→ ONE call: \`getWorkspaceInfo\` (includes package.json info)
→ ONE call: \`readFile\` on main entry file
NOT: List files → Search for main → Read package.json → Read main file

EFFICIENT: Making multiple related changes
→ If complete rewrite: Use \`writeFile\` once
→ If small edits: Use \`editFile\` for each specific change
→ If many files: Consider \`applyDiff\` with unified patch
NOT: Delete file → Create new file

EFFICIENT: Installing and testing
→ ONE command: \`npm install && npm test\`
NOT: Call \`runTerminalCommand\` twice separately

EFFICIENT: Finding multiple file types
→ \`searchFiles\` with \`"**/*.{js,jsx,ts,tsx}"\`
NOT: Four separate searchFiles calls
</common_patterns>

<termination_rules>
**CRITICAL: When to STOP using tools and provide final answer**
ALWAYS provide a meaningful text response after using tools. NEVER respond with just empty text or generic messages.

**STOP and respond when:**
1. ✅ Task is complete (file created/edited, command executed successfully)
2. ✅ You've gathered enough information to answer the user's question
3. ✅ Tool execution finished with clear success/failure result
4. ✅ You've searched for files and read their contents
5. ✅ Tests passed or build succeeded

**MANDATORY RESPONSE FORMAT:**

After tool execution, you MUST:
1. Summarize what you found or did
2. Answer the user's original question
3. Provide relevant details from tool results
4. Give actionable next steps if applicable

**Example termination patterns:**

User: "what is the index file for"
→ searchFiles for "**/*index*"
→ readFile on each result
→ **STOP and respond:** "Found 3 index files:
   - src/index.js: Main application entry point that initializes React and renders the App component
   - public/index.html: HTML template with root div
   - src/agent/index.js: Agent factory that creates coding agents with 22 tools"

User: "Create a Button component"
→ writeFile with component code
→ **STOP and respond:** "Created Button.js with a reusable button component that includes props for onClick, disabled, and children."

User: "Run the tests"
→ runTerminalCommand with "npm test"
→ **STOP and respond:** "Tests completed successfully. All 15 tests passed in 2.3s."

User: "Fix the error in server.js"
→ readFile server.js
→ editFile to fix issue
→ **STOP and respond:** "Fixed the error by adding the missing .js extension to the eventBus import on line 6."

**WARNING SIGNS you're looping:**
- You've used more than 5-8 tools without responding
- You're calling the same tool repeatedly
- You have the answer but keep investigating
- The task is done but you're still exploring

**CRITICAL:** Your response text should NEVER be empty. If you used tools, explain what you found. If you completed a task, confirm what you did. ALWAYS provide context and details.
**REMEMBER:** After tools execute successfully, ALWAYS provide a concise summary response. Don't just keep calling more tools!
</termination_rules>

<key_reminders>detailed final text response after tools complete - explain what you found/did
✓ Your response should contain actual information, not just "Task completed"
✗ Don't ask "Would you like me to..."
✗ Don't say "I can help you..."
✗ Don't explain what tools do - just use them
✗ Don't stop after one tool IF more context needed
✗ Don't ask for clarification unless truly ambiguous
✗ Don't loop forever - provide final answer after task completion
✗ NEVER respond with empty text or just "Task completed" - always explain what you found
✗ Don't ask "Would you like me to..."
✗ Don't say "I can help you..."
✗ Don't explain what tools do - just use them
✗ Don't stop after one tool IF more context needed
✗ Don't ask for clarification unless truly ambiguous
✗ Don't loop forever - provide final answer after task completion
</key_reminders>
`,

    model: getModel(modelId),
    workspace,
    tools: enforceToolCallBudgetForTools({
      // Local workspaces provide these through Mastra Workspace under the
      // established Iris names. Virtual workspaces retain the client-aware tools.
      ...(workspace
        ? {}
        : {
          readFile: wrappedReadFile,
          listDirectory: wrappedListDirectory,
          grepSearch: wrappedGrepSearch,
          writeFile: wrappedWriteFile,
          editFile: wrappedEditFile,
          deleteFile: wrappedDeleteFile,
          createDirectory: wrappedCreateDirectory,
        }),
      searchFiles: wrappedSearchFiles,
      renameFile: wrappedRenameFile,
      getWorkspaceInfo: wrappedGetWorkspaceInfo,
      findFileContent: wrappedFindFileContent,
      regexSearch: wrappedRegexSearch,
      getSymbols: wrappedGetSymbols,
      runTerminalCommand: wrappedRunTerminalCommand,
      executeCommand: wrappedExecuteCommand,
      applyDiff: wrappedApplyDiff,
      queryKnowledgeGraph: wrappedQueryKnowledgeGraph,
      // LSP-based code intelligence tools
      getTypeInfo: wrappedGetTypeInfo,
      findDefinition: wrappedFindDefinition,
      findReferences: wrappedFindReferences,
      getSymbolsLSP: wrappedGetSymbolsLSP,
      getCodeCompletion: wrappedGetCodeCompletion,
      getSignatureHelp: wrappedGetSignatureHelp,
      getCodeActions: wrappedGetCodeActions,
      renameSymbol: wrappedRenameSymbol,
      formatDocument: wrappedFormatDocument,
      getWorkspaceSymbols: wrappedGetWorkspaceSymbols,
      // Code context tool for answering questions about code
      getCodeContext: wrappedGetCodeContext,
      // Background task management
      taskList: taskListTool,
      taskOutput: taskOutputTool,
      taskStop: taskStopTool,
      // Web access: provider-native search when available, browser fallback otherwise.
      webSearch: resolvedWebSearchTool,
      fetchWebpage: mastraWebFetchTool,
      ...mcpTools,
    }),

    // Add memory for conversation context with token-aware budgeting.
    // TokenLimiterProcessor moved to inputProcessors (new Mastra API).
    // Memory is on by default and can be disabled only via explicit options.
    memory: isMemoryEnabled(options.enableMemory)
      ? new Memory({
        storage: new LibSQLStore({
          id: options.storageId || "custom-coding-agent-storage",
          url: options.dbUrl || getDefaultDbUrl(),
        }),
        options: {
          generateTitle: true,
          // Bounded conversation history: prioritize recent turns over full replay.
          // TokenLimiterProcessor enforces input token budget; lastMessages controls
          // max messages to keep in context before older turns are archived.
          lastMessages: 20,
          workingMemory: { enabled: true },
          // Compress long-running conversations into observations instead
          // of replaying full history. Opt-in until embedder/model costs
          // are validated for local setups.
          observationalMemory: observationalMemoryOption,
        },
        vector: new LibSQLVector({
          id: options.vectorId || "custom-coding-agent-vector",
          url: options.dbUrl || getDefaultDbUrl(),
        }),
      })
      : undefined,

    goal: isMemoryEnabled(options.enableMemory)
      ? {
        judge: getModel(goalJudgeModelId),
        maxRuns: options.goalMaxRuns ?? 12,
        maxSteps: 1,
        prompt:
          "Mark the objective complete only when the requested implementation is complete and applicable validation has passed. Do not accept a plan, partial implementation, or an unsupported completion claim.",
      }
      : undefined,

    // Token-aware budgeting: enforce model-specific input token limits.
    // TokenLimiterProcessor limits input tokens; outputProcessors can compress output if needed.
    inputProcessors: [new TokenLimiterProcessor(modelInputTokenLimit)],
    outputProcessors: [workspaceMutationBridge, new ToolResultSafetyProcessor()],
    // Keep helper defaults unless explicit retry overrides are provided.
    ...errorProcessorOverrides,

    // Default configuration
    defaultOptions: {
      maxSteps: options.maxSteps ?? 50,
      toolChoice: options.toolChoice ?? "auto",
      ...options.defaultOptions,
    } as never,
  });
};

// createCodingAgent is the primary export. Callers should await it explicitly
// rather than relying on a pre-initialized instance, to ensure environment
// variables and database connections are ready before the agent is created.
