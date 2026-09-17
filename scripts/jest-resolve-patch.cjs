const fs = require("node:fs");
const path = require("node:path");
const { fileURLToPath } = require("node:url");

const Resolver = require("jest-resolve").default;
const originalFindNodeModule = Resolver.findNodeModule.bind(Resolver);

function tryFileVariants(basePath, extensions) {
  if (fs.existsSync(basePath) && fs.statSync(basePath).isFile()) {
    return basePath;
  }

  for (const extension of extensions) {
    const candidate = `${basePath}${extension}`;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }

  if (fs.existsSync(basePath) && fs.statSync(basePath).isDirectory()) {
    for (const extension of extensions) {
      const candidate = path.join(basePath, `index${extension}`);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    }
  }

  // ESM-style TS sources sometimes import with an explicit ".js"/".mjs"/".cjs"
  // extension that actually refers to a sibling ".ts"/".tsx" source file (the
  // extension is only correct once compiled). If basePath itself doesn't
  // exist, retry after stripping a trailing JS-family extension so those
  // imports still resolve under Jest/babel-jest.
  const jsLikeExtensionMatch = /\.(m|c)?js$/.exec(basePath);
  if (jsLikeExtensionMatch) {
    const strippedPath = basePath.slice(0, -jsLikeExtensionMatch[0].length);
    const resolved = tryFileVariants(strippedPath, extensions);
    if (resolved) {
      return resolved;
    }
  }

  return null;
}

Resolver.findNodeModule = function findNodeModule(request, options = {}) {
  const basedir = options.basedir || process.cwd();
  const extensions = options.extensions || [
    ".js",
    ".jsx",
    ".ts",
    ".tsx",
    ".mjs",
    ".cjs",
    ".json",
  ];

  try {
    if (request.startsWith("file://")) {
      const filePath = fileURLToPath(request);
      if (fs.existsSync(filePath)) {
        return filePath;
      }
    }

    if (path.isAbsolute(request) && fs.existsSync(request)) {
      return request;
    }

    if (request.startsWith(".") || request.startsWith("/")) {
      const resolvedPath = path.resolve(basedir, request);
      const matchedPath = tryFileVariants(resolvedPath, extensions);
      if (matchedPath) {
        return matchedPath;
      }
    }

    return require.resolve(request, {
      paths: [basedir, process.cwd()],
    });
  } catch {
    return originalFindNodeModule(request, options);
  }
};
