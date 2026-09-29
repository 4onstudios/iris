import fs from "node:fs";
import path from "node:path";

const realPathOrNearestAncestor = (candidate: string): string | null => {
  let current = candidate;
  const trailing: string[] = [];

  for (;;) {
    try {
      const real = fs.realpathSync(current);
      return trailing.length > 0 ? path.join(real, ...trailing.reverse()) : real;
    } catch {
      try {
        if (fs.lstatSync(current).isSymbolicLink()) {
          return null;
        }
      } catch {
        // Keep walking until the nearest existing ancestor is found.
      }
      const parent = path.dirname(current);
      if (parent === current) {
        return null;
      }
      trailing.push(path.basename(current));
      current = parent;
    }
  }
};

export const isPathInsideWorkspace = (candidate: string, workspace: string): boolean => {
  if (!candidate || !workspace) {
    return false;
  }

  const resolvedWorkspace = realPathOrNearestAncestor(path.resolve(workspace));
  if (!resolvedWorkspace) {
    return false;
  }

  const root = path.parse(candidate).root;
  let resolvedCandidate: string | null = root || resolvedWorkspace;
  for (const component of candidate.slice(root.length).split(path.sep)) {
    if (!component || component === ".") {
      continue;
    }
    if (component === "..") {
      resolvedCandidate = path.dirname(resolvedCandidate);
    } else {
      resolvedCandidate = realPathOrNearestAncestor(path.join(resolvedCandidate, component));
      if (!resolvedCandidate) {
        return false;
      }
    }
  }

  return (
    resolvedCandidate === resolvedWorkspace ||
    resolvedCandidate.startsWith(`${resolvedWorkspace}${path.sep}`)
  );
};
