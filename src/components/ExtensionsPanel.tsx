import React, { useEffect, useMemo, useState } from "react";
import { eventBus, Events } from "../library/eventBus";
import { EXTENSIONS, type ExtensionAddon } from "../addons/extensions";
import {
  loadExtensionStatuses,
  saveExtensionStatus,
} from "../library/fileSystemDB";
import { agentHeaders, initDesktopConnection, resolveApiUrl } from "../library/agentApi";
import { isTauri } from "../library/tauri";
import { getIrisExtensionRuntime, onIrisExtensionRuntime } from "../extensions/irisRuntime";

type ParsedFilter = {
  showInstalled: boolean;
  showNotInstalled: boolean;
  searchTerms: string[];
};

const matchesFilter = (parsed: ParsedFilter, status: string, searchText: string): boolean => {
  const requiresStatusFilter = parsed.showInstalled || parsed.showNotInstalled;
  const isInstalled = status === "Installed";
  if (
    requiresStatusFilter &&
    !((parsed.showInstalled && isInstalled) || (parsed.showNotInstalled && !isInstalled))
  ) {
    return false;
  }

  const haystack = searchText.toLowerCase();
  return parsed.searchTerms.every((term) => haystack.includes(term));
};

const parseFilterQuery = (query: string): ParsedFilter => {
  const normalized = query.trim().toLowerCase();
  const tokens = normalized
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean);

  const showInstalled = tokens.includes("@installed");
  const showNotInstalled = tokens.includes("@not-installed") || tokens.includes("@available");

  const searchTerms = tokens
    .filter(
      (token) =>
        token !== "@installed" &&
        token !== "@not-installed" &&
        token !== "@available",
    )
    .map((token) => token.replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, ""))
    .filter(Boolean);

  return {
    showInstalled,
    showNotInstalled,
    searchTerms,
  };
};

