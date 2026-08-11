type OpenRouterModelSettings = {
  reasoning: {
    max_tokens: number;
  };
  provider: {
    order: string[];
    allow_fallbacks: boolean;
    require_parameters: boolean;
  };
};

export const resolveOpenRouterModelSettings = (
  modelId: string,
): OpenRouterModelSettings | undefined => {
  if (modelId.toLowerCase() !== "moonshotai/kimi-k3") {
    return undefined;
  }

  return {
    reasoning: {
      max_tokens: 2048,
    },
    provider: {
      order: ["moonshotai", "baseten", "wafer", "morph", "fireworks"],
      allow_fallbacks: true,
      require_parameters: true,
    },
  };
};