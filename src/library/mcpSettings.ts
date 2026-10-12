export const MCP_SERVERS_STORAGE_KEY = "settings.mcpServers";

export type McpRemoteTransport = "streamable-http" | "sse";

export const MAX_MCP_SERVERS = 10;
const MAX_COMMAND_LENGTH = 300;
const MAX_NAME_LENGTH = 100;
const MAX_URL_LENGTH = 2000;
const MAX_ARG_LENGTH = 500;
const MAX_ARGS = 40;
const MAX_ENV_VARS = 60;
const MAX_ENV_KEY_LENGTH = 120;
const MAX_ENV_VALUE_LENGTH = 2000;
const MAX_HEADERS = 60;
const MAX_HEADER_NAME_LENGTH = 120;
const MAX_HEADER_VALUE_LENGTH = 2000;

export type McpServerConfig = {
  id: string;
  name: string;
  command: string;
  url?: string;
  transport?: McpRemoteTransport;
  args: string[];
  env: Record<string, string>;
  headers?: Record<string, string>;
  enabled: boolean;
};

export const getMcpAccessToken = (headers: Record<string, string> = {}): string => {
  const authorization = Object.entries(headers).find(
    ([name]) => name.toLowerCase() === "authorization",
  )?.[1];
  return authorization?.match(/^Bearer\s+(.+)$/i)?.[1] || "";
};

export const setMcpAccessToken = (
  headers: Record<string, string> = {},
  token: string,
): Record<string, string> => {
  const next = Object.fromEntries(
    Object.entries(headers).filter(([name]) => name.toLowerCase() !== "authorization"),
  );
  if (token.trim()) next.Authorization = `Bearer ${token.trim()}`;
  return next;
};

const isSafeEnvKey = (key: string): boolean => /^[A-Za-z_][A-Za-z0-9_]*$/.test(key);
const isSafeHeaderName = (name: string): boolean =>
  /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name);

const sanitizeUrl = (value: unknown): string => {
  const url = safeString(value, MAX_URL_LENGTH);
  if (!url) return "";
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? url : "";
  } catch {
    return "";
  }
};

const splitCommandString = (value: string): string[] => {
  const parts: string[] = [];
  const regex = /[^\s"']+|"([^"]*)"|'([^']*)'/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(value)) !== null) {
    parts.push(match[1] ?? match[2] ?? match[0]);
  }

  return parts;
};

export const normalizeMcpServerCommandLine = (
  command: string,
  args: string[],
): { command: string; args: string[] } => {
  const normalizedCommand = command.trim();
  const tokens = splitCommandString(normalizedCommand);
  if (tokens.length === 0) {
    return { command: normalizedCommand, args: [...args] };
  }

  return {
    command: tokens[0],
    args: [...tokens.slice(1), ...args],
  };
};

const safeString = (value: unknown, maxLength: number): string =>
  typeof value === "string" ? value.trim().slice(0, maxLength) : "";

const getRemoteTransport = (
  raw: Record<string, unknown>,
): McpRemoteTransport | null => {
  const transport = raw.transport === undefined
    ? undefined
    : raw.transport === "sse" || raw.transport === "streamable-http"
      ? raw.transport
      : null;
  const type = raw.type === undefined
    ? undefined
    : raw.type === "sse"
      ? "sse"
      : raw.type === "http"
        ? "streamable-http"
        : null;

  if (
    transport === null ||
    type === null ||
    (transport !== undefined && type !== undefined && transport !== type)
  ) {
    return null;
  }
  return transport ?? type ?? "streamable-http";
};

const sanitizeArgs = (args: unknown): string[] => {
  if (!Array.isArray(args)) return [];
  return args
    .map((entry) => safeString(entry, MAX_ARG_LENGTH))
    .filter(Boolean)
    .slice(0, MAX_ARGS);
};

const sanitizeEnv = (env: unknown): Record<string, string> => {
  if (!env || typeof env !== "object") return {};

  let entries: Array<readonly [string, string]> = [];

  if (Array.isArray(env)) {
    entries = env
      .map((item) => {
        if (item && typeof item === "object" && !Array.isArray(item)) {
          const rawItem = item as Record<string, unknown>;
          const key = safeString(rawItem.name ?? rawItem.key, MAX_ENV_KEY_LENGTH);
          const value = safeString(rawItem.value, MAX_ENV_VALUE_LENGTH);
          return [key, value] as const;
        }
        return null;
      })
      .filter((entry): entry is readonly [string, string] => entry !== null && entry[0].length > 0 && isSafeEnvKey(entry[0]))
      .slice(0, MAX_ENV_VARS);
  } else {
    entries = Object.entries(env)
      .map(([key, value]) => [safeString(key, MAX_ENV_KEY_LENGTH), safeString(value, MAX_ENV_VALUE_LENGTH)] as const)
      .filter(([key]) => key.length > 0 && isSafeEnvKey(key))
      .slice(0, MAX_ENV_VARS);
  }

  return Object.fromEntries(entries);
};

