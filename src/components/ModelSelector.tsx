import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import Star from "./icons/Star";
import "../styles/ModelSelector.css";

type ModelOption = {
  id: string;
  name: string;
  description: string;
  provider: string;
  origin?: "openrouter" | "direct";
  tier: number;
  contextWindow: string;
};

export type AvailableModelOption = {
  id: string;
  name: string;
  provider: string;
  tier: number;
};

type ModelSelectorProps = {
  selectedModel: string;
  onModelChange: (modelId: string) => void;
  compact?: boolean;
  className?: string;
};

const LEGACY_MODEL_ID_ALIASES: Record<string, string> = {
  "openrouter/openai/gpt-latest": "openrouter/openrouter/free",
  "claude-haiku-4.5": "claude-haiku-4-5",
  "claude-haiku-4-5-20251001": "claude-haiku-4-5",
  "claude-sonnet-4": "claude-sonnet-4-6",
  "claude-sonnet-4.5": "claude-sonnet-4-6",
  "claude-sonnet-4.6": "claude-sonnet-4-6",
  "claude-opus-4": "claude-opus-4-8",
  "claude-opus-4.1": "claude-opus-4-8",
  "claude-opus-4.5": "claude-opus-4-8",
  "claude-opus-4.6": "claude-opus-4-8",
  "claude-opus-4.7": "claude-opus-4-8",
  "claude-opus-4.8": "claude-opus-4-8",
  "claude-3-5-haiku-latest": "claude-haiku-4-5",
  "claude-3-5-sonnet-latest": "claude-sonnet-4-6",
  "claude-3-opus-latest": "claude-opus-4-8",
  "claude-3-5-haiku-20241022": "claude-haiku-4-5",
  "claude-3-5-sonnet-20241022": "claude-sonnet-4-6",
  "claude-3-opus-20240229": "claude-opus-4-8",
};

const resolveModelId = (modelId: string): string =>
  LEGACY_MODEL_ID_ALIASES[modelId] || modelId;

const TOP_PROGRAMMING_OPENROUTER_IDS = new Set<string>([
  "openrouter/xiaomi/mimo-v2.5",
  "openrouter/minimax/minimax-m3",
  "openrouter/deepseek/deepseek-v4-flash",
  "openrouter/moonshotai/kimi-k3",
]);

const resolveModelOrigin = (model: ModelOption): "openrouter" | "direct" => {
  if (model.origin) return model.origin;
  return model.id.startsWith("openrouter/") ? "openrouter" : "direct";
};

const ORIGIN_LABELS: Record<"openrouter" | "direct", string> = {
  openrouter: "via OpenRouter",
  direct: "direct",
};

