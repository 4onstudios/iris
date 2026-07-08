#!/usr/bin/env node

import { execFileSync } from "node:child_process";

const HOOKS_PATH = ".githooks";

const runGit = (args) =>
  execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

const tryRunGit = (args) => {
  try {
    return runGit(args);
  } catch {
    return "";
  }
};

const main = () => {
  try {
    const insideWorkTree = runGit(["rev-parse", "--is-inside-work-tree"]);
    if (insideWorkTree !== "true") {
      return;
    }

    const currentHooksPath = tryRunGit([
      "config",
      "--local",
      "--get",
      "core.hooksPath",
    ]);
    if (currentHooksPath === HOOKS_PATH) {
      return;
    }

    execFileSync("git", ["config", "--local", "core.hooksPath", HOOKS_PATH], {
      stdio: ["ignore", "ignore", "ignore"],
    });
  } catch {
    // Silently ignore when git is unavailable or repo config is inaccessible.
  }
};

main();
