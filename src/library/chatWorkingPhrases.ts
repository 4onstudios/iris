/**
 * Categorized working/thinking message pools, inspired by VS Code's
 * chatThinkingContentPart.ts. Labels are split into three categories so
 * the UI can show context-appropriate phrases depending on what the agent
 * is doing (pure reasoning vs terminal vs other tools).
 */

export type WorkingMessageCategory = "thinking" | "terminal" | "tool";

export const defaultThinkingMessages: readonly string[] = [
  "Thinking",
  "Reasoning",
  "Considering",
  "Analyzing",
  "Evaluating",
  "Working",
];

export const terminalMessages: readonly string[] = [
  "Executing",
  "Running",
  "Processing",
];

export const toolMessages: readonly string[] = [
  "Processing",
  "Preparing",
  "Loading",
  "Analyzing",
  "Evaluating",
];

export const CHAT_WORKING_FUN_MESSAGES = [
  "Bribing the hamster",
  "Reticulating splines",
  "Untangling the spaghetti",
  "Communing with the codebase",
] as const;

const FUN_WORKING_MESSAGE_RATE = 50;

export const pickChatWorkingFunMessage = (seed: number): string => {
  if (!Number.isFinite(seed)) {
    return CHAT_WORKING_FUN_MESSAGES[0];
  }

  const normalizedSeed = Math.abs(Math.trunc(seed));
  return CHAT_WORKING_FUN_MESSAGES[
    normalizedSeed % CHAT_WORKING_FUN_MESSAGES.length
  ];
};

export const maybePickFunWorkingMessage = (
  random: () => number = Math.random,
): string | undefined => {
  if (Math.floor(random() * FUN_WORKING_MESSAGE_RATE) !== 0) {
    return undefined;
  }

  return CHAT_WORKING_FUN_MESSAGES[
    Math.floor(random() * CHAT_WORKING_FUN_MESSAGES.length)
  ];
};

/**
 * Per-category phrase pool that drains without replacement, matching VS Code's
 * getRandomWorkingMessage behavior. Each category maintains its own pool so
 * phrases don't repeat until the pool is exhausted, at which point it refills.
 */
export class WorkingMessagePool {
  private pools = new Map<WorkingMessageCategory, string[]>();

  constructor(
    private readonly random: () => number = Math.random,
    private readonly configService?: {
      getCustomPhrases?: () => { customPhrases: string[]; replaceDefaults: boolean };
    },
  ) {}

  /**
   * Pick a random message from the given category, draining the pool without
   * replacement. When the pool is empty, it refills from the category defaults
   * (optionally merged with custom phrases).
   */
  pick(category: WorkingMessageCategory = "tool"): string {
    const fun = maybePickFunWorkingMessage(this.random);
    if (fun) {
      return fun;
    }

    let pool = this.pools.get(category);
    if (!pool || pool.length === 0) {
      const defaults = this.getDefaultsForCategory(category);
      pool = this.buildPhrasePool(defaults);
      this.pools.set(category, pool);
    }

    const index = Math.floor(this.random() * pool.length);
    return pool.splice(index, 1)[0];
  }

  private getDefaultsForCategory(category: WorkingMessageCategory): readonly string[] {
    switch (category) {
      case "thinking":
        return defaultThinkingMessages;
      case "terminal":
        return terminalMessages;
      case "tool":
      default:
        return toolMessages;
    }
  }

  private buildPhrasePool(defaults: readonly string[]): string[] {
    const custom = this.configService?.getCustomPhrases?.();
    if (custom && custom.customPhrases.length > 0) {
      return custom.replaceDefaults
        ? [...custom.customPhrases]
        : [...defaults, ...custom.customPhrases];
    }
    return [...defaults];
  }
}

/**
 * Minimum dwell time for a working label before picking a new one.
 * Prevents flicker when the label rotates, matching VS Code's
 * WORKING_LABEL_MIN_DWELL_MS.
 */
export const WORKING_LABEL_MIN_DWELL_MS = 1200;

/**
 * Pick a working label with dwell-time enforcement. Reuses the previous label
 * if it was picked within the dwell window to avoid visual flicker.
 */
export function pickWorkingLabelWithDwell(
  pool: WorkingMessagePool,
  category: WorkingMessageCategory,
  state: { label: string; pickedAt: number } | undefined,
  now: number = Date.now(),
): { label: string; pickedAt: number } {
  if (state && now - state.pickedAt < WORKING_LABEL_MIN_DWELL_MS) {
    return { label: state.label, pickedAt: now };
  }

  return { label: pool.pick(category), pickedAt: now };
}
