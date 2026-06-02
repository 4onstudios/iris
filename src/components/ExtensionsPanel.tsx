import React, { useMemo, useState } from "react";
import { eventBus, Events } from "../library/eventBus";
import { EXTENSIONS, type ExtensionAddon } from "../addons/extensions";

type ParsedFilter = {
  showInstalled: boolean;
  showAvailable: boolean;
  searchTerms: string[];
};

const parseFilterQuery = (query: string): ParsedFilter => {
  const normalized = query.trim().toLowerCase();
  const tokens = normalized
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean);

  const showInstalled = tokens.includes("@installed");
  const showAvailable = tokens.includes("@available");

  const searchTerms = tokens
    .filter((token) => token !== "@installed" && token !== "@available")
    .map((token) => token.replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, ""))
    .filter(Boolean);

  return {
    showInstalled,
    showAvailable,
    searchTerms,
  };
};

const ExtensionsPanel = () => {
  const [query, setQuery] = useState("");

  const openExtensionTab = (extension: ExtensionAddon) => {
    eventBus.emit(Events.OPEN_EXTENSION_TAB, extension);
  };

  const filteredExtensions = useMemo(() => {
    const parsed = parseFilterQuery(query);
    const requiresStatusFilter = parsed.showInstalled || parsed.showAvailable;

    return EXTENSIONS.filter((extension) => {
      if (requiresStatusFilter) {
        const isInstalled = extension.status === "Installed";
        const statusMatch =
          (parsed.showInstalled && isInstalled) ||
          (parsed.showAvailable && !isInstalled);
        if (!statusMatch) {
          return false;
        }
      }

      if (parsed.searchTerms.length === 0) {
        return true;
      }

      const haystack = [
        extension.name,
        extension.publisher,
        extension.description,
        extension.docsUrl,
        extension.status,
      ]
        .join(" ")
        .toLowerCase();

      // Every term must match somewhere in the extension metadata.
      return parsed.searchTerms.every((term) => haystack.includes(term));
    });
  }, [query]);

  const appendToken = (token: "@installed" | "@available") => {
    setQuery((previous) => {
      const normalized = previous.toLowerCase();
      if (normalized.includes(token)) {
        return previous;
      }

      return previous.trim() ? `${previous.trim()} ${token}` : token;
    });
  };

  return (
    <div className="extensions-panel">
      <div className="sidebar-title">EXTENSIONS</div>

      <input
        className="extensions-filter-input"
        type="text"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search extensions (@installed, @available)"
        aria-label="Filter extensions"
      />

      <div className="extensions-filter-tokens">
        <button
          type="button"
          className="extensions-filter-token"
          onClick={() => appendToken("@installed")}
        >
          @installed
        </button>
        <button
          type="button"
          className="extensions-filter-token"
          onClick={() => appendToken("@available")}
        >
          @available
        </button>
      </div>

      <div className="extensions-list" role="list">
        {filteredExtensions.map((extension) => (
          <button
            key={extension.id}
            type="button"
            className="extension-item"
            role="listitem"
            onClick={() => openExtensionTab(extension)}
          >
            <div className="extension-item-head">
              <div className="extension-item-title">{extension.name}</div>
              <span
                className={`extension-status ${
                  extension.status === "Installed"
                    ? "extension-status-installed"
                    : "extension-status-available"
                }`}
              >
                {extension.status}
              </span>
            </div>
            <div className="extension-item-publisher">{extension.publisher}</div>
            <div className="extension-item-description">{extension.description}</div>
            <a
              className="extension-item-docs"
              href={extension.docsUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => event.stopPropagation()}
            >
              Docs: {extension.docsUrl}
            </a>
          </button>
        ))}

        {filteredExtensions.length === 0 ? (
          <div className="extensions-empty-state" role="status">
            No extensions match this filter.
          </div>
        ) : null}
      </div>
      <div className="extensions-footnote">
        Click an addon to open details in a tab. Use @installed or @available to filter.
      </div>
    </div>
  );
};

export default ExtensionsPanel;
