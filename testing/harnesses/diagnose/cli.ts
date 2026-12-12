/**
 * Diagnose CLI test harness — builds one shared temporary workspace holding the
 * manifest and config directory the L2 CLI boundary scenarios read, and invokes
 * the built `spx diagnose` CLI subprocess against them.
 *
 * @module testing/harnesses/diagnose/cli
 */

import fc from "fast-check";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { execa } from "execa";

import { DEFAULT_CONFIG_FILENAME } from "@/config/index";
import { DIAGNOSE_CONFIG_FIELDS, DIAGNOSE_SECTION } from "@/domains/diagnose/config";
import { CHECK_NAME } from "@/domains/diagnose/manifest";
import { DIAGNOSE_CLI } from "@/interfaces/cli/diagnose";
import { arbitrarySpxFloor } from "@testing/generators/diagnose/manifest";
import { CLI_PATH, NODE_EXECUTABLE } from "@testing/harnesses/constants";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";

export interface DiagnoseCliRun {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

export interface SharedDiagnoseWorkspace {
  readonly spxReachabilityManifest: string;
  readonly spxFloor: string;
  readonly configuredDir: string;
  readonly configuredFloor: string;
  dispose(): Promise<void>;
}

const DIAGNOSE_TEMP_PREFIX = "diagnose-cli-";
const CONFIGURED_FLOOR = "0.0.0";

export async function runDiagnoseCli(
  args: readonly string[],
  options?: { readonly env?: NodeJS.ProcessEnv; readonly cwd?: string },
): Promise<DiagnoseCliRun> {
  const result = await execa(NODE_EXECUTABLE, [CLI_PATH, DIAGNOSE_CLI.COMMAND, ...args], {
    reject: false,
    extendEnv: options?.env === undefined,
    env: options?.env,
    cwd: options?.cwd,
  });
  return { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode ?? 1 };
}

/** Builds one shared temporary workspace containing the manifest and config fixtures needed by the diagnose L2 boundary suite. */
export async function createSharedDiagnoseWorkspace(): Promise<SharedDiagnoseWorkspace> {
  const root = await createTempDir(DIAGNOSE_TEMP_PREFIX);
  try {
    const [spxFloor] = fc.sample(arbitrarySpxFloor(), { numRuns: 1, seed: 7 });
    const spxReachabilityManifest = join(root, "spx-reachability.json");
    const configuredDir = join(root, "configured");

    await mkdir(configuredDir, { recursive: true });

    const configuredConfig = [
      `${DIAGNOSE_SECTION}:`,
      `  ${DIAGNOSE_CONFIG_FIELDS.SPX_FLOOR}: "${CONFIGURED_FLOOR}"`,
      `  ${DIAGNOSE_CONFIG_FIELDS.CHECKS}: ["${CHECK_NAME.SPX_REACHABILITY}"]`,
    ].join("\n");

    await Promise.all([
      writeFile(
        spxReachabilityManifest,
        JSON.stringify({ checks: [CHECK_NAME.SPX_REACHABILITY], spx_floor: spxFloor }),
      ),
      writeFile(join(configuredDir, DEFAULT_CONFIG_FILENAME), `${configuredConfig}\n`),
    ]);

    return {
      spxReachabilityManifest,
      spxFloor,
      configuredDir,
      configuredFloor: CONFIGURED_FLOOR,
      dispose: () => removeTempDir(root),
    };
  } catch (error) {
    await removeTempDir(root);
    throw error;
  }
}
