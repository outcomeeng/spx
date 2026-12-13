/**
 * Spawns the host-free harness probe in a real OS subprocess whose `PATH` points to an empty
 * directory and whose environment contains no host multiplexer or agent identity variables.
 *
 * @module harnesses/agent-environment/host-free-env
 */

import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { DEFAULT_CONFIG_FILENAME } from "@/config/index";
import type { Config } from "@/config/types";
import {
  HOST_FREE_PROBE_PATH,
  type HostFreeProbeInput,
  type HostFreeProbeResult,
} from "@testing/harnesses/agent-environment/host-free-probe";

const execFileAsync = promisify(execFile);
const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const TEMP_PREFIX = "spx-host-free-";
const JSON_INDENT = 2;

export interface HostFreeExecutionResult {
  readonly exitCode: number;
  readonly stderr: string;
  readonly result?: HostFreeProbeResult;
}

/**
 * Executes the host-free harness probe against real temporary directories in a stripped child
 * process with an empty `PATH` directory and no host multiplexer environment variables.
 */
export async function runInHostFreeEnvironment(
  productConfig: Config,
  sessionToken: string,
): Promise<HostFreeExecutionResult> {
  const tempRoot = mkdtempSync(join(tmpdir(), TEMP_PREFIX));
  try {
    const emptyPathDir = join(tempRoot, "empty-path");
    const tempHomeDir = join(tempRoot, "home");
    const defaultProductDir = join(tempRoot, "default-product");
    const configuredProductDir = join(tempRoot, "configured-product");
    const inputPath = join(tempRoot, "probe-input.json");

    mkdirSync(emptyPathDir, { recursive: true });
    mkdirSync(tempHomeDir, { recursive: true });
    mkdirSync(defaultProductDir, { recursive: true });
    mkdirSync(configuredProductDir, { recursive: true });

    writeFileSync(
      join(configuredProductDir, DEFAULT_CONFIG_FILENAME),
      `${JSON.stringify(productConfig, null, JSON_INDENT)}\n`,
      "utf8",
    );

    const probeInput: HostFreeProbeInput = {
      defaultProductDir,
      configuredProductDir,
      sessionToken,
    };
    writeFileSync(inputPath, `${JSON.stringify(probeInput, null, JSON_INDENT)}\n`, "utf8");

    const env: NodeJS.ProcessEnv = {
      PATH: emptyPathDir,
      HOME: tempHomeDir,
    };

    try {
      const { stdout, stderr } = await execFileAsync(
        process.execPath,
        ["--import", "tsx", HOST_FREE_PROBE_PATH, inputPath],
        { cwd: REPO_ROOT, env },
      );
      return {
        exitCode: 0,
        stderr,
        result: JSON.parse(stdout) as HostFreeProbeResult,
      };
    } catch (error) {
      const failed = error as { readonly code?: number; readonly stderr?: string };
      return {
        exitCode: typeof failed.code === "number" ? failed.code : 1,
        stderr: failed.stderr ?? String(error),
      };
    }
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}
