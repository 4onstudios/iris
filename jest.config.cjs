module.exports = {
  testEnvironment: "jsdom",
  setupFiles: ["./tests/mocks/setupEnv.cjs"],
  setupFilesAfterEnv: ["./jest.setup.cjs"],
  transform: {
    "^.+\\.(mjs|cjs|js|jsx|ts|tsx)$": "babel-jest",
  },
  transformIgnorePatterns: [],
  testPathIgnorePatterns: [
    "<rootDir>/tests/dist/",
    "<rootDir>/(api|src)/.*?/dist/",
  ],
  moduleNameMapper: {
    "\\.(css|less|scss|sass)$": "<rootDir>/tests/mocks/styleMock.ts",
    "^react-markdown$": "<rootDir>/tests/mocks/react-markdown.tsx",
    "^remark-breaks$": "<rootDir>/tests/mocks/remark-plugin.ts",
    "^remark-gfm$": "<rootDir>/tests/mocks/remark-plugin.ts",
    "^shiki$": "<rootDir>/tests/mocks/shiki.ts",
  },
};
