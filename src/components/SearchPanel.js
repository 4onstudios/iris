import React, { useState, useEffect, useCallback } from "react";
import { FileContext } from "../routes/App";
import { eventBus, Events } from "../library/eventBus";
import "../styles/SearchPanel.css";

const SearchPanel = () => {
  const fileContext = React.useContext(FileContext);
  const [searchQuery, setSearchQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [results, setResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [expandedFiles, setExpandedFiles] = useState(new Set());

  const performSearch = useCallback(() => {
    if (!searchQuery.trim()) {
      setResults([]);
      return;
    }

    setIsSearching(true);
    const searchResults = [];

    // Get file contents from App.js context
    const fileContents = window.fileContentsCache || {};

    Object.entries(fileContents).forEach(([filePath, content]) => {
      if (!content || typeof content !== 'string') return;

      const matches = [];
      const lines = content.split('\n');

      lines.forEach((line, index) => {
        let searchText = searchQuery;
        let lineText = line;

        if (!caseSensitive) {
          searchText = searchText.toLowerCase();
          lineText = lineText.toLowerCase();
        }

        let found = false;
        if (useRegex) {
          try {
            const regex = new RegExp(searchQuery, caseSensitive ? 'g' : 'gi');
            found = regex.test(line);
          } catch (e) {
            // Invalid regex, fall back to plain text
            found = lineText.includes(searchText);
          }
        } else if (wholeWord) {
          const regex = new RegExp(`\\b${searchText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, caseSensitive ? 'g' : 'gi');
          found = regex.test(line);
        } else {
          found = lineText.includes(searchText);
        }

        if (found) {
          matches.push({
            line: index + 1,
            content: line.trim() || line,
          });
        }
      });

      if (matches.length > 0) {
        searchResults.push({
          file: filePath,
          matches,
        });
      }
    });

    setResults(searchResults);
    setIsSearching(false);
  }, [searchQuery, caseSensitive, wholeWord, useRegex]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchQuery.trim()) {
        performSearch();
      } else {
        setResults([]);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [searchQuery, performSearch]);

  const toggleFile = (file) => {
    setExpandedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(file)) next.delete(file);
      else next.add(file);
      return next;
    });
  };

  const openFile = (file, line) => {
    // Emit event to switch to the file tab
    eventBus.emit(Events.FILE_SELECT, file);
    
    // Small delay to ensure tab is switched before scrolling
    setTimeout(() => {
      // Scroll to line if CodeMirror is available
      if (window.codeMirrorInstance) {
        window.codeMirrorInstance.scrollIntoView({ line: line - 1, ch: 0 });
        window.codeMirrorInstance.setCursor({ line: line - 1, ch: 0 });
      }
    }, 100);
  };

  const totalMatches = results.reduce((sum, r) => sum + r.matches.length, 0);

  return (
    <div className="search-panel">
      <div className="search-header">
        <div className="search-title">SEARCH</div>
        <button
          className="search-other"
          onClick={() => { }}
          title="Other Functions"
        >
          ⇄
        </button>
      </div>

      <div className="search-inputs">
        <div className="search-input-wrapper">
          <input
            type="text"
            placeholder="Search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="search-input"
            autoFocus
          />
          <div className="search-options">
            <button
              className={`search-option ${caseSensitive ? "active" : ""}`}
              onClick={() => setCaseSensitive(!caseSensitive)}
              title="Match Case"
            >
              Aa
            </button>
            <button
              className={`search-option ${wholeWord ? "active" : ""}`}
              onClick={() => setWholeWord(!wholeWord)}
              title="Match Whole Word"
            >
              ab
            </button>
            <button
              className={`search-option ${useRegex ? "active" : ""}`}
              onClick={() => setUseRegex(!useRegex)}
              title="Use Regular Expression"
            >
              .*
            </button>
          </div>
        </div>

      </div>

      <div className="search-results">
        {isSearching && <div className="search-status">Searching...</div>}

        {!isSearching && searchQuery && results.length === 0 && (
          <div className="search-status">No results found</div>
        )}

        {!isSearching && results.length > 0 && (
          <>
            <div className="search-summary">
              {totalMatches} result{totalMatches !== 1 ? "s" : ""} in {results.length} file{results.length !== 1 ? "s" : ""}
            </div>
            {results.map(({ file, matches }) => {
              const getFileName = (path) => {
                return path.split(/[/\\]/).pop();
              }
              console.log("Rendering results for file:", getFileName(file), matches);
              return (
                <div key={file} className="search-file-group">
                  <div
                    className="search-file-header"
                    onClick={() => toggleFile(file)}
                  >
                    <span className="search-file-icon">
                      {expandedFiles.has(file) ? "▼" : "▶"}
                    </span>
                    <span className="search-file-name">{getFileName(file)}</span>
                    <span className="search-file-count">{matches.length}</span>
                  </div>
                  {expandedFiles.has(file) && (
                    <div className="search-matches">
                      {matches.map((match, idx) => (
                        <div
                          key={idx}
                          className="search-match"
                          onClick={() => openFile(file, match.line)}
                        >
                          <span className="search-match-line">{match.line}</span>
                          <span className="search-match-content">
                            {match.content}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </>
        )}
      </div>
    </div>
  );
};

export default SearchPanel;
