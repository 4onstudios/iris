import React, { useState, useEffect, useCallback, useRef } from "react";
import { eventBus, Events } from "../library/eventBus";
import { searchWorkspace } from "../library/searchAPI";
import { Warning } from "./icons";
import "../styles/SearchPanel.css";

type FileContentsResponse = {
  success: boolean;
  contents: Record<string, string>;
  timedOut?: boolean;
};

const SearchPanel = () => {
  const [searchQuery, setSearchQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [results, setResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [expandedFiles, setExpandedFiles] = useState(new Set());
  const [regexError, setRegexError] = useState(null);
  const requestIdRef = useRef(0); // Track request IDs to prevent race conditions
  const openFileCleanupRef = useRef(null); // Track active openFile cleanup (subscriptions/timeouts)
  const openFileRequestRef = useRef(null); // Track expected file path for most recent openFile request
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const performSearch = useCallback(async () => {
    if (!searchQuery.trim()) {
      setResults([]);
      setRegexError(null);
      return;
    }

    setIsSearching(true);
    setRegexError(null);

    // Generate unique request ID to prevent race conditions with rapid searches
    const requestId = ++requestIdRef.current;
    const FILE_CONTENTS_TIMEOUT = 2000; // 2 second timeout for file contents response

    // Request fileContents from App via eventBus with request ID for proper matching
    const fileContentsPromise = new Promise<FileContentsResponse>((resolve) => {
      let unsubscribe = null;
      let timeoutId = null;
      let resolved = false;

      const cleanup = () => {
        if (unsubscribe) unsubscribe();
        if (timeoutId) clearTimeout(timeoutId);
      };

      const handler = (payload?: unknown) => {
        const { id, contents } = (payload || {}) as {
          id?: number;
          contents?: Record<string, string>;
        };

        // Only process responses matching this request ID
        if (id !== requestId) return;
        if (resolved) return; // Prevent double-resolution

        resolved = true;
        cleanup();
        resolve({ success: true, contents: contents || {} });
      };

      unsubscribe = eventBus.subscribe(Events.FILE_CONTENTS_RESPONSE, handler);
      eventBus.emit(Events.REQUEST_FILE_CONTENTS, { requestId });

      // Timeout to avoid hanging if no response
      timeoutId = setTimeout(() => {
        if (resolved) return;
        resolved = true;
        cleanup();
        console.warn(
          "⚠️ File contents request timed out - searching only cached files",
        );
        resolve({ success: false, contents: {}, timedOut: true });
      }, FILE_CONTENTS_TIMEOUT);
    });

    const fileContentsResponse = await fileContentsPromise;
    const fileContents = fileContentsResponse.contents || {};

    const {
      success,
      results: searchResults,
      regexError: error,
    } = await searchWorkspace({
      query: searchQuery,
      caseSensitive,
      wholeWord,
      useRegex,
      fileContents,
    });

    // Check if this search is still the most recent before updating state
    if (requestId !== requestIdRef.current) {
      return;
    }

    setResults(success ? searchResults : []);
    setRegexError(
      error
        ? error
        : fileContentsResponse.timedOut
        ? "Unable to access file contents - search may be incomplete"
        : null,
    );
    setIsSearching(false);
  }, [searchQuery, caseSensitive, wholeWord, useRegex]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchQuery.trim()) {
        performSearch();
      } else {
        setResults([]);
        setRegexError(null);
        setIsSearching(false); // Clear searching indicator when query is cleared
      }
    }, 300);

    return () => clearTimeout(timer);
    // Intentionally omit performSearch: it's memoized with useCallback using
    // the same dependencies, so including it here would be redundant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, caseSensitive, wholeWord, useRegex]);

  // Cleanup openFile subscriptions on unmount
  useEffect(() => {
    return () => {
      if (openFileCleanupRef.current) {
        openFileCleanupRef.current();
      }
    };
  }, []);

  useEffect(() => {
    const unsubscribe = eventBus.subscribe(Events.OPEN_SEARCH_PANEL, (payload) => {
      const { query, focusInput } = (payload || {}) as {
        query?: string;
        focusInput?: boolean;
      };

      if (typeof query === "string") {
        setSearchQuery(query);
      }

      if (focusInput) {
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
      }
    });

    return () => unsubscribe();
  }, []);

  const toggleFile = (file) => {
    setExpandedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(file)) next.delete(file);
      else next.add(file);
      return next;
    });
  };

  const openFile = (file, line) => {
    // Clean up previous openFile if still pending
    if (openFileCleanupRef.current) {
      openFileCleanupRef.current();
      openFileCleanupRef.current = null;
    }

    // Emit event to switch to the file tab
    eventBus.emit(Events.TAB_SWITCH, file);

    // Track this as the most recent openFile request
    openFileRequestRef.current = file;

    // Wait for file to be loaded before scrolling, with a fallback timeout
    const FILE_LOAD_TIMEOUT = 1000; // 1 second fallback timeout
    let unsubscribe = null;
    let timeoutId = null;

    const cleanup = () => {
      if (unsubscribe) unsubscribe();
      if (timeoutId) clearTimeout(timeoutId);
      openFileCleanupRef.current = null;
    };

    // Listen for file loaded confirmation
    unsubscribe = eventBus.subscribe(Events.FILE_LOADED, ({ filePath }) => {
      // Only respond if this is still the most recent openFile request
      if (filePath === file && openFileRequestRef.current === file) {
        eventBus.emit(Events.EDITOR_SCROLL_TO_LINE, { file, line });
        cleanup();
      }
    });

    // Fallback timeout to prevent hanging if FILE_LOADED never fires
    timeoutId = setTimeout(() => {
      // Only scroll if this is still the most recent openFile request
      if (openFileRequestRef.current === file) {
        eventBus.emit(Events.EDITOR_SCROLL_TO_LINE, { file, line });
      }
      cleanup();
    }, FILE_LOAD_TIMEOUT);

    // Store cleanup function for component unmount or next openFile call
    openFileCleanupRef.current = cleanup;
  };

  const getFileName = (path) => {
    return path.split(/[/\\]/).pop();
  };

  const totalMatches = results.reduce((sum, r) => sum + r.matches.length, 0);

  return (
    <div className="search-panel">
      <div className="search-header">
        <div className="search-title">SEARCH</div>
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
            ref={searchInputRef}
          />
          <div className="search-options">
            <button
              className={`search-option ${caseSensitive ? "active" : ""}`}
              onClick={() => setCaseSensitive(!caseSensitive)}
              title="Match Case"
              aria-label="Match Case"
              aria-pressed={caseSensitive}
            >
              Aa
            </button>
            <button
              className={`search-option ${wholeWord ? "active" : ""}`}
              onClick={() => setWholeWord(!wholeWord)}
              title="Match Whole Word Only"
              aria-label="Match Whole Word Only"
              aria-pressed={wholeWord}
            >
              ab
            </button>
            <button
              className={`search-option ${useRegex ? "active" : ""}`}
              onClick={() => setUseRegex(!useRegex)}
              title="Use Regular Expression"
              aria-label="Use Regular Expression"
              aria-pressed={useRegex}
            >
              .*
            </button>
          </div>
        </div>
      </div>

      <div className="search-results">
        {regexError && (
          <div className="search-error" title={regexError}>
            <Warning
              width={14}
              height={14}
              style={{ verticalAlign: "middle", marginRight: 4 }}
            />{" "}
            {regexError.includes("Unable to access")
              ? regexError
              : `Invalid regex: ${regexError}`}
          </div>
        )}

        {isSearching && <div className="search-status">Searching...</div>}

        {!isSearching && searchQuery && results.length === 0 && (
          <div className="search-status">No results found</div>
        )}

        {!isSearching && results.length > 0 && (
          <>
            <div className="search-summary">
              {totalMatches} result{totalMatches !== 1 ? "s" : ""} in{" "}
              {results.length} file{results.length !== 1 ? "s" : ""}
            </div>
            {results.map(({ file, matches }) => {
              return (
                <div key={file} className="search-file-group">
                  <div
                    className="search-file-header"
                    role="button"
                    tabIndex={0}
                    onClick={() => toggleFile(file)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggleFile(file);
                      }
                    }}
                    aria-expanded={expandedFiles.has(file)}
                    aria-label={`${
                      expandedFiles.has(file) ? "Collapse" : "Expand"
                    } file ${getFileName(file)} with ${matches.length} matches`}
                  >
                    <span className="search-file-icon">
                      {expandedFiles.has(file) ? "▼" : "▶"}
                    </span>
                    <span className="search-file-name">
                      {getFileName(file)}
                    </span>
                    <span className="search-file-count">{matches.length}</span>
                  </div>
                  {expandedFiles.has(file) && (
                    <div className="search-matches">
                      {matches.map((match) => (
                        <div
                          key={`${file}:${match.line}`}
                          className="search-match"
                          role="button"
                          tabIndex={0}
                          onClick={() => openFile(file, match.line)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              openFile(file, match.line);
                            }
                          }}
                          aria-label={`Go to line ${
                            match.line
                          } in ${getFileName(file)}: ${match.content.trim()}`}
                        >
                          <span className="search-match-line">
                            {match.line}
                          </span>
                          <span className="search-match-content">
                            {match.content}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
};

export default SearchPanel;
