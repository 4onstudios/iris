import { extensionManager } from "./extensionManager";
import { coreLsp, serverManager } from "./lsp";

export const ideCore = {
  lspManager: coreLsp,
  serverManager,
  extensionManager,
};

export { extensionManager, coreLsp as lspManager, serverManager };

export default ideCore;