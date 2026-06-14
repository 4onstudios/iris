import { eventBus, Events } from "../eventBus";

export const openDefinitionLocation = (
  currentFilePath: string,
  targetPath: string,
  targetLine: number,
  emit: typeof eventBus.emit = eventBus.emit.bind(eventBus),
) => {
  if (!targetPath) return;

  const normalizePath = (value: string) => {
    const withoutUri = value.replace(/^file:\/\//, "");
    const decoded = (() => {
      try {
        return decodeURIComponent(withoutUri);
      } catch {
        return withoutUri;
      }
    })();
    return decoded.replace(/\\/g, "/");
  };

  const normalizedCurrent = normalizePath(currentFilePath);
  const normalizedTarget = normalizePath(targetPath);

  if (normalizedTarget !== normalizedCurrent) {
    emit(Events.OPEN_FILE_BY_PATH, { path: normalizedTarget, allowOutsideWorkspace: true });
  }

  setTimeout(() => {
    emit(Events.EDITOR_SCROLL_TO_LINE, { line: targetLine, file: normalizedTarget });
  }, 250);
};