const AVAILABLE_MODELS: ModelOption[] = [
  // OpenRouter (unified gateway — any model slug works with an `openrouter/` prefix)
  {
    id: "openrouter/anthropic/claude-sonnet-latest",
    name: "Claude Sonnet (via OpenRouter)",
    description: "Latest Anthropic Sonnet routed through OpenRouter",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "1M",
  },
  {
    id: "openrouter/google/gemini-2.5-pro",
    name: "Gemini 2.5 Pro (via OpenRouter)",
    description: "Google Gemini 2.5 Pro routed through OpenRouter",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "1M",
  },
  {
    id: "openrouter/deepseek/deepseek-chat",
    name: "DeepSeek Chat (via OpenRouter)",
    description: "Cost-effective DeepSeek model routed through OpenRouter",
    provider: "OpenRouter",
    tier: 2,
    contextWindow: "164K",
  },
  {
    id: "openrouter/xiaomi/mimo-v2.5",
    name: "MiMo-V2.5 (via OpenRouter)",
    description: "Top-ranked programming model on OpenRouter",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "128K",
  },
  {
    id: "openrouter/minimax/minimax-m3",
    name: "MiniMax M3 (via OpenRouter)",
    description: "High-performing programming model on OpenRouter",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "128K",
  },
  {
    id: "openrouter/deepseek/deepseek-v4-flash",
    name: "DeepSeek V4 Flash (via OpenRouter)",
    description: "Fast top-tier coding model from OpenRouter programming rankings",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "128K",
  },
  {
    id: "openrouter/openai/gpt-5.5",
    name: "GPT-5.5 (via OpenRouter)",
    description: "OpenAI GPT-5.5 routed through OpenRouter",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "1M",
  },
  {
    id: "openrouter/openai/gpt-5.5-pro",
    name: "GPT-5.5 Pro (via OpenRouter)",
    description: "OpenAI GPT-5.5 Pro routed through OpenRouter",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "1M",
  },
  {
    id: "openrouter/openai/gpt-5.3-codex",
    name: "GPT-5.3-Codex (via OpenRouter)",
    description: "OpenAI GPT-5.3-Codex routed through OpenRouter",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "400K",
  },
  {
    id: "openrouter/anthropic/claude-haiku-4.5",
    name: "Claude Haiku 4.5 (via OpenRouter)",
    description: "Anthropic Claude Haiku 4.5 routed through OpenRouter",
    provider: "OpenRouter",
    tier: 2,
    contextWindow: "200K",
  },
  {
    id: "openrouter/anthropic/claude-opus-4.1",
    name: "Claude Opus 4.1 (via OpenRouter)",
    description: "Anthropic Claude Opus 4.1 routed through OpenRouter",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "1M",
  },
  {
    id: "openrouter/anthropic/claude-fable-5",
    name: "Claude Fable 5 (via OpenRouter)",
    description: "Anthropic Claude Fable 5 routed through OpenRouter",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "1M",
  },
  {
    id: "openrouter/moonshotai/kimi-k2.5",
    name: "Kimi K2.5 (via OpenRouter)",
    description: "Moonshot AI Kimi K2.5 routed through OpenRouter",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "256K",
  },
  {
    id: "openrouter/moonshotai/kimi-k3",
    name: "Kimi K3 (via OpenRouter)",
    description: "Moonshot AI Kimi K3 routed through OpenRouter",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "256K",
  },
  {
    id: "openrouter/google/gemini-2.5-flash",
    name: "Gemini 2.5 Flash (via OpenRouter)",
    description: "Google Gemini 2.5 Flash routed through OpenRouter",
    provider: "OpenRouter",
    tier: 2,
    contextWindow: "1M",
  },
  {
    id: "openrouter/z-ai/glm-5.2",
    name: "GLM 5.2 (via OpenRouter)",
    description: "Z.AI GLM 5.2 routed through OpenRouter",
    provider: "OpenRouter",
    tier: 3,
    contextWindow: "128K",
  },
  {
    id: "openrouter/openrouter/free",
    name: "OpenRouter Free Router",
    description: "Automatic free-tier model routing via OpenRouter",
    provider: "OpenRouter",
    tier: 1,
    contextWindow: "Varies",
  },
  {
    id: "openrouter/openai/gpt-oss-20b:free",
    name: "GPT-OSS 20B (Free via OpenRouter)",
    description: "OpenAI GPT-OSS 20B free-tier route",
    provider: "OpenRouter",
    tier: 1,
    contextWindow: "128K",
  },
  {
    id: "openrouter/openai/gpt-oss-120b:free",
    name: "GPT-OSS 120B (Free via OpenRouter)",
    description: "OpenAI GPT-OSS 120B free-tier route",
    provider: "OpenRouter",
    tier: 1,
    contextWindow: "128K",
  },
  {
    id: "openrouter/z-ai/glm-4.5-air:free",
    name: "GLM-4.5 Air (Free via OpenRouter)",
    description: "Z.AI GLM-4.5 Air free-tier route",
    provider: "OpenRouter",
    tier: 1,
    contextWindow: "128K",
  },
  {
    id: "openrouter/poolside/laguna-xs.2:free",
    name: "Laguna XS 2 (Free via OpenRouter)",
    description: "Poolside Laguna XS 2 free-tier route",
    provider: "OpenRouter",
    tier: 1,
    contextWindow: "64K",
  },
  // Other Models (non-Anthropic)
  {
    id: "gemini-2.5-pro",
    name: "Gemini 2.5 Pro",
    description: "Advanced reasoning model with strong coding performance",
    provider: "Google",
    tier: 3,
    contextWindow: "173K",
  },
  {
    id: "gemini-3-flash-preview",
    name: "Gemini 3 Flash (Preview)",
    description: "Fast preview Gemini model for quick responses",
    provider: "Google",
    tier: 2,
    contextWindow: "173K",
  },
  {
    id: "gemini-3.1-pro-preview",
    name: "Gemini 3.1 Pro (Preview)",
    description: "Preview pro-tier Gemini model with larger context",
    provider: "Google",
    tier: 3,
    contextWindow: "1M",
  },
  {
    id: "gemini-3.5-flash",
    name: "Gemini 3.5 Flash",
    description: "High-speed Gemini model for everyday coding tasks",
    provider: "Google",
    tier: 2,
    contextWindow: "1M",
  },
  {
    id: "gpt-5-mini",
    name: "GPT-5 mini",
    description: "Compact GPT-5 model optimized for speed",
    provider: "OpenAI",
    tier: 2,
    contextWindow: "192K",
  },
  {
    id: "gpt-5.2",
    name: "GPT-5.2",
    description: "Balanced GPT-5.2 model for general tasks",
    provider: "OpenAI",
    tier: 3,
    contextWindow: "192K",
  },
  {
    id: "gpt-5.2-codex",
    name: "GPT-5.2-Codex",
    description: "Code-specialized GPT-5.2 Codex model",
    provider: "OpenAI",
    tier: 3,
    contextWindow: "400K",
  },
  {
    id: "gpt-5.3-codex",
    name: "GPT-5.3-Codex",
    description: "Advanced coding-focused GPT-5.3 Codex model",
    provider: "OpenAI",
    tier: 3,
    contextWindow: "400K",
  },
  {
    id: "gpt-5.4",
    name: "GPT-5.4",
    description: "Latest high-capability GPT-5 generation",
    provider: "OpenAI",
    tier: 3,
    contextWindow: "1M",
  },
  {
    id: "gpt-5.4-mini",
    name: "GPT-5.4 mini",
    description: "Smaller GPT-5.4 variant for low-latency usage",
    provider: "OpenAI",
    tier: 2,
    contextWindow: "400K",
  },
  {
    id: "raptor-mini-preview",
    name: "Raptor mini (Preview)",
    description: "Preview compact model for lightweight workflows",
    provider: "Raptor",
    tier: 2,
    contextWindow: "264K",
  },
  {
    id: "claude-haiku-4.5-other",
    name: "Claude Haiku 4.5",
    description: "Third-party hosted Claude Haiku model",
    provider: "Other",
    tier: 2,
    contextWindow: "160K",
  },
  {
    id: "claude-sonnet-4.5-other",
    name: "Claude Sonnet 4.5",
    description: "Third-party hosted Claude Sonnet 4.5 model",
    provider: "Other",
    tier: 3,
    contextWindow: "160K",
  },
  {
    id: "claude-sonnet-4.6-other",
    name: "Claude Sonnet 4.6",
    description: "Third-party hosted Claude Sonnet 4.6 model",
    provider: "Other",
    tier: 3,
    contextWindow: "1M",
  },

  // HuggingFace Router
  {
    id: "huggingface/moonshotai/Kimi-K2.7-Code:fastest",
    name: "Kimi K2.7 Code (via HuggingFace)",
    description: "Moonshot AI Kimi K2.7 code model via HuggingFace router",
    provider: "HuggingFace",
    tier: 3,
    contextWindow: "128K",
  },
  {
    id: "huggingface/meta-llama/Llama-4-Maverick-17B-128E-Instruct:fastest",
    name: "Llama 4 Maverick (via HuggingFace)",
    description: "Meta Llama 4 Maverick instruct model via HuggingFace router",
    provider: "HuggingFace",
    tier: 3,
    contextWindow: "1M",
  },
  {
    id: "huggingface/Qwen/Qwen3-235B-A22B:fastest",
    name: "Qwen3 235B (via HuggingFace)",
    description: "Qwen3 235B MoE model via HuggingFace router",
    provider: "HuggingFace",
    tier: 3,
    contextWindow: "128K",
  },
  {
    id: "huggingface/deepseek-ai/DeepSeek-V3-0324:fastest",
    name: "DeepSeek V3 (via HuggingFace)",
    description: "DeepSeek V3 model via HuggingFace router",
    provider: "HuggingFace",
    tier: 2,
    contextWindow: "128K",
  },
  {
    id: "huggingface/mistralai/Mistral-Small-3.2-24B-Instruct-2506:fastest",
    name: "Mistral Small 3.2 (via HuggingFace)",
    description: "Mistral Small 3.2 24B instruct model via HuggingFace router",
    provider: "HuggingFace",
    tier: 2,
    contextWindow: "128K",
  },

  // Anthropic Models
  {
    id: "claude-haiku-4-5",
    name: "Claude Haiku 4.5",
    description: "Fast Anthropic model for concise coding assistance",
    provider: "Anthropic",
    tier: 2,
    contextWindow: "200K",
  },
  {
    id: "claude-opus-4-8",
    name: "Claude Opus 4.8",
    description: "Anthropic high-end model for complex implementation tasks",
    provider: "Anthropic",
    tier: 3,
    contextWindow: "1M",
  },
  {
    id: "claude-fable-5",
    name: "Claude Fable 5",
    description: "Anthropic reasoning model tuned for advanced coding workflows",
    provider: "Anthropic",
    tier: 3,
    contextWindow: "1M",
  },
  {
    id: "claude-sonnet-4-6",
    name: "Claude Sonnet 4.6",
    description: "Strong performance for coding and planning tasks",
    provider: "Anthropic",
    tier: 2,
    contextWindow: "1M",
  },
];