const sanitizeHeaders = (headers: unknown): Record<string, string> => {
  if (!headers || typeof headers !== "object") return {};

  const entries = Array.isArray(headers)
    ? headers
        .map((item) => {
          if (!item || typeof item !== "object" || Array.isArray(item)) return null;
          const rawItem = item as Record<string, unknown>;
          return [
            safeString(rawItem.name, MAX_HEADER_NAME_LENGTH),
            safeString(rawItem.value, MAX_HEADER_VALUE_LENGTH),
          ] as const;
        })
        .filter((entry): entry is readonly [string, string] => entry !== null)
    : Object.entries(headers).map(
        ([name, value]) =>
          [safeString(name, MAX_HEADER_NAME_LENGTH), safeString(value, MAX_HEADER_VALUE_LENGTH)] as const,
      );

  return Object.fromEntries(
    entries
      .filter(([name]) => name.length > 0 && isSafeHeaderName(name))
      .slice(0, MAX_HEADERS),
  );
};

const getDefaultId = (index: number): string => `mcp-${Date.now()}-${index}`;

const resolveUniqueId = (
  rawId: string,
  rawName: string,
  index: number,
  seenIds?: Set<string>,
): string => {
  if (!seenIds) {
    return rawId || getDefaultId(index);
  }

  const baseId = rawId || rawName || getDefaultId(index);
  let uniqueId = baseId;
  let counter = 1;
  while (seenIds.has(uniqueId)) {
    uniqueId = `${baseId}-${counter++}`;
  }
  seenIds.add(uniqueId);
  return uniqueId;
};

const normalizeMcpServerDraft = (
  input: unknown,
  index = 0,
  seenIds?: Set<string>,
): McpServerConfig | null => {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;

  const raw = input as Record<string, unknown>;
  const rawId = safeString(raw.id, 120);
  const rawName = safeString(raw.name, MAX_NAME_LENGTH);
  const command = safeString(raw.command, MAX_COMMAND_LENGTH);
  const url = safeString(raw.url, MAX_URL_LENGTH);
  const transport = url ? getRemoteTransport(raw) : undefined;

  const name = rawName || command || url || "New MCP Server";
  const id = resolveUniqueId(rawId, rawName, index, seenIds);

  return {
    id,
    name,
    command,
    ...(url ? { url } : {}),
    ...(url ? { transport: transport ?? "streamable-http" } : {}),
    args: sanitizeArgs(raw.args),
    env: sanitizeEnv(raw.env),
    headers: sanitizeHeaders(raw.headers),
    enabled: raw.enabled !== undefined ? raw.enabled !== false : raw.disabled !== true,
  };
};

const normalizeMcpServerDrafts = (
  input: unknown,
  maxServers = MAX_MCP_SERVERS,
): McpServerConfig[] => {
  if (!Array.isArray(input)) return [];

  const seenIds = new Set<string>();

  return input
    .map((entry, index) => normalizeMcpServerDraft(entry, index, seenIds))
    .filter((entry): entry is McpServerConfig => entry !== null)
    .slice(0, maxServers);
};

export const sanitizeMcpServer = (
  input: unknown,
  index = 0,
  seenIds?: Set<string>,
): McpServerConfig | null => {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;

  const raw = input as Record<string, unknown>;
  const command = safeString(raw.command, MAX_COMMAND_LENGTH);
  const url = sanitizeUrl(raw.url);
  const transport = url ? getRemoteTransport(raw) : undefined;
  if ((!command && !url) || (command && url)) return null;
  if (url && transport === null) return null;

  const rawId = safeString(raw.id, 120);
  const rawName = safeString(raw.name, MAX_NAME_LENGTH);

  const name = rawName || command || url;
  const id = resolveUniqueId(rawId, rawName, index, seenIds);

  return {
    id,
    name,
    command,
    ...(url ? { url } : {}),
    ...(url ? { transport: transport ?? "streamable-http" } : {}),
    args: sanitizeArgs(raw.args),
    env: sanitizeEnv(raw.env),
    headers: sanitizeHeaders(raw.headers),
    enabled: raw.enabled !== undefined ? raw.enabled !== false : raw.disabled !== true,
  };
};

export const sanitizeMcpServers = (
  input: unknown,
  maxServers = MAX_MCP_SERVERS,
): McpServerConfig[] => {
  if (!Array.isArray(input)) return [];

  const seenIds = new Set<string>();

  return input
    .map((entry, index) => sanitizeMcpServer(entry, index, seenIds))
    .filter((entry): entry is McpServerConfig => entry !== null)
    .slice(0, maxServers);
};

