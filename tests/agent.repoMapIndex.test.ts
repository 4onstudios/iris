import fs from "fs/promises";
import os from "os";
import path from "path";
import {
  clearRepoMapCache,
  findFilesViaRepoMap,
  rankFileCandidates,
} from "../src/agent/utils/repoMapIndex";

describe("repo map index ranking", () => {
  let tempRoot: string;

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "iris-repomap-"));
    clearRepoMapCache();
  });

  afterEach(async () => {
    clearRepoMapCache();
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it("prefers exact relative path matches", async () => {
    const target = path.join(tempRoot, "src", "agent", "index.tsx");
    const other = path.join(tempRoot, "src", "index.tsx");

    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.mkdir(path.dirname(other), { recursive: true });
    await fs.writeFile(target, "export const createCodingAgent = () => {};\n", "utf8");
    await fs.writeFile(other, "export const boot = () => {};\n", "utf8");

    const ranked = await rankFileCandidates(tempRoot, "src/agent/index.tsx", [other, target]);
    expect(ranked[0]).toBe(target);
  });

  it("uses symbol matches to rank ambiguous basename queries", async () => {
    const target = path.join(tempRoot, "src", "features", "auth", "index.ts");
    const other = path.join(tempRoot, "src", "features", "billing", "index.ts");

    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.mkdir(path.dirname(other), { recursive: true });
    await fs.writeFile(
      target,
      "export function AuthProvider() { return null; }\n",
      "utf8",
    );
    await fs.writeFile(
      other,
      "export function BillingProvider() { return null; }\n",
      "utf8",
    );

    const matches = await findFilesViaRepoMap(tempRoot, "AuthProvider index", 5);
    expect(matches[0]).toBe(target);
  });
});
