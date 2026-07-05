export const getSourceDisplayPath = (
  filePath: string,
  sourceRepoRoot: string,
): string => {
  if (!sourceRepoRoot) {
    return filePath;
  }

  const normalizedRoot = sourceRepoRoot.replace(/\\/g, "/").replace(/\/+$/, "");
  const normalizedFilePath = filePath.replace(/\\/g, "/");

  if (normalizedFilePath === normalizedRoot) {
    return "";
  }

  const prefix = `${normalizedRoot}/`;
  if (normalizedFilePath.startsWith(prefix)) {
    return normalizedFilePath.slice(prefix.length);
  }

  return filePath;
};