export const findDuplicateMcpServerNames = (servers: McpServerConfig[]): string[] => {
  const counts = new Map<string, number>();

  for (const server of servers) {
    const name = server.name.trim();
    if (name) counts.set(name, (counts.get(name) || 0) + 1);
  }

  return [...counts].flatMap(([name, count]) => (count > 1 ? [name] : []));
};

export const mcpServersToJson = (servers: McpServerConfig[]): string => {
  const duplicateNames = findDuplicateMcpServerNames(servers);
  if (duplicateNames.length > 0) {
    throw new Error(
      `MCP server names must be unique before exporting to JSON. Duplicate name${duplicateNames.length === 1 ? "" : "s"}: ${duplicateNames.join(", ")}.`,
    );
  }

  const entries = Object.create(null) as Record<string, Record<string, unknown>>;
  for (const server of servers) {
    const key = server.name?.trim() || server.id;
    entries[key] = server.url
      ? {
          url: server.url,
          type: server.transport === "sse" ? "sse" : "http",
          ...(Object.keys(server.headers || {}).length > 0 ? { headers: server.headers } : {}),
          ...(server.enabled ? {} : { disabled: true }),
        }
      : {
          command: server.command,
          args: server.args,
          ...(Object.keys(server.env).length > 0 ? { env: server.env } : {}),
          ...(server.enabled ? {} : { disabled: true }),
        };
  }
  return JSON.stringify({ mcpServers: entries }, null, 2);
};

export const jsonToMcpServers = (
  json: string,
  existingServers: McpServerConfig[] = [],
): McpServerConfig[] => {
  const parsed = JSON.parse(json);
  const rawServers = parsed?.mcpServers;
  if (!rawServers || typeof rawServers !== "object" || Array.isArray(rawServers)) {
    throw new Error("Expected an object with a top-level \"mcpServers\" key.");
  }

  const existingByName = new Map(
    existingServers.map((server) => [server.name?.trim(), server]),
  );

  return Object.entries(rawServers as Record<string, unknown>).map(([name, value], index) => {
    const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
    const existing = existingByName.get(name.trim());
    const enabled = raw.enabled !== undefined ? raw.enabled : raw.disabled !== true;
    if (
      typeof raw.url === "string" &&
      raw.url.trim().length > 0 &&
      getRemoteTransport(raw) === null
    ) {
      throw new Error(
        `Server "${name}" has an unsupported or conflicting remote transport. Use type "http" or "sse", and ensure it agrees with transport if both are provided.`,
      );
    }
    const sanitized = sanitizeMcpServer(
      {
        id: existing?.id,
        name,
        command: raw.command,
        url: raw.url,
        type: raw.type,
        transport: raw.transport,
        args: raw.args,
        env: raw.env,
        headers: raw.headers,
        enabled,
      },
      index,
    );
    if (!sanitized) {
      throw new Error(
        `Server "${name}" must define either a command or a valid HTTP(S) URL, but not both.`,
      );
    }
    return sanitized;
  });
};

export const toStableMcpFingerprint = (servers: McpServerConfig[]): string => {
  const normalized = servers
    .map((server) => ({
      id: server.id,
      name: server.name,
      command: server.command,
      url: server.url || "",
      transport: server.transport,
      args: [...server.args],
      env: Object.fromEntries(Object.entries(server.env).sort(([a], [b]) => a.localeCompare(b))),
      headers: Object.fromEntries(
        Object.entries(server.headers || {}).sort(([a], [b]) => a.localeCompare(b)),
      ),
      enabled: server.enabled,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  return JSON.stringify(normalized);
};

export const loadMcpServersFromStorage = (): McpServerConfig[] => {
  if (typeof window === "undefined") return [];

  try {
    const raw = localStorage.getItem(MCP_SERVERS_STORAGE_KEY);
    if (!raw) return [];
    const stored = JSON.parse(raw);
    const servers = normalizeMcpServerDrafts(stored);
    const hasLegacyOAuthToken =
      Array.isArray(stored) &&
      stored.some(
        (server) =>
          server &&
          typeof server === "object" &&
          !Array.isArray(server) &&
          "oauthAccessToken" in server,
      );
    if (hasLegacyOAuthToken) {
      localStorage.setItem(MCP_SERVERS_STORAGE_KEY, JSON.stringify(servers));
    }
    return servers;
  } catch {
    return [];
  }
};

export const saveMcpServersToStorage = (servers: McpServerConfig[]): void => {
  if (typeof window === "undefined") return;
  localStorage.setItem(
    MCP_SERVERS_STORAGE_KEY,
    JSON.stringify(normalizeMcpServerDrafts(servers)),
  );
};

export const getEnabledMcpServersFromStorage = (): McpServerConfig[] =>
  sanitizeMcpServers(loadMcpServersFromStorage().filter((server) => server.enabled));

export const getStoredMcpServersForApi = (): McpServerConfig[] | undefined => {
  const servers = loadMcpServersFromStorage();
  return servers.length > 0 ? servers.filter((server) => server.enabled) : undefined;
};
