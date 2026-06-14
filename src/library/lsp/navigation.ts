import { eventBus, Events } from "../eventBus";

export const openDefinitionLocation = (
  currentFilePath: string,
  targetPath: string,
  targetLine: number,
  emit: typeof eventBus.emit = eventBus.emit.bind(eventBus),
) => {
  if (!targetPath) return;

  if (targetPath !== currentFilePath) {
    emit(Events.OPEN_FILE_BY_PATH, { path: targetPath, allowOutsideWorkspace: true });
  }

  setTimeout(() => {
    emit(Events.EDITOR_SCROLL_TO_LINE, { line: targetLine, file: targetPath });
  }, 200);
};