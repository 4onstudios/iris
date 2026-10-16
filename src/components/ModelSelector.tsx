import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import Star from "./icons/Star";
import ImageIcon from "./icons/Image";
import "../styles/ModelSelector.css";

type ModelOption = {
  id: string;
  name: string;
  description: string;
  provider: string;
  origin?: "openrouter" | "direct";
  tier: number;
  contextWindow: string;
  supportsVision?: boolean;
};

export type AvailableModelOption = {
  id: string;
  name: string;
  provider: string;
  tier: number;
  supportsVision?: boolean;
};

type ModelSelectorProps = {
  selectedModel: string;
  onModelChange: (modelId: string) => void;
  compact?: boolean;
  className?: string;
};

const TOP_PROGRAMMING_OPENROUTER_IDS = new Set<string>([
  "openrouter/stepfun/step-5-preview",
  "openrouter/deepseek/deepseek-v4.1-flash",
  "openrouter/xiaomi/mimo-v2.6-flash",
  "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free",
  "openrouter/z-ai/glm-5.3-flash",
]);
const OPENROUTER_PROGRAMMING_RANKINGS_URL =
  "https://openrouter.ai/api/frontend/v1/rankings/programming-language?tag=Python";
const OPENROUTER_MODEL_ENDPOINTS_URL = "https://openrouter.ai/api/v1/models";

const resolveModelOrigin = (model: ModelOption): "openrouter" | "direct" => {
  if (model.origin) return model.origin;
  return model.id.startsWith("openrouter/") ? "openrouter" : "direct";
};

const ORIGIN_LABELS: Record<"openrouter" | "direct", string> = {
  openrouter: "via OpenRouter",
  direct: "direct",
};

const AVAILABLE_MODELS: ModelOption[] = [
  // Top five models in OpenRouter's programming rankings, in leaderboard order.
  {
    id: "openrouter/stepfun/step-5-preview",
    name: "Step 5 Preview (via OpenRouter)",
    description: "Agentic coding model with tool-calling support",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "1M",
    supportsVision: true,
  },
  {
    id: "openrouter/deepseek/deepseek-v4.1-flash",
    name: "DeepSeek V4.1 Flash (via OpenRouter)",
    description: "Fast coding model with tool-calling support",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "1M",
    supportsVision: true,
  },
  {
    id: "openrouter/xiaomi/mimo-v2.6-flash",
    name: "MiMo V2.6 Flash (via OpenRouter)",
    description: "Fast coding model with tool-calling support",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "1.05M",
    supportsVision: true,
  },
  {
    id: "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free",
    name: "Nemotron 3 Ultra (free, via OpenRouter)",
    description: "Open frontier reasoning model with tool-calling support",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "1M",
  },
  // OpenRouter Codex models with verified tool-calling support, ordered by cost.
  {
    id: "openrouter/openai/gpt-5.3-codex",
    name: "GPT-5.3-Codex (via OpenRouter)",
    description: "Most capable Codex model with tools and reasoning",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "400K",
    supportsVision: true,
  },
   {
    id: "openrouter/deepseek/deepseek-v4-flash",
    name: "DeepSeek V4 Flash (via OpenRouter)",
    description: "Fast coding model with tool-calling support",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "128K",
  },
  {
    id: "openrouter/moonshotai/kimi-k3",
    name: "Kimi K3 (via OpenRouter)",
    description: "High-intelligence coding model for complex tool workflows",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "256K",
    supportsVision: true,
  },
  {
    id: "openrouter/deepseek/deepseek-chat",
    name: "DeepSeek Chat (via OpenRouter)",
    description: "Cost-effective coding model with tool-calling support",
    provider: "OpenRouter",
    tier: 2,
    contextWindow: "164K",
  },
  {
    id: "openrouter/z-ai/glm-5.3-flash",
    name: "GLM-5.3 Flash (via OpenRouter)",
    description: "Fast coding model with reasoning and tool-calling support",
    provider: "OpenRouter",
    tier: 2,
    contextWindow: "1M",
    supportsVision: true,
  },

  // Google (direct)
  {
    id: "gemini-2.5-pro",
    name: "Gemini 2.5 Pro",
    description: "Advanced reasoning model with strong coding performance",
    provider: "Google",
    tier: 3,
    contextWindow: "173K",
    supportsVision: true,
  },
  {
    id: "gemini-3.5-flash",
    name: "Gemini 3.5 Flash",
    description: "High-speed Gemini model for everyday coding tasks",
    provider: "Google",
    tier: 2,
    contextWindow: "1M",
    supportsVision: true,
  },

  // OpenAI (direct)
  {
    id: "gpt-5.2",
    name: "GPT-5.2",
    description: "Balanced GPT-5.2 model for general tasks",
    provider: "OpenAI",
    tier: 3,
    contextWindow: "192K",
    supportsVision: true,
  },
  {
    id: "gpt-5.2-codex",
    name: "GPT-5.2-Codex",
    description: "Code-specialized GPT-5.2 Codex model",
    provider: "OpenAI",
    tier: 3,
    contextWindow: "400K",
    supportsVision: true,
  },
  {
    id: "gpt-5.3-codex",
    name: "GPT-5.3-Codex",
    description: "Advanced coding-focused GPT-5.3 Codex model",
    provider: "OpenAI",
    tier: 3,
    contextWindow: "400K",
    supportsVision: true,
  },
  {
    id: "gpt-5.4",
    name: "GPT-5.4",
    description: "Latest high-capability GPT-5 generation",
    provider: "OpenAI",
    tier: 3,
    contextWindow: "1M",
    supportsVision: true,
  },

  // Anthropic (direct)
  {
    id: "claude-haiku-4-5",
    name: "Claude Haiku 4.5",
    description: "Fast Anthropic model for concise coding assistance",
    provider: "Anthropic",
    tier: 2,
    contextWindow: "200K",
    supportsVision: true,
  },
  {
    id: "claude-opus-4-8",
    name: "Claude Opus 4.8",
    description: "Anthropic high-end model for complex implementation tasks",
    provider: "Anthropic",
    tier: 3,
    contextWindow: "1M",
    supportsVision: true,
  },
  {
    id: "claude-fable-5",
    name: "Claude Fable 5",
    description: "Anthropic reasoning model tuned for advanced coding workflows",
    provider: "Anthropic",
    tier: 3,
    contextWindow: "1M",
    supportsVision: true,
  },
  {
    id: "claude-sonnet-4-6",
    name: "Claude Sonnet 4.6",
    description: "Strong performance for coding and planning tasks",
    provider: "Anthropic",
    tier: 2,
    contextWindow: "1M",
    supportsVision: true,
  },
];

