/**
 * Matches values that already carry a URI scheme (e.g. "untitled://", "diff-file://"). Requires
 * "://" rather than a bare ":" so Windows drive letters (e.g. "C:/Users/...") aren't mistaken
 * for a scheme.
 */
const URI_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i;

export const hasUriScheme = (value: string): boolean => URI_SCHEME_PATTERN.test(value);

/**
 * Converts an absolute filesystem path into a canonical `file://` URI string, matching the
 * format Monaco's `Uri.file()` would produce. Values that already have a URI scheme (e.g. the
 * "untitled://" or "diff-file://" sentinels) are returned unchanged.
 */
export const toFileUri = (path: string): string => {
  if (hasUriScheme(path)) {
    return path;
  }

  const normalized = path.replace(/\\/g, "/");
  if (normalized.startsWith("//")) {
    return encodeURI(`file:${normalized}`).replace(/[?#]/g, (character) =>
      encodeURIComponent(character),
    );
  }
  const withLeadingSlash = normalized.startsWith("/") ? normalized : `/${normalized}`;
  return encodeURI(`file://${withLeadingSlash}`).replace(/[?#]/g, (character) =>
    encodeURIComponent(character),
  );
};