const MODELS_WITH_ORIGIN: ModelOption[] = AVAILABLE_MODELS.map((model) => ({
  ...model,
  origin: resolveModelOrigin(model),
}));

export const getAvailableModels = (): AvailableModelOption[] =>
  MODELS_WITH_ORIGIN.map((model) => ({
    id: model.id,
    name: model.name,
    provider: model.provider,
    tier: model.tier,
  }));

export const getModelContextWindow = (modelId: string): string => {
  const resolvedModelId = resolveModelId(modelId);
  return MODELS_WITH_ORIGIN.find((m) => m.id === resolvedModelId)?.contextWindow || "Unknown";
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

  const resolvedSelectedModel = resolveModelId(selectedModel);
  const currentModel =
    MODELS_WITH_ORIGIN.find((m) => m.id === resolvedSelectedModel) || MODELS_WITH_ORIGIN[0];

  const filteredModels = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return MODELS_WITH_ORIGIN;
    return MODELS_WITH_ORIGIN.filter((m) =>
      [m.name, m.description, m.provider, m.id]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [searchQuery]);

  const anthropicModels = filteredModels.filter((m) => m.provider === "Anthropic");
  const otherModels = filteredModels.filter((m) => m.provider !== "Anthropic");
  const topProgrammingModels = otherModels.filter((m) =>
    TOP_PROGRAMMING_OPENROUTER_IDS.has(m.id),
  );
  const remainingOtherModels = otherModels.filter(
    (m) => !TOP_PROGRAMMING_OPENROUTER_IDS.has(m.id),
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
    const isSelected = model.id === resolvedSelectedModel;
    const isActive = model.id === activeModelId;
    const optionId = `model-selector-option-${model.id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
    const descriptionId = `${optionId}-description`;
    const metaId = `${optionId}-meta`;
    const modelOrigin = resolveModelOrigin(model);
    const originLabel = ORIGIN_LABELS[modelOrigin];
    const tierLabel = model.tier >= 3 ? "high capability" : model.tier === 2 ? "balanced" : "fast";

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
        aria-label={`${model.name}, ${model.provider}, ${originLabel}, ${tierLabel}, ${model.contextWindow} context${isSelected ? ", selected" : ""}`}
      >
        <div className="model-option-header">
          <div className="model-option-name-with-stars">
            <span className="model-option-name">{model.name}</span>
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
