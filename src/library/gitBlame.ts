/**
 * Editor-agnostic Git blame provider.
 *
 * Wraps `git blame` (via the Tauri `git2` backend in desktop mode, or the
 * `/api/git/file-blame` Express route backed by the `git` CLI in web mode)
 * behind a small interface so callers don't need to know how blame data is
 * sourced.
 */
import { resolveApiUrl } from "./agentApi";
import { tauriImport } from "./tauriImport";
import { isTauri } from "./tauri";

export const formatBlameRelativeTime = (timestampSeconds: number): string => {
  if (!timestampSeconds) {
    return "";
  }

  const seconds = Math.floor(Date.now() / 1000 - timestampSeconds);
  const minute = 60;
  const hour = minute * 60;
  const day = hour * 24;
  const week = day * 7;
  const month = day * 30;
  const year = day * 365;

  if (seconds < minute) {
    return "now";
  }
  if (seconds < hour) {
    const value = Math.floor(seconds / minute);
    return `${value} min${value === 1 ? "" : "s"} ago`;
  }
  if (seconds < day) {
    const value = Math.floor(seconds / hour);
    return `${value} hr${value === 1 ? "" : "s"} ago`;
  }
  if (seconds < week) {
    const value = Math.floor(seconds / day);
    return `${value} day${value === 1 ? "" : "s"} ago`;
  }
  if (seconds < month) {
    const value = Math.floor(seconds / week);
    return `${value} wk${value === 1 ? "" : "s"} ago`;
  }
  if (seconds < year) {
    const value = Math.floor(seconds / month);
    return `${value} mo${value === 1 ? "" : "s"} ago`;
  }
  const value = Math.floor(seconds / year);
  return `${value} yr${value === 1 ? "" : "s"} ago`;
};

export type BlameInfo = {
  line: number;
  commit: string;
  author: string;
  authorEmail?: string;
  timestamp: number;
  summary: string;
  isUncommitted: boolean;
};

export interface GitBlameProvider {
  blameFile(path: string): Promise<BlameInfo[]>;
  blameLine(path: string, line: number): Promise<BlameInfo | null>;
  showCommit(path: string, commit: string): Promise<string>;
  invalidate(path: string): void;
}

type GitBlameResponsePayload = {
  lines?: BlameInfo[];
  tracked?: boolean;
  repoRoot?: string;
};

const normalizeBlameLines = (payload: GitBlameResponsePayload | undefined): BlameInfo[] => {
  return Array.isArray(payload?.lines) ? payload.lines : [];
};

const fetchGitBlameLines = async (
  filePath: string,
  line?: number,
): Promise<BlameInfo[]> => {
  if (!filePath) {
    return [];
  }

  if (isTauri()) {
    const { invoke } = await tauriImport("@tauri-apps/api/tauri");
    const payload = await invoke("get_git_file_blame", {
      filePath,
      line,
    }) as GitBlameResponsePayload;

    return normalizeBlameLines(payload);
  }

  const response = await fetch(
    `${resolveApiUrl("/api/git/file-blame")}?path=${encodeURIComponent(filePath)}${line ? `&line=${line}` : ""}`,
    { cache: "no-store" },
  );

  if (!response.ok) {
    throw new Error(`git blame request failed: ${response.status}`);
  }

  const payload = await response.json() as GitBlameResponsePayload;
  return normalizeBlameLines(payload);
};

/**
 * Default {@link GitBlameProvider} implementation. Results and in-flight
 * requests are cached per file, while an index keeps cursor-line lookups O(1).
 */
export const createGitBlameProvider = (): GitBlameProvider => {
  const fileCache = new Map<string, Promise<Map<number, BlameInfo>>>();
  const lineCache = new Map<string, Map<number, Promise<BlameInfo | null>>>();

  const getBlameIndex = (path: string): Promise<Map<number, BlameInfo>> => {
    const existing = fileCache.get(path);
    if (existing) {
      return existing;
    }

    const request = fetchGitBlameLines(path).then((lines) => {
      return new Map(lines.map((entry) => [entry.line, entry]));
    });
    fileCache.set(path, request);

    request.catch(() => {
      if (fileCache.get(path) === request) {
        fileCache.delete(path);
      }
    });

    return request;
  };

  return {
    async blameFile(path: string): Promise<BlameInfo[]> {
      return [...(await getBlameIndex(path)).values()];
    },

    async blameLine(path: string, line: number): Promise<BlameInfo | null> {
      const fullFileRequest = fileCache.get(path);
      if (fullFileRequest) {
        return (await fullFileRequest).get(line) ?? null;
      }

      const cachedLines = lineCache.get(path);
      const existing = cachedLines?.get(line);
      if (existing) {
        return existing;
      }

      const request = fetchGitBlameLines(path, line)
        .then((lines) => lines[0] ?? null);
      const requests = cachedLines ?? new Map<number, Promise<BlameInfo | null>>();
      requests.set(line, request);
      lineCache.set(path, requests);

      request.catch(() => {
        if (lineCache.get(path)?.get(line) === request) {
          lineCache.get(path)?.delete(line);
        }
      });

      return request;
    },

    async showCommit(path: string, commit: string): Promise<string> {
      if (!path || !commit) {
        return "";
      }

      if (isTauri()) {
        const { invoke } = await tauriImport("@tauri-apps/api/tauri");
        const content = await invoke("get_git_show_commit", {
          filePath: path,
          commit,
        }) as string;

        return content ?? "";
      }

      const response = await fetch(
        `${resolveApiUrl("/api/git/show-commit")}?path=${encodeURIComponent(path)}&commit=${encodeURIComponent(commit)}`,
        { cache: "no-store" },
      );

      if (!response.ok) {
        throw new Error(`git show request failed: ${response.status}`);
      }

      const payload = await response.json() as { content?: string };
      return payload.content ?? "";
    },

    invalidate(path: string): void {
      fileCache.delete(path);
      lineCache.delete(path);
    },
  };
};

export const gitBlameProvider: GitBlameProvider = createGitBlameProvider();
