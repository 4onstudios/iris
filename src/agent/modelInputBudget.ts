/**
 * Input-token budgeting for the agent runtime.
 *
 * The agent runtime trims conversation history with a token limiter whose
 * budget defaults to the model's *total* context window. That leaves no room
 * for the generated response, reasoning tokens, or the tool JSON schemas (which
 * the limiter never counts), so long sessions eventually fail mid-conversation
 * with provider errors such as "Your input exceeds the context window of this
 * model". Reserving headroom keeps the trimmed history small enough that the
 * full request still fits.
 */

const MIN_RESERVED_TOKENS = 16_000;
const MAX_RESERVED_TOKENS = 128_000;
const RESERVE_RATIO = 0.25;
const MIN_INPUT_TOKEN_BUDGET = 8_000;

/** Applied when the model is unknown and no pattern matches. */
export const DEFAULT_CONTEXT_WINDOW = 128_000;

export const INPUT_TOKEN_LIMIT_ENV_VAR = "IRIS_AGENT_INPUT_TOKEN_LIMIT";

/**
 * Total context windows (input + output) for selectable models. Keep in sync
 * with the catalog in `src/components/ModelSelector.tsx`.
 */
const MODEL_CONTEXT_WINDOWS: Record<string, number> = {
  "openrouter/openai/gpt-5.3-codex": 400_000,
  "openrouter/deepseek/deepseek-v4-flash": 128_000,
  "openrouter/moonshotai/kimi-k3": 256_000,
  "openrouter/deepseek/deepseek-chat": 164_000,
  "openrouter/z-ai/glm-5.3-flash": 128_000,
  "gemini-2.5-pro": 173_000,
  "gemini-3.5-flash": 1_000_000,
  "gpt-5.2": 192_000,
  "gpt-5.2-codex": 400_000,
  "gpt-5.3-codex": 400_000,
  "gpt-5.4": 1_000_000,
  "claude-haiku-4-5": 200_000,
  "claude-opus-4-8": 1_000_000,
  "claude-fable-5": 1_000_000,
  "claude-sonnet-4-6": 1_000_000,
};

const inferContextWindowByPattern = (normalizedId: string): number | null => {
  if (normalizedId.includes("gemini")) return 1_000_000;
  if (normalizedId.includes("claude")) {
    return normalizedId.includes("haiku") ? 200_000 : 1_000_000;
  }
  if (normalizedId.includes("codex")) return 400_000;
  if (normalizedId.includes("gpt-5")) return 192_000;
  if (normalizedId.includes("gpt-4o")) return 128_000;
  if (normalizedId.includes("kimi")) return 256_000;
  return null;
};

const getLookupCandidates = (modelId: string): string[] => {
  const normalized = modelId.trim().toLowerCase();
  if (!normalized) {
    return [];
  }

  const base = normalized.endsWith("-other")
    ? normalized.slice(0, -"-other".length)
    : normalized;

  const candidates = new Set([base]);
  if (base.startsWith("openrouter/")) {
    candidates.add(base.slice("openrouter/".length));
  } else if (base.includes("/")) {
    candidates.add(`openrouter/${base}`);
  }

  return Array.from(candidates);
};

/** Total context window (input + output) advertised for `modelId`. */
export const resolveModelContextWindow = (modelId: string): number => {
  const candidates = getLookupCandidates(modelId);

  for (const candidate of candidates) {
    const exact = MODEL_CONTEXT_WINDOWS[candidate];
    if (exact) {
      return exact;
    }
  }

  for (const candidate of candidates) {
    const inferred = inferContextWindowByPattern(candidate);
    if (inferred) {
      return inferred;
    }
  }

  return DEFAULT_CONTEXT_WINDOW;
};

/**
 * Largest history budget that still leaves room for the response and for tool
 * schemas, which the runtime's token limiter does not account for.
 */
export const resolveAgentInputTokenBudget = (modelId: string): number => {
  const contextWindow = resolveModelContextWindow(modelId);
  const reserved = Math.min(
    MAX_RESERVED_TOKENS,
    Math.max(MIN_RESERVED_TOKENS, Math.floor(contextWindow * RESERVE_RATIO)),
  );

  return Math.max(MIN_INPUT_TOKEN_BUDGET, contextWindow - reserved);
};

const readExplicitBudget = (
  env: NodeJS.ProcessEnv,
): number | null => {
  const raw = env[INPUT_TOKEN_LIMIT_ENV_VAR]?.trim();
  if (!raw) {
    return null;
  }

  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

/**
 * Publish the computed budget so the agent runtime's token limiter trims
 * history before the provider rejects the request. An explicit, valid operator
 * override always wins.
 */
export const applyAgentInputTokenBudget = (
  modelId: string,
  env: NodeJS.ProcessEnv = process.env,
): number => {
  const explicit = readExplicitBudget(env);
  if (explicit !== null) {
    return explicit;
  }

  const budget = resolveAgentInputTokenBudget(modelId);
  env[INPUT_TOKEN_LIMIT_ENV_VAR] = String(budget);
  return budget;
};
