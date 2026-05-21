import React, { useState, useRef, useEffect } from "react";
import Star from "./icons/Star";
import "../styles/ModelSelector.css";

type ModelOption = {
  id: string;
  name: string;
  description: string;
  provider: string;
  tier: number;
};

type ModelSelectorProps = {
  selectedModel: string;
  onModelChange: (modelId: string) => void;
  compact?: boolean;
  className?: string;
};

const AVAILABLE_MODELS: ModelOption[] = [
  // Local USB / Ollama Models
  {
    id: "ollama/qwen2.5-coder:7b",
    name: "Qwen2.5-Coder 7B (Local)",
    description: "USB-local Ollama coding model",
    provider: "Local USB",
    tier: 2,
  },
  {
    id: "ollama/deepseek-coder:6.7b",
    name: "DeepSeek-Coder 6.7B (Local)",
    description: "USB-local Ollama debugging and coding model",
    provider: "Local USB",
    tier: 2,
  },
  {
    id: "ollama/codegemma:7b",
    name: "CodeGemma 7B (Local)",
    description: "USB-local Ollama code completion model",
    provider: "Local USB",
    tier: 2,
  },
  {
    id: "ollama/phi3:mini",
    name: "Phi-3 Mini (Local)",
    description: "USB-local lightweight coding model",
    provider: "Local USB",
    tier: 1,
  },

  // OpenAI Models
  {
    id: "gpt-4o",
    name: "GPT-4o",
    description: "Most capable OpenAI model with multimodal support",
    provider: "OpenAI",
    tier: 3,
  },
  {
    id: "gpt-4o-mini",
    name: "GPT-4o Mini",
    description: "Affordable and intelligent small model",
    provider: "OpenAI",
    tier: 2,
  },
  {
    id: "gpt-4-turbo",
    name: "GPT-4 Turbo",
    description: "Faster GPT-4 with improved performance",
    provider: "OpenAI",
    tier: 3,
  },
  {
    id: "gpt-4",
    name: "GPT-4",
    description: "Advanced reasoning and complex tasks",
    provider: "OpenAI",
    tier: 3,
  },
  {
    id: "gpt-3.5-turbo",
    name: "GPT-3.5 Turbo",
    description: "Fast and efficient for most tasks",
    provider: "OpenAI",
    tier: 1,
  },
  {
    id: "o1-preview",
    name: "o1 Preview",
    description: "OpenAI's reasoning model (preview)",
    provider: "OpenAI",
    tier: 3,
  },
  {
    id: "o1-mini",
    name: "o1 Mini",
    description: "Faster reasoning model",
    provider: "OpenAI",
    tier: 2,
  },
  // Anthropic Claude Models
  {
    id: "claude-opus-4.5",
    name: "Claude Opus 4.5",
    description: "Most advanced model for complex coding tasks",
    provider: "Anthropic",
    tier: 3,
  },
  {
    id: "claude-sonnet-4.5",
    name: "Claude Sonnet 4.5",
    description: "Powerful model for advanced coding and refactoring",
    provider: "Anthropic",
    tier: 3,
  },
  {
    id: "claude-sonnet-4",
    name: "Claude Sonnet 4",
    description: "Strong performance for coding tasks",
    provider: "Anthropic",
    tier: 3,
  },
  {
    id: "claude-opus-4.1",
    name: "Claude Opus 4.1",
    description: "Excellent for code review and architecture",
    provider: "Anthropic",
    tier: 3,
  },
  {
    id: "claude-opus-4",
    name: "Claude Opus 4",
    description: "High-quality code generation and analysis",
    provider: "Anthropic",
    tier: 3,
  },
  {
    id: "claude-haiku-4",
    name: "Claude Haiku 4",
    description: "Fast model for quick coding tasks",
    provider: "Anthropic",
    tier: 2,
  },
  {
    id: "claude-sonnet-3.7",
    name: "Claude Sonnet 3.7",
    description: "Improved version for balanced coding tasks",
    provider: "Anthropic",
    tier: 2,
  },
  {
    id: "claude-3-5-sonnet-20241022",
    name: "Claude 3.5 Sonnet",
    description: "Best for complex coding tasks and refactoring",
    provider: "Anthropic",
    tier: 3,
  },
  {
    id: "claude-3-5-haiku-20241022",
    name: "Claude 3.5 Haiku",
    description: "Fast for quick code edits and debugging",
    provider: "Anthropic",
    tier: 2,
  },
  {
    id: "claude-3-opus-20240229",
    name: "Claude 3 Opus",
    description: "Excellent for code review and architecture",
    provider: "Anthropic",
    tier: 3,
  },
  {
    id: "claude-3-sonnet-20240229",
    name: "Claude 3 Sonnet",
    description: "Good balance for general coding tasks",
    provider: "Anthropic",
    tier: 2,
  },
  {
    id: "claude-3-haiku-20240307",
    name: "Claude 3 Haiku",
    description: "Fastest for simple code generation",
    provider: "Anthropic",
    tier: 1,
  },
  // Google Gemini Models
  {
    id: "gemini-2.0-flash-exp",
    name: "Gemini 2.0 Flash (Exp)",
    description: "Google's latest experimental multimodal model",
    provider: "Google",
    tier: 3,
  },
  {
    id: "gemini-1.5-pro",
    name: "Gemini 1.5 Pro",
    description: "Advanced reasoning with 2M token context",
    provider: "Google",
    tier: 3,
  },
  {
    id: "gemini-1.5-flash",
    name: "Gemini 1.5 Flash",
    description: "Fast and efficient multimodal model",
    provider: "Google",
    tier: 2,
  },
  {
    id: "gemini-pro",
    name: "Gemini Pro",
    description: "Google's general-purpose model",
    provider: "Google",
    tier: 2,
  },
];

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
          {AVAILABLE_MODELS.map((model) => (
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
              <span className="model-option-provider">{model.provider}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default ModelSelector;
