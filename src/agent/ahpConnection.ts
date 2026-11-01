import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { Router, type RequestHandler } from "express";
import { getAhpConfig, testAhpConnection, type AhpConfig } from "./ahpClient";

export const createAhpConnectionStore = (
  filePath = path.join(os.homedir(), ".iris", "ahp-connection.json"),
  env: NodeJS.ProcessEnv = process.env,
) => {
  let pendingMutation = Promise.resolve();
  const serializeMutation = <T>(mutation: () => Promise<T>): Promise<T> => {
    const result = pendingMutation.then(mutation);
    pendingMutation = result.then(() => undefined, () => undefined);
    return result;
  };
  const status = async () => {
    const configured = getAhpConfig(env);
    if (configured) return { source: "environment" as const, config: configured };
    let raw: string;
    try {
      raw = await fs.readFile(filePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { source: "default" as const, config: null };
      throw new Error("Unable to read the saved AHP connection.");
    }
    const saved = JSON.parse(raw);
    if (typeof saved?.url !== "string" || (saved.provider !== undefined && typeof saved.provider !== "string")) {
      throw new Error("The saved AHP connection is invalid.");
    }
    const config = getAhpConfig({ IRIS_AHP_URL: saved.url, IRIS_AHP_PROVIDER: saved.provider });
    if (!config) throw new Error("The saved AHP connection is invalid.");
    return { source: "settings" as const, config };
  };
  const assertEditable = () => {
    if (getAhpConfig(env)) throw new Error("This connection is managed by IRIS_AHP_URL. Remove that environment setting before changing it here.");
  };
  return {
    status,
    connect(input: unknown) {
      return serializeMutation(async () => {
        assertEditable();
        if (!input || typeof input !== "object") throw new Error("Enter an AHP host URL.");
        const { url, provider } = input as Partial<AhpConfig>;
        if (typeof url !== "string" || !url.trim()) throw new Error("Enter an AHP host URL.");
        if (provider !== undefined && typeof provider !== "string") throw new Error("Provider must be a string.");
        const config = getAhpConfig({ IRIS_AHP_URL: url, IRIS_AHP_PROVIDER: provider })!;
        try {
          await testAhpConnection(config);
        } catch {
          throw new Error("Could not complete the AHP handshake. Check the host, credentials, and protocol version.");
        }
        const temporaryPath = `${filePath}.${crypto.randomUUID()}.tmp`;
        try {
          await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
          await fs.writeFile(temporaryPath, JSON.stringify(config), { mode: 0o600, flag: "wx" });
          await fs.rename(temporaryPath, filePath);
        } finally {
          await fs.rm(temporaryPath, { force: true });
        }
        return status();
      });
    },
    disconnect() {
      return serializeMutation(async () => {
        assertEditable();
        await fs.rm(filePath, { force: true });
        return status();
      });
    },
  };
};

export const createAhpConnectionRouter = (
  store: ReturnType<typeof createAhpConnectionStore>,
  authenticate: RequestHandler,
) => {
  const router = Router();
  router.use(authenticate);
  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  router.get("/", async (_req, res) => {
    try {
      res.json({ success: true, ...await store.status() });
    } catch {
      res.status(500).json({ success: false, error: "Unable to read the AHP connection." });
    }
  });
  router.put("/", async (req, res) => {
    try {
      res.json({ success: true, ...await store.connect(req.body) });
    } catch (error) {
      res.status(400).json({ success: false, error: error instanceof Error ? error.message : "Unable to connect to AHP." });
    }
  });
  router.delete("/", async (_req, res) => {
    try {
      res.json({ success: true, ...await store.disconnect() });
    } catch (error) {
      res.status(400).json({ success: false, error: error instanceof Error ? error.message : "Unable to disconnect AHP." });
    }
  });
  return router;
};

export const createAhpChatAuth = (
  store: Pick<ReturnType<typeof createAhpConnectionStore>, "status">,
  authenticate: RequestHandler,
): RequestHandler => async (req, res, next) => {
  if (req.body?.useLegacyApi === true || req.body?.useAcp === false) {
    next();
    return;
  }
  try {
    const { config } = await store.status();
    if (req.aborted || res.destroyed || res.writableEnded) return;
    res.locals.ahpConfig = config || undefined;
    if (config) {
      authenticate(req, res, next);
      return;
    }
    next();
  } catch (error) {
    if (req.aborted || res.destroyed || res.writableEnded) return;
    res.status(400).json({ success: false, error: error instanceof Error ? error.message : "Unable to read the AHP connection." });
  }
};
