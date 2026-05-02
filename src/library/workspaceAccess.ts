const normalizePath = (input: string): string => {
  const value = input.replace(/\\/g, "/");
  const hasLeadingSlash = value.startsWith("/");
  const segments = value.split("/");
  const normalized: string[] = [];

  for (const segment of segments) {
    if (!segment || segment === ".") {
      continue;
    }

    if (segment === "..") {
      if (normalized.length > 0 && normalized[normalized.length - 1] !== "..") {
        normalized.pop();
      } else if (!hasLeadingSlash) {
        normalized.push(segment);
      }
      continue;
    }

    normalized.push(segment);
  }

  const joined = normalized.join("/");
  if (!joined) {
    return hasLeadingSlash ? "/" : ".";
  }

  return hasLeadingSlash ? `/${joined}` : joined;
};

export const isPathWithinRoot = (targetPath: string, rootPath: string): boolean => {
  const normalizedTarget = normalizePath(targetPath);
  const normalizedRoot = normalizePath(rootPath);

  if (normalizedRoot === ".") {
    return normalizedTarget === ".";
  }

  if (normalizedRoot === "/") {
    return normalizedTarget.startsWith("/");
  }

  return (
    normalizedTarget === normalizedRoot ||
    normalizedTarget.startsWith(`${normalizedRoot}/`)
  );
};

export const isPathWithinHomeDirectory = (
  targetPath: string,
  homePath: string,
): boolean => isPathWithinRoot(targetPath, homePath);