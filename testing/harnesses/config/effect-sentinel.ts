import { spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { createRequire, syncBuiltinESMExports } from "node:module";

import type { ConfigEffectSentinelObservation } from "@testing/harnesses/config/effect-boundary";

const CANARY_PATH = "/config-handler-effect-sentinel-canary";
const CHILD_PROCESS_METHODS = ["exec", "execFile", "fork", "spawn", "execSync", "execFileSync", "spawnSync"] as const;
const FILESYSTEM_METHODS = [
  "appendFile",
  "chmod",
  "chown",
  "copyFile",
  "cp",
  "link",
  "mkdir",
  "mkdtemp",
  "open",
  "rename",
  "rm",
  "symlink",
  "truncate",
  "unlink",
  "writeFile",
] as const;
const FILESYSTEM_SYNC_METHODS = [
  "appendFileSync",
  "chmodSync",
  "chownSync",
  "copyFileSync",
  "cpSync",
  "createWriteStream",
  "linkSync",
  "mkdirSync",
  "mkdtempSync",
  "openSync",
  "renameSync",
  "rmSync",
  "symlinkSync",
  "truncateSync",
  "unlinkSync",
  "writeFileSync",
] as const;

type MutableBuiltin = Record<string, unknown>;

const requireBuiltin = createRequire(import.meta.url);
const childProcess = requireBuiltin("node:child_process") as MutableBuiltin;
const filesystem = requireBuiltin("node:fs") as MutableBuiltin;
const filesystemPromises = requireBuiltin("node:fs/promises") as MutableBuiltin;
const attemptedEffects: string[] = [];
const restorers: Array<() => void> = [];

function trapMethod(target: MutableBuiltin, method: string, owner: string): void {
  const original = target[method];
  if (typeof original !== "function") {
    throw new Error(`Missing ${owner}.${method} effect sentinel target`);
  }
  target[method] = (..._args: readonly unknown[]) => {
    const effect = `${owner}.${method}`;
    attemptedEffects.push(effect);
    throw new Error(`${effect} called by config handler`);
  };
  restorers.push(() => {
    target[method] = original;
  });
}

function installEffectTraps(): void {
  for (const method of CHILD_PROCESS_METHODS) trapMethod(childProcess, method, "node:child_process");
  for (const method of FILESYSTEM_METHODS) trapMethod(filesystemPromises, method, "node:fs/promises");
  for (const method of FILESYSTEM_SYNC_METHODS) trapMethod(filesystem, method, "node:fs");
  syncBuiltinESMExports();
}

function restoreEffectTraps(): void {
  for (const restore of restorers.reverse()) restore();
  syncBuiltinESMExports();
}

async function observeCaughtAttempts(): Promise<readonly string[]> {
  try {
    await writeFile(CANARY_PATH, CANARY_PATH);
  } catch {
    // The trap records the attempt before the simulated denial is caught.
  }
  try {
    spawnSync(process.execPath, ["--version"]);
  } catch {
    // The trap records the attempt before the simulated denial is caught.
  }
  const observed = [...attemptedEffects];
  attemptedEffects.length = 0;
  return observed;
}

const { observeHandlerEnvironment } = await import("@testing/harnesses/config/cli");

async function observeConfigHandlerEffects(): Promise<ConfigEffectSentinelObservation> {
  installEffectTraps();
  try {
    const probeAttemptedEffects = await observeCaughtAttempts();
    const { changedEnvironmentKeys, handlerErrors } = await observeHandlerEnvironment();
    return {
      changedEnvironmentKeys,
      handlerAttemptedEffects: [...attemptedEffects],
      handlerErrors,
      probeAttemptedEffects,
    };
  } finally {
    restoreEffectTraps();
  }
}

console.log(JSON.stringify(await observeConfigHandlerEffects()));
