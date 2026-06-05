import React, { useState, useRef, useEffect } from "react";
import Star from "./icons/Star";
import "../styles/ModelSelector.css";

type ModelOption = {
  id: string;
  name: string;
  description: string;
  provider: string;
  tier: number;
  contextWindow: string;
};

type ModelSelectorProps = {
  selectedModel: string;
  onModelChange: (modelId: string) => void;
  compact?: boolean;
  className?: string;
};

const AVAILABLE_MODELS: ModelOption[] = [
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

  // Anthropic Models
  {
    id: "claude-haiku-4.5",
    name: "Claude Haiku 4.5",
    description: "Fast Anthropic model for concise coding assistance",
    provider: "Anthropic",
    tier: 2,
    contextWindow: "179K",
  },
  {
    id: "claude-opus-4",
    name: "Claude Opus 4",
    description: "Anthropic high-end model for complex implementation tasks",
    provider: "Anthropic",
    tier: 3,
    contextWindow: "128K",
  },
  {
    id: "claude-opus-4.1",
    name: "Claude Opus 4.1",
    description: "Improved Opus model for architecture and reasoning",
    provider: "Anthropic",
    tier: 3,
    contextWindow: "116K",
  },
  {
    id: "claude-opus-4.5",
    name: "Claude Opus 4.5",
    description: "Most advanced model for complex coding tasks",
    provider: "Anthropic",
    tier: 3,
    contextWindow: "179K",
  },
  {
    id: "claude-opus-4.6",
    name: "Claude Opus 4.6",
    description: "Enhanced Opus model for demanding code generation",
    provider: "Anthropic",
    tier: 3,
    contextWindow: "1M",
  },
  {
    id: "claude-opus-4.7",
    name: "Claude Opus 4.7",
    description: "Updated Opus model focused on reliability",
    provider: "Anthropic",
    tier: 3,
    contextWindow: "1M",
  },
  {
    id: "claude-opus-4.8",
    name: "Claude Opus 4.8",
    description: "Latest Opus variant for high-complexity tasks",
    provider: "Anthropic",
    tier: 3,
    contextWindow: "116K",
  },
  {
    id: "claude-sonnet-4",
    name: "Claude Sonnet 4",
    description: "Strong performance for coding and planning tasks",
    provider: "Anthropic",
    tier: 2,
    contextWindow: "128K",
  },
  {
    id: "claude-sonnet-4.5",
    name: "Claude Sonnet 4.5",
    description: "Powerful Anthropic model for advanced coding",
    provider: "Anthropic",
    tier: 3,
    contextWindow: "179K",
  },
  {
    id: "claude-sonnet-4.6",
    name: "Claude Sonnet 4.6",
    description: "Latest Sonnet model balancing quality and latency",
    provider: "Anthropic",
    tier: 2,
    contextWindow: "1M",
  },
];

export const getModelContextWindow = (modelId: string): string => {
  return AVAILABLE_MODELS.find((m) => m.id === modelId)?.contextWindow || "Unknown";
};

const ModelSelector = ({
  selectedModel,
  onModelChange,
  compact = false,
  className = "",
}: ModelSelectorProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const currentModel =
    AVAILABLE_MODELS.find((m) => m.id === selectedModel) || AVAILABLE_MODELS[0];
  const anthropicModels = AVAILABLE_MODELS.filter((m) => m.provider === "Anthropic");
  const otherModels = AVAILABLE_MODELS.filter((m) => m.provider !== "Anthropic");

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target;
      if (
        dropdownRef.current &&
        target instanceof Node &&
        !dropdownRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleModelSelect = (modelId: string) => {
    onModelChange(modelId);
    setIsOpen(false);
  };

  return (
    <div
      className={`model-selector ${
        compact ? "compact" : ""
      } ${className}`.trim()}
      ref={dropdownRef}
    >
      <button
        className={`model-selector-button ${compact ? "compact" : ""}`.trim()}
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
      >
        <div
          className={`model-selector-current ${
            compact ? "compact" : ""
          }`.trim()}
        >
          <span className="model-selector-name">{currentModel.name}</span>
          {compact && currentModel.tier != null && (
            <span className="model-selector-tier">
              {" · "}
              {currentModel.tier >= 3 ? "High" : currentModel.tier === 2 ? "Medium" : "Fast"}
            </span>
          )}
          <svg
            className={`model-selector-chevron ${isOpen ? "open" : ""}`}
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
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

      {isOpen && (
        <div className="model-selector-dropdown">
          <div className="model-option-provider">Other Models</div>
          {otherModels.map((model) => (
            <button
              key={model.id}
              className={`model-selector-option ${
                model.id === selectedModel ? "selected" : ""
              }`}
              onClick={() => handleModelSelect(model.id)}
            >
              <div className="model-option-header">
                <div className="model-option-name-with-stars">
                  <span className="model-option-name">{model.name}</span>
                  {model.tier && (
                    <div className="model-option-stars">
                      {[...Array(model.tier)].map((_, i) => (
                        <Star key={i} size={12} filled={true} />
                      ))}
                    </div>
                  )}
                </div>
                {model.id === selectedModel && (
                  <svg
                    className="model-option-check"
                    width="16"
                    height="16"
                    viewBox="0 0 16 16"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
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
              <span className="model-option-description">
                {model.description}
              </span>
              <div className="model-option-meta-row">
                <span className="model-option-provider">{model.provider}</span>
                <span className="model-option-context-window">{model.contextWindow}</span>
              </div>
            </button>
          ))}

          <div className="model-option-provider">Anthropic Models</div>
          {anthropicModels.map((model) => (
            <button
              key={model.id}
              className={`model-selector-option ${
                model.id === selectedModel ? "selected" : ""
              }`}
              onClick={() => handleModelSelect(model.id)}
            >
              <div className="model-option-header">
                <div className="model-option-name-with-stars">
                  <span className="model-option-name">{model.name}</span>
                  {model.tier && (
                    <div className="model-option-stars">
                      {[...Array(model.tier)].map((_, i) => (
                        <Star key={i} size={12} filled={true} />
                      ))}
                    </div>
                  )}
                </div>
                {model.id === selectedModel && (
                  <svg
                    className="model-option-check"
                    width="16"
                    height="16"
                    viewBox="0 0 16 16"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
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
              <span className="model-option-description">
                {model.description}
              </span>
              <div className="model-option-meta-row">
                <span className="model-option-provider">{model.provider}</span>
                <span className="model-option-context-window">{model.contextWindow}</span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default ModelSelector;
