import fs from "fs";
import path from "path";

describe("chat edit-session event wiring", () => {
  const chatBotPath = path.join(process.cwd(), "src/containers/ChatBot.tsx");
  const appPath = path.join(process.cwd(), "src/routes/App.tsx");

  const chatBotSource = fs.readFileSync(chatBotPath, "utf8");
  const appSource = fs.readFileSync(appPath, "utf8");

  it("wires Keep/Undo buttons to command handlers", () => {
    expect(chatBotSource).toMatch(/className="chatbot-edit-session-button keep"[\s\S]*?onClick=\{handleComposerKeepAllCommand\}/);
    expect(chatBotSource).toMatch(/className="chatbot-edit-session-button undo"[\s\S]*?onClick=\{handleComposerUndoAllCommand\}/);
    expect(chatBotSource).toMatch(/className="chatbot-edit-session-file-undo"[\s\S]*?onClick=\{\(\) => handleComposerUndoFile\(file\.filePath\)\}/);
  });

  it("command handlers emit keep-all/undo-all events", () => {
    expect(chatBotSource).toMatch(/const handleComposerKeepAllCommand = useCallback\(\(\) => \{[\s\S]*?eventBus\.emit\(Events\.CHAT_KEEP_ALL_CHANGES/);
    expect(chatBotSource).toMatch(/const handleComposerUndoAllCommand = useCallback\(\(\) => \{[\s\S]*?eventBus\.emit\(Events\.CHAT_UNDO_ALL_CHANGES/);
    expect(chatBotSource).toMatch(/const handleComposerUndoFile = useCallback\([\s\S]*?eventBus\.emit\(Events\.CHAT_UNDO_CHANGE/);
  });

  it("subscribes keep-all/undo-all events to execution handlers", () => {
    expect(chatBotSource).toMatch(/eventBus\.subscribe\(Events\.CHAT_KEEP_ALL_CHANGES, \(\) => \{[\s\S]*?handleComposerKeepAll\(\)/);
    expect(chatBotSource).toMatch(/eventBus\.subscribe\(Events\.CHAT_UNDO_ALL_CHANGES, \(\) => \{[\s\S]*?handleComposerUndoAll\(\)/);
  });

  it("keeps hunk actions separate from keep-all/undo-all events", () => {
    expect(appSource).toMatch(/onAcceptHunk=\{\(hunkId, sessionVersion\) =>[\s\S]*?CHAT_KEEP_CHANGE[\s\S]*?resolveDiffEditorHunk\([\s\S]*?"accept"/);
    expect(appSource).toMatch(/onRejectHunk=\{\(hunkId, sessionVersion\) =>[\s\S]*?CHAT_UNDO_CHANGE[\s\S]*?resolveDiffEditorHunk\([\s\S]*?"reject"/);

    // Ensure hunk handlers do not emit bulk keep-all/undo-all events directly.
    expect(appSource).not.toMatch(/onAcceptHunk[\s\S]*?CHAT_KEEP_ALL_CHANGES/);
    expect(appSource).not.toMatch(/onRejectHunk[\s\S]*?CHAT_UNDO_ALL_CHANGES/);
  });

  it("emits per-hunk and file-resolved events from hunk resolver", () => {
    expect(appSource).toMatch(/eventBus\.emit\(Events\.CHAT_HUNK_RESOLVED/);
    expect(appSource).toMatch(/eventBus\.emit\(Events\.CHAT_FILE_RESOLVED/);
  });
});
