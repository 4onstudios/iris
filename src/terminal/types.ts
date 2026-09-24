export type TerminalContext = {
  workingDirectory?: string;
  lastCommand?: string;
  lastCommandOutput?: string;
  selectedText?: string;
};

export type TerminalContextProvider = {
  getTerminalContext: () => TerminalContext;
};
