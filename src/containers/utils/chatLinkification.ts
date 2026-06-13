const FILE_EXTENSIONS = [
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "py",
  "java",
  "kt",
  "go",
  "rs",
  "rb",
  "php",
  "c",
  "cc",
  "cpp",
  "h",
  "hpp",
  "cs",
  "swift",
  "html",
  "css",
  "scss",
  "json",
  "yaml",
  "yml",
  "md",
  "mdx",
  "sql",
  "sh",
  "zsh",
  "toml",
  "xml",
];

const FILE_PATH_PATTERN = new RegExp(
  `(^|\\s|\\()([A-Za-z0-9_./-]+\\.(?:${FILE_EXTENSIONS.join("|")}))(?::(\\d+))?(#L(\\d+)(?:-L?(\\d+))?)?(?=$|\\s|[),.;:!?])`,
  "g",
);
const SYMBOL_IN_FILE_PATTERN = new RegExp(
  `(^|\\s|\\()([A-Za-z_$][A-Za-z0-9_$]*)\\s+(?:in|at)\\s+([A-Za-z0-9_./-]+\\.(?:${FILE_EXTENSIONS.join("|")}))(?::(\\d+))?(#L(\\d+)(?:-L?(\\d+))?)?(?=$|\\s|[),.;:!?])`,
  "g",
);

const FENCED_CODE_BLOCK_PATTERN = /```[\\s\\S]*?```/g;
const INLINE_CODE_PATTERN = /`[^`]*`/g;
const MARKDOWN_LINK_PATTERN = /\[[^\]]+\]\([^\)]+\)/g;

const applyPathLinkification = (segment: string): string => {
  const protectedLinks: string[] = [];
  const generatedSymbolLinks: string[] = [];
  const withPlaceholders = segment.replace(MARKDOWN_LINK_PATTERN, (match) => {
    const id = `__MD_LINK_${protectedLinks.length}__`;
    protectedLinks.push(match);
    return id;
  });

  const withSymbolPlaceholders = withPlaceholders.replace(
    SYMBOL_IN_FILE_PATTERN,
    (_match, leading, symbol, filePath, colonLine, hashLine, lineFromHash) => {
      const line = lineFromHash || colonLine;
      const target = line ? `${filePath}#L${line}` : filePath;
      const displayPath = hashLine
        ? `${filePath}${hashLine}`
        : colonLine
        ? `${filePath}:${colonLine}`
        : filePath;
      const markdownLink = `[${symbol} in ${displayPath}](${target})`;
      const id = `__SYM_LINK_${generatedSymbolLinks.length}__`;
      generatedSymbolLinks.push(markdownLink);
      return `${leading}${id}`;
    },
  );

  const linked = withSymbolPlaceholders.replace(
    FILE_PATH_PATTERN,
    (_match, leading, filePath, colonLine, hashLine, lineFromHash) => {
      const line = lineFromHash || colonLine;
      const target = line ? `${filePath}#L${line}` : filePath;
      const display = hashLine ? `${filePath}${hashLine}` : colonLine ? `${filePath}:${colonLine}` : filePath;
      return `${leading}[${display}](${target})`;
    },
  );

  const withSymbolsRestored = linked.replace(/__SYM_LINK_(\d+)__/g, (_match, idx) => {
    const index = Number.parseInt(idx, 10);
    return Number.isFinite(index) && generatedSymbolLinks[index]
      ? generatedSymbolLinks[index]
      : "";
  });

  return withSymbolsRestored.replace(/__MD_LINK_(\d+)__/g, (_match, idx) => {
    const index = Number.parseInt(idx, 10);
    return Number.isFinite(index) && protectedLinks[index] ? protectedLinks[index] : "";
  });
};

const splitAndProcess = (input: string, pattern: RegExp): string => {
  let output = "";
  let lastIndex = 0;

  for (const match of input.matchAll(pattern)) {
    if (typeof match.index !== "number") {
      continue;
    }

    const start = match.index;
    const end = start + match[0].length;
    output += applyPathLinkification(input.slice(lastIndex, start));
    output += match[0];
    lastIndex = end;
  }

  output += applyPathLinkification(input.slice(lastIndex));
  return output;
};

export const linkifyAssistantMarkdown = (input: string): string => {
  if (!input || typeof input !== "string") {
    return "";
  }

  let output = "";
  let lastFenceEnd = 0;

  for (const fenceMatch of input.matchAll(FENCED_CODE_BLOCK_PATTERN)) {
    if (typeof fenceMatch.index !== "number") {
      continue;
    }

    const fenceStart = fenceMatch.index;
    const fenceEnd = fenceStart + fenceMatch[0].length;
    const nonCodeSegment = input.slice(lastFenceEnd, fenceStart);
    output += splitAndProcess(nonCodeSegment, INLINE_CODE_PATTERN);
    output += fenceMatch[0];
    lastFenceEnd = fenceEnd;
  }

  const tail = input.slice(lastFenceEnd);
  output += splitAndProcess(tail, INLINE_CODE_PATTERN);

  return output;
};

export const parseWorkspaceFileLinkHref = (
  href: string | undefined,
): { path: string; line: number | null } | null => {
  if (!href || typeof href !== "string") {
    return null;
  }

  const trimmed = href.trim();
  if (!trimmed) {
    return null;
  }

  if (/^(https?:|mailto:|tel:)/i.test(trimmed)) {
    return null;
  }

  let path = decodeURIComponent(trimmed).replace(/^\.\//, "");
  let line: number | null = null;

  const hashMatch = path.match(/^(.*)#L(\d+)(?:C\d+)?(?:-L?\d+)?$/i);
  if (hashMatch) {
    path = hashMatch[1];
    line = Number.parseInt(hashMatch[2], 10);
  } else {
    const colonMatch = path.match(/^(.*):(\d+)$/);
    if (colonMatch) {
      path = colonMatch[1];
      line = Number.parseInt(colonMatch[2], 10);
    }
  }

  if (!path || /^(https?:|mailto:|tel:)/i.test(path)) {
    return null;
  }

  if (!/[./\\]/.test(path) || !/\.[A-Za-z0-9]+$/.test(path)) {
    return null;
  }

  return {
    path,
    line: Number.isFinite(line as number) ? line : null,
  };
};
