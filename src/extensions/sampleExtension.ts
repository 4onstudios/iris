import { defineExtension } from "@4onstudios/iris-extensions";
import type { ExtensionManifest } from "@4onstudios/iris-extensions";

export const manifest = {
  id: "iris.documentInfo",
  name: "Document Info",
  version: "1.0.0",
  apiVersion: 1,
  permissions: ["editor.read", "terminal.create"],
  contributes: {
    commands: [
      { id: "iris.documentInfo.show", title: "Show Document Info", category: "Editor" },
      { id: "iris.documentInfo.terminal", title: "Open Extension Terminal", category: "Terminal" },
    ],
  },
} satisfies ExtensionManifest;

export default defineExtension({
  activate(_context, api) {
    api.commands.registerCommand("iris.documentInfo.show", async () => {
      const document = await api.editor.getActiveDocument();
      if (!document) return api.window.showMessage("Open a text file to see document info.");
      const lines = document.text.split(/\r\n|\r|\n/).length;
      await api.window.showMessage(`${document.languageId}: ${lines} lines, ${document.text.length} characters`);
    });
    api.commands.registerCommand("iris.documentInfo.terminal", async () => {
      const terminal = await api.terminals.createTerminal({ name: "Document Info" });
      terminal.show();
    });
  },
});