const MODELS_WITH_ORIGIN: ModelOption[] = AVAILABLE_MODELS.map((model) => ({
  ...model,
  origin: resolveModelOrigin(model),
}));

const MODEL_METADATA_BY_ID = new Map(
  MODELS_WITH_ORIGIN.map((model) => [model.id, model]),
);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const fetchOpenRouterJson = async (
  url: string,
  signal: AbortSignal,
): Promise<unknown> => {
  const response = await fetch(url, { signal, cache: "no-store" });
  if (!response.ok) {
    throw new Error(`OpenRouter request failed with status ${response.status}`);
  }
  return response.json();
};

const getLiveTopProgrammingModels = async (
  signal: AbortSignal,
): Promise<ModelOption[]> => {
  const rankings = await fetchOpenRouterJson(
    OPENROUTER_PROGRAMMING_RANKINGS_URL,
    signal,
  );
  if (!isRecord(rankings) || !Array.isArray(rankings.data)) {
    throw new Error("OpenRouter returned an invalid programming rankings response");
  }

  const points = rankings.data.filter(
    (point): point is { x: string; ys: Record<string, unknown> } =>
      isRecord(point) &&
      typeof point.x === "string" &&
      isRecord(point.ys),
  );
  const latestPoint = points.reduce<typeof points[number] | null>(
    (latest, point) => (!latest || point.x > latest.x ? point : latest),
    null,
  );
  if (!latestPoint) {
    throw new Error("OpenRouter returned no programming ranking data");
  }

  const rankedModelIds = Object.entries(latestPoint.ys)
    .filter(
      (entry): entry is [string, number] =>
        entry[0] !== "Others" &&
        typeof entry[1] === "number" &&
        Number.isFinite(entry[1]),
    )
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([modelId]) => modelId);
  if (rankedModelIds.length < 5) {
    throw new Error("OpenRouter returned fewer than five ranked programming models");
  }

  const modelResults = await Promise.all(
    rankedModelIds.map(async (rankedModelId): Promise<ModelOption | null> => {
      try {
        const modelPath = rankedModelId
          .split("/")
          .map((part) => encodeURIComponent(part))
          .join("/");
        const response = await fetchOpenRouterJson(
          `${OPENROUTER_MODEL_ENDPOINTS_URL}/${modelPath}/endpoints`,
          signal,
        );
        if (!isRecord(response) || !isRecord(response.data)) {
          throw new Error(`OpenRouter returned invalid metadata for ${rankedModelId}`);
        }

        const model = response.data;
        const endpoints = Array.isArray(model.endpoints) ? model.endpoints : [];
        const supportsTools = endpoints.some(
          (endpoint) =>
            isRecord(endpoint) &&
            Array.isArray(endpoint.supported_parameters) &&
            endpoint.supported_parameters.includes("tools"),
        );
        if (!supportsTools) {
          throw new Error(`${rankedModelId} no longer supports tool calls`);
        }

        const modelId = typeof model.id === "string" ? model.id : rankedModelId;
        const modelName =
          typeof model.name === "string"
            ? model.name.replace(/^[^:]+:\s*/, "")
            : modelId.split("/").at(-1) ?? modelId;
        const contextLength = endpoints.reduce((largest, endpoint) => {
          if (
            isRecord(endpoint) &&
            typeof endpoint.context_length === "number" &&
            Number.isFinite(endpoint.context_length)
          ) {
            return Math.max(largest, endpoint.context_length);
          }
          return largest;
        }, 0);
        const contextWindow =
          contextLength >= 1_000_000
            ? `${(contextLength / 1_000_000).toFixed(2).replace(/\.?0+$/, "")}M`
            : contextLength > 0
              ? `${Math.round(contextLength / 1_000)}K`
              : "Unknown";
        const architecture = isRecord(model.architecture) ? model.architecture : {};
        const inputModalities = Array.isArray(architecture.input_modalities)
          ? architecture.input_modalities
          : [];

        return {
          id: `openrouter/${modelId}`,
          name: `${modelName} (via OpenRouter)`,
          description: "Top-ranked Python programming model on OpenRouter",
          provider: "OpenRouter",
          origin: "openrouter",
          tier: 3,
          contextWindow,
          supportsVision: inputModalities.includes("image"),
        };
      } catch (error) {
        if (signal.aborted) throw error;
        console.warn(`Skipping OpenRouter programming model ${rankedModelId}:`, error);
        return null;
      }
    }),
  );
  const topToolCapableModels = modelResults
    .filter((model): model is ModelOption => model !== null)
    .slice(0, 5);
  if (topToolCapableModels.length < 5) {
    throw new Error("OpenRouter returned fewer than five tool-capable programming models");
  }
  return topToolCapableModels;
};

