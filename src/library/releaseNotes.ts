export const RELEASE_NOTES_TAB_PREFIX = "release://";
export const RELEASE_NOTES_STORAGE_KEY = "iris.lastSeenVersion";

export type GitHubRelease = {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
};

export const isReleaseNotesTabPath = (path?: string | null): boolean =>
  typeof path === "string" && path.startsWith(RELEASE_NOTES_TAB_PREFIX);

const sanitizeVersionForPath = (version: string): string =>
  version.trim().replace(/[^a-zA-Z0-9._-]/g, "-");

export const buildReleaseNotesTabPath = (version: string): string =>
  `${RELEASE_NOTES_TAB_PREFIX}${sanitizeVersionForPath(version)}.md`;

export const normalizeVersionTag = (version: string): string => {
  const trimmed = version.trim();
  if (!trimmed) return "";
  return trimmed.startsWith("v") ? trimmed : `v${trimmed}`;
};

export const stripVersionPrefix = (version: string): string =>
  version.trim().replace(/^v/i, "");

export const isSameReleaseVersion = (a: string, b: string): boolean =>
  stripVersionPrefix(a) === stripVersionPrefix(b);

export const buildReleaseTagCandidates = (version: string): string[] => {
  const trimmed = version.trim();
  if (!trimmed) {
    return [];
  }

  const normalized = normalizeVersionTag(trimmed);
  const plain = stripVersionPrefix(trimmed);

  return Array.from(new Set([trimmed, normalized, plain].filter(Boolean)));
};

const formatPublishedDate = (value?: string): string | null => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toISOString().slice(0, 10);
};

export const buildReleaseNotesMarkdown = (
  release: GitHubRelease,
  currentVersion: string,
): string => {
  const tag = release.tag_name?.trim() || normalizeVersionTag(currentVersion);
  const title = release.name?.trim() || `Iris ${tag}`;
  const body = release.body?.trim() || "No release notes were published for this version.";
  const url = release.html_url?.trim() || "https://github.com/osimuka/iris/releases";
  const published = formatPublishedDate(release.published_at);

  const lines = [
    `# ${title}`,
    "Show release notes after an update",
    "",
    `[View online](${url})`,
    "",
    "---",
    published ? `Last updated: ${published}` : null,
    "",
    `Welcome to the ${tag} release of Iris.`,
    "",
    "Happy Coding!",
    "",
    "---",
    "",
    body,
    "",
  ];

  return lines.filter((line) => line !== null).join("\n");
};
