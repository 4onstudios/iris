type LspPosition = {
  line: number;
  character: number;
};

type LspRange = {
  start: LspPosition;
  end: LspPosition;
};

type LspTextEdit = {
  range?: LspRange;
  newText?: string;
  startLine?: number;
  startCharacter?: number;
  endLine?: number;
  endCharacter?: number;
};

export type MonacoEdit = {
  startLine: number;
  startCharacter: number;
  endLine: number;
  endCharacter: number;
  newText: string;
};

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export const normalizeFormattingEdits = (rawEdits: unknown): MonacoEdit[] => {
  if (!Array.isArray(rawEdits)) {
    return [];
  }

  return rawEdits
    .map((raw) => raw as LspTextEdit)
    .map((edit) => {
      if (edit.range && isNumber(edit.range.start?.line) && isNumber(edit.range.start?.character) && isNumber(edit.range.end?.line) && isNumber(edit.range.end?.character)) {
        return {
          startLine: edit.range.start.line + 1,
          startCharacter: edit.range.start.character + 1,
          endLine: edit.range.end.line + 1,
          endCharacter: edit.range.end.character + 1,
          newText: typeof edit.newText === "string" ? edit.newText : "",
        };
      }

      if (
        isNumber(edit.startLine) &&
        isNumber(edit.startCharacter) &&
        isNumber(edit.endLine) &&
        isNumber(edit.endCharacter)
      ) {
        return {
          startLine: edit.startLine,
          startCharacter: edit.startCharacter,
          endLine: edit.endLine,
          endCharacter: edit.endCharacter,
          newText: typeof edit.newText === "string" ? edit.newText : "",
        };
      }

      return null;
    })
    .filter((edit): edit is MonacoEdit => edit !== null);
};
