import React, { useState } from "react";
import { Search } from "./icons";
import { ICON_SIZE } from "../library/iconSizes";
import "../styles/RegexSearchResults.css";

/**
 * Component to display regex search results with recommendations
 * Allows users to continue with suggested actions or skip them
 */
const RegexSearchResults = ({
  results,
  description,
  pattern,
  suggestedActions = [],
  onContinue,
  onSkip,
}) => {
  const [expanded, setExpanded] = useState({});
  const [selectedAction, setSelectedAction] = useState(null);

  const toggleExpand = (index) => {
    setExpanded((prev) => ({
      ...prev,
      [index]: !prev[index],
    }));
  };

  const handleContinue = (action) => {
    if (onContinue) {
      onContinue(action, results);
    }
  };

  const handleSkip = () => {
    if (onSkip) {
      onSkip();
    }
  };

  if (!results || results.length === 0) {
    return (
      <div className="regex-search-results empty">
        <div className="search-header">
          <Search className="search-icon" width={ICON_SIZE.section} height={ICON_SIZE.section} />
          <h3>No matches found</h3>
        </div>
        <p className="search-description">
          Pattern: <code>{pattern}</code>
        </p>
        {description && <p className="description-text">{description}</p>}
      </div>
    );
  }

  return (
    <div className="regex-search-results">
      <div className="search-header">
        <Search className="search-icon" width={ICON_SIZE.section} height={ICON_SIZE.section} />
        <div className="header-content">
          <h3>Regex Search Results</h3>
          <p className="search-pattern">
            Pattern: <code>{pattern}</code>
          </p>
          {description && <p className="search-description">{description}</p>}
        </div>
      </div>

      <div className="results-summary">
        <span className="match-count">
          {results.length} {results.length === 1 ? "match" : "matches"} found
        </span>
      </div>

      <div className="results-list">
        {results.slice(0, 10).map((result, index) => (
          <div key={index} className="result-item">
            <div className="result-header" onClick={() => toggleExpand(index)}>
              <span className="expand-icon">{expanded[index] ? "▼" : "▶"}</span>
              <span className="file-path">{result.file}</span>
              <span className="line-number">Line {result.lineNumber}</span>
              <span className="match-badge">
                {result.matches.length}{" "}
                {result.matches.length === 1 ? "match" : "matches"}
              </span>
            </div>

            {expanded[index] && (
              <div className="result-content">
                {result.contextBefore && result.contextBefore.length > 0 && (
                  <div className="context-lines before">
                    {result.contextBefore.map((ctx, i) => (
                      <div key={i} className="code-line context">
                        <span className="line-num">{ctx.lineNumber}</span>
                        <code>{ctx.content}</code>
                      </div>
                    ))}
                  </div>
                )}

                <div className="code-line matched">
                  <span className="line-num">{result.lineNumber}</span>
                  <code>{result.line}</code>
                </div>

                {result.contextAfter && result.contextAfter.length > 0 && (
                  <div className="context-lines after">
                    {result.contextAfter.map((ctx, i) => (
                      <div key={i} className="code-line context">
                        <span className="line-num">{ctx.lineNumber}</span>
                        <code>{ctx.content}</code>
                      </div>
                    ))}
                  </div>
                )}

                <div className="matches-info">
                  {result.matches.map((match, i) => (
                    <div key={i} className="match-detail">
                      <span className="match-text">&quot;{match.text}&quot;</span>
                      <span className="match-position">
                        at position {match.index}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}

        {results.length > 10 && (
          <div className="results-truncated">
            + {results.length - 10} more matches not shown
          </div>
        )}
      </div>

      {suggestedActions && suggestedActions.length > 0 && (
        <div className="suggested-actions">
          <h4>Suggested Actions</h4>
          <div className="actions-list">
            {suggestedActions.map((action, index) => (
              <button
                key={index}
                className={`action-button ${
                  selectedAction === action ? "selected" : ""
                }`}
                onClick={() => setSelectedAction(action)}
              >
                {action}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="action-buttons">
        <button
          className="continue-button"
          onClick={() => handleContinue(selectedAction || suggestedActions[0])}
          disabled={suggestedActions.length > 0 && !selectedAction}
        >
          Continue {selectedAction && `with: ${selectedAction}`}
        </button>
        <button className="skip-button" onClick={handleSkip}>
          Skip
        </button>
      </div>
    </div>
  );
};

export default RegexSearchResults;