export const getAvailableModels = (): AvailableModelOption[] =>
  Array.from(
    new Map(
      [...MODELS_WITH_ORIGIN, ...MODEL_METADATA_BY_ID.values()].map((model) => [
        model.id,
        model,
      ]),
    ).values(),
  ).map((model) => ({
    id: model.id,
    name: model.name,
    provider: model.provider,
    tier: model.tier,
    supportsVision: model.supportsVision,
  }));

export const getModelContextWindow = (modelId: string): string => {
  return MODEL_METADATA_BY_ID.get(modelId)?.contextWindow || "Unknown";
};

export const getModelSupportsVision = (modelId: string): boolean => {
  return MODEL_METADATA_BY_ID.get(modelId)?.supportsVision === true;
};

const ModelSelector = ({
  selectedModel,
  onModelChange,
  compact = false,
  className = "",
}: ModelSelectorProps) => {
  type DropdownPosition = {
    left: number;
    bottom: number;
    width: number;
    maxHeight: number;
  };

  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [liveTopProgrammingModels, setLiveTopProgrammingModels] =
    useState<ModelOption[] | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [dropdownPosition, setDropdownPosition] = useState<DropdownPosition | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const dropdownPanelRef = useRef<HTMLDivElement | null>(null);
  const triggerButtonRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const dropdownScrollRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const shouldAutoScrollRef = useRef(false);
  const selectorIdRef = useRef(
    `model-selector-${Math.random().toString(36).slice(2, 10)}`,
  );
  const dropdownId = `${selectorIdRef.current}-dropdown`;
  const searchHintId = `${selectorIdRef.current}-search-hint`;
  const searchStatusId = `${selectorIdRef.current}-search-status`;
  const shouldRenderDropdownInPortal = process.env.NODE_ENV !== "test";

  const featuredProgrammingModels =
    liveTopProgrammingModels ??
    MODELS_WITH_ORIGIN.filter((model) =>
      TOP_PROGRAMMING_OPENROUTER_IDS.has(model.id),
    );
  const featuredProgrammingIds = useMemo(
    () => new Set(featuredProgrammingModels.map((model) => model.id)),
    [featuredProgrammingModels],
  );
  const availableModels = useMemo(() => {
    const modelsById = new Map<string, ModelOption>();
    [...MODELS_WITH_ORIGIN, ...featuredProgrammingModels].forEach((model) => {
      modelsById.set(model.id, model);
    });
    return Array.from(modelsById.values());
  }, [featuredProgrammingModels]);
  const currentModel =
    availableModels.find((model) => model.id === selectedModel) || availableModels[0];

  const filteredModels = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return availableModels;
    return availableModels.filter((m) =>
      [m.name, m.description, m.provider, m.id]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [availableModels, searchQuery]);

  const anthropicModels = filteredModels.filter((m) => m.provider === "Anthropic");
  const otherModels = filteredModels.filter((m) => m.provider !== "Anthropic");
  const topProgrammingModels = featuredProgrammingModels.filter((model) =>
    filteredModels.some((filteredModel) => filteredModel.id === model.id),
  );
  const remainingOtherModels = otherModels.filter(
    (model) => !featuredProgrammingIds.has(model.id),
  );
  const orderedModels = useMemo(
    () => [...topProgrammingModels, ...remainingOtherModels, ...anthropicModels],
    [topProgrammingModels, remainingOtherModels, anthropicModels],
  );
  const activeModelId =
    activeIndex >= 0 && activeIndex < orderedModels.length
      ? orderedModels[activeIndex]?.id
      : undefined;
  const searchStatusMessage =
    orderedModels.length === 0
      ? searchQuery
        ? `No models match ${searchQuery}.`
        : "No models available."
      : `${orderedModels.length} model${orderedModels.length === 1 ? "" : "s"} available. Use up and down arrow keys to move through results, then press Enter to select.`;
  const updateDropdownPosition = useCallback(() => {
    const trigger = triggerButtonRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const viewportPadding = 12;
    const preferredWidth = compact ? 340 : rect.width;
    const maxAllowedWidth = Math.max(220, window.innerWidth - viewportPadding * 2);
    const width = Math.min(preferredWidth, maxAllowedWidth);
    const left = Math.max(
      viewportPadding,
      Math.min(rect.left, window.innerWidth - width - viewportPadding),
    );
    const bottom = Math.max(viewportPadding, window.innerHeight - rect.top + 10);
    const maxHeight = Math.max(220, Math.min(compact ? 360 : 460, rect.top - viewportPadding));

    setDropdownPosition({ left, bottom, width, maxHeight });
  }, [compact]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target;
      if (
        dropdownRef.current &&
        target instanceof Node &&
        !dropdownRef.current.contains(target) &&
        (!dropdownPanelRef.current || !dropdownPanelRef.current.contains(target))
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Reset the search and focus the input each time the dropdown opens.
  useEffect(() => {
    if (isOpen) {
      setSearchQuery("");
      shouldAutoScrollRef.current = false;
      setActiveIndex(0);
      updateDropdownPosition();
      const id = window.setTimeout(() => {
        searchInputRef.current?.focus();
        if (dropdownScrollRef.current) {
          dropdownScrollRef.current.scrollTop = 0;
        }
      }, 0);
      return () => window.clearTimeout(id);
    }
  }, [isOpen, updateDropdownPosition]);

  useEffect(() => {
    if (!isOpen) return;

    const controller = new AbortController();
    getLiveTopProgrammingModels(controller.signal)
      .then((models) => {
        if (controller.signal.aborted) return;
        models.forEach((model) => MODEL_METADATA_BY_ID.set(model.id, model));
        setLiveTopProgrammingModels(models);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.warn("Failed to refresh OpenRouter programming rankings:", error);
        }
      });

    return () => controller.abort();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleViewportUpdate = () => updateDropdownPosition();
    window.addEventListener("resize", handleViewportUpdate);
    window.addEventListener("scroll", handleViewportUpdate, true);

    return () => {
      window.removeEventListener("resize", handleViewportUpdate);
      window.removeEventListener("scroll", handleViewportUpdate, true);
    };
  }, [isOpen, updateDropdownPosition]);

  useEffect(() => {
    if (!isOpen) {
      setActiveIndex(-1);
      return;
    }

    if (orderedModels.length === 0) {
      setActiveIndex(-1);
      return;
    }

    setActiveIndex((current) => {
      if (current >= 0 && current < orderedModels.length) {
        return current;
      }

      return 0;
    });
  }, [isOpen, orderedModels]);

  useEffect(() => {
    if (!isOpen || !activeModelId) return;
    if (!shouldAutoScrollRef.current) return;

    shouldAutoScrollRef.current = false;
    optionRefs.current[activeModelId]?.scrollIntoView({ block: "nearest" });
  }, [activeModelId, isOpen]);

  const closeDropdown = (restoreFocus = false) => {
    setIsOpen(false);
    if (restoreFocus) {
      window.setTimeout(() => triggerButtonRef.current?.focus(), 0);
    }
  };

  const handleModelSelect = (modelId: string) => {
    onModelChange(modelId);
    closeDropdown(true);
  };

  const moveActiveIndex = (direction: 1 | -1) => {
    if (orderedModels.length === 0) return;

    shouldAutoScrollRef.current = true;
    setActiveIndex((current) => {
      if (current < 0) {
        return direction > 0 ? 0 : orderedModels.length - 1;
      }

      return (current + direction + orderedModels.length) % orderedModels.length;
    });
  };

  const renderModelOption = (model: ModelOption) => {
    const isSelected = model.id === selectedModel;
    const isActive = model.id === activeModelId;
    const optionId = `model-selector-option-${model.id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
    const descriptionId = `${optionId}-description`;
    const metaId = `${optionId}-meta`;
    const modelOrigin = resolveModelOrigin(model);
    const originLabel = ORIGIN_LABELS[modelOrigin];
    const tierLabel = model.tier >= 3 ? "high capability" : model.tier === 2 ? "balanced" : "fast";
    const visionLabel = model.supportsVision ? ", supports image input" : "";

    return (
      <button
        type="button"
        key={model.id}
        ref={(node) => {
          optionRefs.current[model.id] = node;
        }}
        id={optionId}
        className={`model-selector-option ${isSelected ? "selected" : ""} ${
          isActive ? "active" : ""
        }`.trim()}
        onMouseEnter={() => {
          shouldAutoScrollRef.current = false;
          setActiveIndex(orderedModels.findIndex((entry) => entry.id === model.id));
        }}
        onClick={() => handleModelSelect(model.id)}
        tabIndex={-1}
        aria-describedby={`${descriptionId} ${metaId}`}
        aria-label={`${model.name}, ${model.provider}, ${originLabel}, ${tierLabel}, ${model.contextWindow} context${visionLabel}${isSelected ? ", selected" : ""}`}
      >
        <div className="model-option-header">
          <div className="model-option-name-with-stars">
            <span className="model-option-name">{model.name}</span>
            {model.supportsVision && (
              <span className="model-option-vision-badge" title="Supports image input" aria-hidden="true">
                <ImageIcon width={12} height={12} />
              </span>
            )}
            {model.tier && (
              <div className="model-option-stars" aria-hidden="true">
                {[...Array(model.tier)].map((_, i) => (
                  <Star key={i} size={12} filled={true} />
                ))}
              </div>
            )}
          </div>
          {isSelected && (
            <svg
              className="model-option-check"
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              focusable="false"
            >
              <path
                d="M13.5 4L6 11.5L2.5 8"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </div>
        <span className="model-option-description" id={descriptionId}>{model.description}</span>
        <div className="model-option-meta-row" id={metaId}>
          <span className="model-option-provider">{model.provider}</span>
          {modelOrigin === "openrouter" && (
            <span className="model-option-origin">{originLabel}</span>
          )}
          <span className="model-option-context-window">{model.contextWindow}</span>
        </div>
      </button>
    );
  };

  return (
    <div
      className={`model-selector ${
        compact ? "compact" : ""
      } ${isOpen ? "open" : ""} ${className}`.trim()}
      ref={dropdownRef}
    >
      <button
        type="button"
        ref={triggerButtonRef}
        className={`model-selector-button ${compact ? "compact" : ""}`.trim()}
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-controls={isOpen ? dropdownId : undefined}
        aria-label={`Select AI model. Current model: ${currentModel.name}`}
      >
        <div
          className={`model-selector-current ${
            compact ? "compact" : ""
          }`.trim()}
        >
          <span className="model-selector-name">{currentModel.name}</span>
          {compact && currentModel.tier != null && (
            <span className="model-selector-tier">
              {currentModel.tier >= 3 ? "High" : currentModel.tier === 2 ? "Medium" : "Fast"}
            </span>
          )}
          {compact && (
            <span className="model-selector-context-window">{currentModel.contextWindow}</span>
          )}
          <svg
            className={`model-selector-chevron ${isOpen ? "open" : ""}`}
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            focusable="false"
          >
            <path
              d="M4 6L8 10L12 6"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </button>

      {isOpen && dropdownPosition
        ? (() => {
            const dropdown = (
              <div
                className={`model-selector-dropdown ${
                  shouldRenderDropdownInPortal ? "model-selector-dropdown--portal" : ""
                }`.trim()}
                id={dropdownId}
                role="dialog"
                aria-label="Model selection"
                aria-modal="false"
                ref={dropdownPanelRef}
                style={{
                  left: `${dropdownPosition.left}px`,
                  bottom: `${dropdownPosition.bottom}px`,
                  width: `${dropdownPosition.width}px`,
                  maxHeight: `${dropdownPosition.maxHeight}px`,
                }}
              >
          <div className="model-selector-search">
            <svg
              className="model-selector-search-icon"
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              focusable="false"
            >
              <path
                d="M7 12A5 5 0 107 2a5 5 0 000 10zM13.5 13.5L10.5 10.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <input
              ref={searchInputRef}
              type="search"
              className="model-selector-search-input"
              placeholder="Search models..."
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  moveActiveIndex(1);
                  return;
                }

                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  moveActiveIndex(-1);
                  return;
                }

                if (e.key === "Home") {
                  e.preventDefault();
                  if (orderedModels.length > 0) {
                    shouldAutoScrollRef.current = true;
                    setActiveIndex(0);
                  }
                  return;
                }

                if (e.key === "End") {
                  e.preventDefault();
                  if (orderedModels.length > 0) {
                    shouldAutoScrollRef.current = true;
                    setActiveIndex(orderedModels.length - 1);
                  }
                  return;
                }

                if (e.key === "Enter") {
                  e.preventDefault();
                  if (activeModelId) {
                    handleModelSelect(activeModelId);
                  }
                  return;
                }

                if (e.key === "Escape") {
                  if (searchQuery) {
                    setSearchQuery("");
                  } else {
                    closeDropdown(true);
                  }
                }
              }}
              aria-label="Search models"
              aria-describedby={`${searchHintId} ${searchStatusId}`}
            />
          </div>

          <div className="model-selector-dropdown-meta" aria-hidden="true">
            <span>{orderedModels.length} results</span>
          </div>

          <p className="model-selector-sr-only" id={searchHintId}>
            Filter the available models. Use the up and down arrow keys to move through results and press Enter to select the highlighted model.
          </p>
          <p className="model-selector-sr-only" id={searchStatusId} aria-live="polite">
            {searchStatusMessage}
          </p>

          <div className="model-selector-dropdown-scroll" ref={dropdownScrollRef}>
            {otherModels.length === 0 && anthropicModels.length === 0 && (
              <div className="model-selector-empty" role="status" aria-live="polite">
                No models match "{searchQuery}"
              </div>
            )}

            {topProgrammingModels.length > 0 && (
              <div className="model-option-provider" role="heading" aria-level={2}>
                Top Programming (OpenRouter)
              </div>
            )}
            {topProgrammingModels.map(renderModelOption)}

            {remainingOtherModels.length > 0 && (
              <div className="model-option-provider" role="heading" aria-level={2}>
                Other Models
              </div>
            )}
            {remainingOtherModels.map(renderModelOption)}

            {anthropicModels.length > 0 && (
              <div className="model-option-provider" role="heading" aria-level={2}>
                Anthropic Models
              </div>
            )}
            {anthropicModels.map(renderModelOption)}
          </div>
        </div>
            );

            if (!shouldRenderDropdownInPortal) {
              return dropdown;
            }

            return createPortal(dropdown, document.body);
          })()
        : null}
    </div>
  );
};

export default ModelSelector;