const ExtensionsPanel = () => {
  const [, setModuleVersion] = useState(0);
  const [moduleError, setModuleError] = useState("");
  const [query, setQuery] = useState("");
  const [statusOverrides, setStatusOverrides] = useState<
    Record<string, "Installed" | "Available">
  >({});
  const [checkingIds, setCheckingIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let changeSubscription: { dispose(): void } | undefined;
    const attach = () => {
      changeSubscription?.dispose();
      changeSubscription = getIrisExtensionRuntime()?.host.onDidChangeExtensions(() => {
        setModuleVersion((value) => value + 1);
      });
      setModuleVersion((value) => value + 1);
    };
    attach();
    const unsubscribe = onIrisExtensionRuntime(attach);
    return () => { unsubscribe(); changeSubscription?.dispose(); };
  }, []);

  const moduleHost = getIrisExtensionRuntime()?.host;
  const bundled = moduleHost?.listExtensions() ?? [];
  const moduleCommands = moduleHost?.listCommands() ?? [];
  const parsedQuery = useMemo(() => parseFilterQuery(query), [query]);
  const filteredBundled = useMemo(
    () =>
      bundled.filter(({ manifest, status, error }) =>
        matchesFilter(
          // Bundled modules are always installed regardless of their SDK
          // lifecycle status (e.g. "installed"/"active"/"failed"); keep the
          // lifecycle status in the search text instead of the filter check.
          parsedQuery,
          "Installed",
          [manifest.name, manifest.id, status, error].join(" "),
        ),
      ),
    [bundled, parsedQuery],
  );

  const checkExtensionInstalled = async (extensionId: string): Promise<boolean | null> => {
    if (!isTauri()) {
      return null;
    }

    try {
      await initDesktopConnection();
      const response = await fetch(resolveApiUrl("/api/extensions/check-installed"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...agentHeaders(),
        },
        body: JSON.stringify({ extensionId }),
      });

      if (!response.ok) {
        return null;
      }

      const payload = (await response.json()) as { installed?: boolean };
      return payload.installed === true;
    } catch {
      return null;
    }
  };

  const runInstallCheck = async (extension: ExtensionAddon) => {
    if (!extension.supportsInstallCheck) {
      return;
    }

    setCheckingIds((previous) => ({
      ...previous,
      [extension.id]: true,
    }));

    const installed = await checkExtensionInstalled(extension.id);

    if (installed !== null) {
      const nextStatus: "Installed" | "Available" = installed ? "Installed" : "Available";

      setStatusOverrides((previous) => ({
        ...previous,
        [extension.id]: nextStatus,
      }));

      await saveExtensionStatus(extension.id, nextStatus);
    }

    setCheckingIds((previous) => ({
      ...previous,
      [extension.id]: false,
    }));
  };

  useEffect(() => {
    let cancelled = false;

    const hydrateStatuses = async () => {
      const persistedStatuses = await loadExtensionStatuses();
      if (cancelled) {
        return;
      }

      setStatusOverrides(persistedStatuses);

      const checkableExtensions = EXTENSIONS.filter((extension) => extension.supportsInstallCheck);
      await Promise.all(
        checkableExtensions.map(async (extension) => {
          const installed = await checkExtensionInstalled(extension.id);
          if (installed === null || cancelled) {
            return;
          }

          const nextStatus: "Installed" | "Available" = installed ? "Installed" : "Available";
          setStatusOverrides((previous) => ({
            ...previous,
            [extension.id]: nextStatus,
          }));
          await saveExtensionStatus(extension.id, nextStatus);
        }),
      );
    };

    void hydrateStatuses();

    return () => {
      cancelled = true;
    };
  }, []);

  const extensions = useMemo(
    () =>
      EXTENSIONS.map((extension) => ({
        ...extension,
        status: statusOverrides[extension.id] ?? extension.status,
      })),
    [statusOverrides],
  );

  const openExtensionTab = (extension: ExtensionAddon) => {
    eventBus.emit(Events.OPEN_EXTENSION_TAB, extension);
  };

  const filteredExtensions = useMemo(() => {
    return extensions.filter((extension) => {
      return matchesFilter(
        parsedQuery,
        extension.status,
        [
          extension.name,
          extension.publisher,
          extension.description,
          extension.docsUrl,
          extension.status,
        ].join(" "),
      );
    });
  }, [extensions, parsedQuery]);

  const appendToken = (token: "@installed" | "@not-installed") => {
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
        placeholder="Search extensions (@installed, @not-installed)"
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
          onClick={() => appendToken("@not-installed")}
        >
          @not-installed
        </button>
      </div>

      <div className="extensions-list" role="list" aria-label="Bundled extension modules">
        {filteredBundled.map(({ manifest, status, error }) => (
          <div className="extension-item" role="listitem" key={manifest.id}>
            <div className="extension-item-head">
              <div className="extension-item-title">{manifest.name}</div>
              <span className="extension-status extension-status-installed">{status}</span>
            </div>
            <div className="extension-item-description">{error || manifest.id}</div>
            <div className="extension-item-actions">
              {moduleCommands.filter((command) => command.id.startsWith(`${manifest.id}.`)).map((command) => (
                <button key={command.id} type="button" className="extension-action-btn"
                  onClick={() => {
                    setModuleError("");
                    void moduleHost?.executeCommand(command.id).catch((failure) => {
                      setModuleError(failure instanceof Error ? failure.message : String(failure));
                    });
                  }}>
                  {command.title}
                </button>
              ))}
            </div>
          </div>
        ))}
        {moduleError && <div className="extensions-empty-state" role="alert">{moduleError}</div>}
      </div>

      <div className="extensions-list" role="list">
        {filteredExtensions.map((extension) => (
          <div
            key={extension.id}
            className="extension-item"
            role="listitem"
          >
            <div
              className="extension-item-main"
              role="button"
              tabIndex={0}
              onClick={() => openExtensionTab(extension)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  openExtensionTab(extension);
                }
              }}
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
                  {extension.status === "Installed" ? "Installed" : "Not Installed"}
                </span>
              </div>
              <div className="extension-item-publisher">{extension.publisher}</div>
              <div className="extension-item-description">{extension.description}</div>
            </div>

            <div className="extension-item-actions">
              <button
                type="button"
                className="extension-action-btn"
                onClick={() => openExtensionTab(extension)}
              >
                Open Details
              </button>

              <a
                className="extension-item-docs"
                href={extension.docsUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Docs
              </a>

              {extension.supportsInstallCheck ? (
                <button
                  type="button"
                  className="extension-action-btn"
                  disabled={!!checkingIds[extension.id]}
                  onClick={() => {
                    void runInstallCheck(extension);
                  }}
                >
                  {checkingIds[extension.id] ? "Checking..." : "Check Install"}
                </button>
              ) : null}
            </div>
          </div>
        ))}

        {filteredExtensions.length === 0 && filteredBundled.length === 0 ? (
          <div className="extensions-empty-state" role="status">
            No extensions match this filter.
          </div>
        ) : null}
      </div>
      <div className="extensions-footnote">
        Click the addon to open details. Use Check Install to verify status.
      </div>
    </div>
  );
};

export default ExtensionsPanel;
