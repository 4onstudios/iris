export const MCP_SERVERS_STORAGE_KEY = "settings.mcpServers";

export const MAX_MCP_SERVERS = 10;
const MAX_COMMAND_LENGTH = 300;
const MAX_NAME_LENGTH = 100;
const MAX_ARG_LENGTH = 500;
const MAX_ARGS = 40;
const MAX_ENV_VARS = 60;
const MAX_ENV_KEY_LENGTH = 120;
const MAX_ENV_VALUE_LENGTH = 2000;

export type McpServerConfig = {
  id: string;
  name: string;
  command: string;
  args: string[];
  env: Record<string, string>;
  enabled: boolean;
};

const isSafeEnvKey = (key: string): boolean => /^[A-Za-z_][A-Za-z0-9_]*$/.test(key);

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

  const name = rawName || command || "New MCP Server";
  const id = resolveUniqueId(rawId, rawName, index, seenIds);

  return {
    id,
    name,
    command,
    args: sanitizeArgs(raw.args),
    env: sanitizeEnv(raw.env),
    enabled: raw.enabled !== false,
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
  if (!command) return null;

  const rawId = safeString(raw.id, 120);
  const rawName = safeString(raw.name, MAX_NAME_LENGTH);

  const name = rawName || command;
  const id = resolveUniqueId(rawId, rawName, index, seenIds);

  return {
    id,
    name,
    command,
    args: sanitizeArgs(raw.args),
    env: sanitizeEnv(raw.env),
    enabled: raw.enabled !== false,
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

export const toStableMcpFingerprint = (servers: McpServerConfig[]): string => {
  const normalized = servers
    .map((server) => ({
      id: server.id,
      name: server.name,
      command: server.command,
      args: [...server.args],
      env: Object.fromEntries(Object.entries(server.env).sort(([a], [b]) => a.localeCompare(b))),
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
    return normalizeMcpServerDrafts(JSON.parse(raw));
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
  const allStored = loadMcpServersFromStorage();
  if (allStored.length === 0) {
    return undefined;
  }
  return getEnabledMcpServersFromStorage();
};
