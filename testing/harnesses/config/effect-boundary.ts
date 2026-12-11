/**
 * The config handlers run in a child process whose file-system writes and subprocess starts are
 * trapped, the real boundary the in-process handler observation stands in for at level 1.
 *
 * @module harnesses/config/effect-boundary
 */

import { execa } from "execa";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { NODE_EXECUTABLE } from "@testing/harnesses/constants";

const EFFECT_SENTINEL_FILE = "effect-sentinel.ts";

/** The effects the sentinel attempts itself, which its traps must record. */
export const CONFIG_EFFECT_SENTINEL_PROBE_EFFECTS = [
  "node:fs/promises.writeFile",
  "node:child_process.spawnSync",
] as const;

export type ConfigEffectSentinelObservation = {
  readonly changedEnvironmentKeys: readonly string[];
  readonly handlerAttemptedEffects: readonly string[];
  readonly handlerErrors: readonly string[];
  readonly probeAttemptedEffects: readonly string[];
};

/** Runs every config handler in the trapped child process and reports each effect it attempted. */
export async function observeHandlerEffects(): Promise<ConfigEffectSentinelObservation> {
  const sentinelPath = join(dirname(fileURLToPath(import.meta.url)), EFFECT_SENTINEL_FILE);
  const { stdout } = await execa(
    NODE_EXECUTABLE,
    ["--no-warnings", "--permission", "--allow-fs-read=*", "--allow-worker", "--import", "tsx", sentinelPath],
    { env: { TSX_DISABLE_CACHE: "1" } },
  );
  return JSON.parse(stdout) as ConfigEffectSentinelObservation;
}
