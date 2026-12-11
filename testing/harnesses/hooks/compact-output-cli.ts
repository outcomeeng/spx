/**
 * Level-2 harness that runs the built `spx hook run session-start` for the compact lifecycle
 * source against a real worktree.
 *
 * @module testing/harnesses/hooks/compact-output-cli
 */

import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { CONFIG_FILENAMES } from "@/config/index";
import { METHODOLOGY_CONFIG_FIELDS, METHODOLOGY_SECTION } from "@/config/methodology";
import { AGENT, HARNESS_ENVIRONMENT_CONFIG_FIELDS } from "@/domains/agent-environment/config";
import { HOOK_SESSION_START_PAYLOAD } from "@/domains/hooks/session-start";
import { HOOK_CLI } from "@/interfaces/cli/hook";
import { HOOK_EVENT } from "@/interfaces/hooks/registry";
import { HARNESS_ENVIRONMENT_SECTION } from "@/lib/harness-environment-section";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { type HookCliWorktreeEnv, withHookCliWorktreeEnv } from "@testing/harnesses/hook-cli";
import { runWorktreeCli, type SpxCliResult } from "@testing/harnesses/worktree/boundary-harness";

/**
 * Writes the payload product's config document declaring the Codex compact
 * stdout policy, optionally alongside a `methodology.version` declaration.
 */
export async function writeCodexCompactStdoutConfig(
  productDir: string,
  compactStdout: unknown = true,
  methodologyVersion?: string,
): Promise<void> {
  await writeFile(
    join(productDir, CONFIG_FILENAMES.json),
    JSON.stringify({
      [HARNESS_ENVIRONMENT_SECTION]: {
        [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENTS]: {
          [AGENT.CODEX]: {
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.HOOKS]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.SESSION_START]: {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.COMPACT_STDOUT]: compactStdout,
              },
            },
          },
        },
      },
      ...(methodologyVersion === undefined ? {} : {
        [METHODOLOGY_SECTION]: {
          [METHODOLOGY_CONFIG_FIELDS.VERSION]: methodologyVersion,
        },
      }),
    }),
  );
}

/** Writes a config document whose `methodology` section fails typed resolution: `version` is not a string. */
export async function writeMalformedMethodologyConfig(productDir: string): Promise<void> {
  await writeFile(
    join(productDir, CONFIG_FILENAMES.json),
    JSON.stringify({
      [METHODOLOGY_SECTION]: {
        [METHODOLOGY_CONFIG_FIELDS.VERSION]: false,
      },
    }),
  );
}

/** Writes the payload product's config document declaring only `methodology.version`. */
export async function writeMethodologyOnlyConfig(productDir: string, methodologyVersion: string): Promise<void> {
  await writeFile(
    join(productDir, CONFIG_FILENAMES.json),
    JSON.stringify({
      [METHODOLOGY_SECTION]: {
        [METHODOLOGY_CONFIG_FIELDS.VERSION]: methodologyVersion,
      },
    }),
  );
}

export interface CompactSessionStartCliCase {
  /** Environment variables the CLI process receives. */
  readonly env: Record<string, string>;
  /** The process invocation directory; defaults to the payload product (the pool worktree). */
  readonly invocationDir?: string;
}

/**
 * Runs the built `spx hook run session-start` with the fixed compact-source
 * argument and payload shape against a hook CLI worktree environment.
 */
export async function runCompactSessionStartCli(
  env: HookCliWorktreeEnv,
  compactSource: string,
  cliCase: CompactSessionStartCliCase,
): Promise<SpxCliResult> {
  return runWorktreeCli(
    [
      HOOK_CLI.COMMAND,
      HOOK_CLI.RUN,
      HOOK_EVENT.SESSION_START,
      HOOK_CLI.ENV_FILE_FLAG,
      env.envFile,
      HOOK_CLI.WORKTREES_DIR_FLAG,
      env.worktreesDir,
    ],
    cliCase.env,
    cliCase.invocationDir ?? env.worktreePath,
    JSON.stringify({
      [HOOK_SESSION_START_PAYLOAD.CWD]: env.worktreePath,
      [HOOK_SESSION_START_PAYLOAD.SOURCE]: compactSource,
    }),
  );
}

/** Samples the hook CLI worktree-environment inputs and runs the callback inside that environment. */
export async function withCompactSessionStartCliEnv(
  callback: (env: HookCliWorktreeEnv) => Promise<void>,
): Promise<void> {
  await withHookCliWorktreeEnv(
    {
      envFileName: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName()),
      prefix: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix()),
      worktreeName: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName()),
    },
    callback,
  );
}
