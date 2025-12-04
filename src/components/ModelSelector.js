import React, { useState, useRef, useEffect } from "react";
import "../styles/ModelSelector.css";

const AVAILABLE_MODELS = [
  // OpenAI Models
  {
    id: "gpt-4o",
    name: "GPT-4o",
    description: "Most capable OpenAI model with multimodal support",
    provider: "OpenAI",
  },
  {
    id: "gpt-4o-mini",
    name: "GPT-4o Mini",
    description: "Affordable and intelligent small model",
    provider: "OpenAI",
  },
  {
    id: "gpt-4-turbo",
    name: "GPT-4 Turbo",
    description: "Faster GPT-4 with improved performance",
    provider: "OpenAI",
  },
  {
    id: "gpt-4",
    name: "GPT-4",
    description: "Advanced reasoning and complex tasks",
    provider: "OpenAI",
  },
  {
    id: "gpt-3.5-turbo",
    name: "GPT-3.5 Turbo",
    description: "Fast and efficient for most tasks",
    provider: "OpenAI",
  },
  {
    id: "o1-preview",
    name: "o1 Preview",
    description: "OpenAI's reasoning model (preview)",
    provider: "OpenAI",
  },
  {
    id: "o1-mini",
    name: "o1 Mini",
    description: "Faster reasoning model",
    provider: "OpenAI",
  },
  // Anthropic Claude Models
  {
    id: "claude-3-5-sonnet-20241022",
    name: "Claude 3.5 Sonnet",
    description: "Anthropic's most intelligent model",
    provider: "Anthropic",
  },
  {
    id: "claude-3-5-haiku-20241022",
    name: "Claude 3.5 Haiku",
    description: "Fast and cost-effective Claude model",
    provider: "Anthropic",
  },
  {
    id: "claude-3-opus-20240229",
    name: "Claude 3 Opus",
    description: "Most capable Claude 3 model",
    provider: "Anthropic",
  },
  {
    id: "claude-3-sonnet-20240229",
    name: "Claude 3 Sonnet",
    description: "Balanced performance and speed",
    provider: "Anthropic",
  },
  {
    id: "claude-3-haiku-20240307",
    name: "Claude 3 Haiku",
    description: "Fastest Claude 3 model",
    provider: "Anthropic",
  },
  // Google Gemini Models
  {
    id: "gemini-2.0-flash-exp",
    name: "Gemini 2.0 Flash (Exp)",
    description: "Google's latest experimental multimodal model",
    provider: "Google",
  },
  {
    id: "gemini-1.5-pro",
    name: "Gemini 1.5 Pro",
    description: "Advanced reasoning with 2M token context",
    provider: "Google",
  },
  {
    id: "gemini-1.5-flash",
    name: "Gemini 1.5 Flash",
    description: "Fast and efficient multimodal model",
    provider: "Google",
  },
  {
    id: "gemini-pro",
    name: "Gemini Pro",
    description: "Google's general-purpose model",
    provider: "Google",
  },
];

const ModelSelector = ({ selectedModel, onModelChange }) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef(null);

  const currentModel =
    AVAILABLE_MODELS.find((m) => m.id === selectedModel) || AVAILABLE_MODELS[0];

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleModelSelect = (modelId) => {
    onModelChange(modelId);
    setIsOpen(false);
  };

  return (
    <div className="model-selector" ref={dropdownRef}>
      <button
        className="model-selector-button"
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
      >
        <div className="model-selector-current">
          <span className="model-selector-name">{currentModel.name}</span>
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
                <span className="model-option-name">{model.name}</span>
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
