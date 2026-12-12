/**
 * Hook CLI — Commander registration descriptor for `spx hook run <event>`.
 *
 * @module interfaces/cli/hook
 */

import { randomBytes as nodeRandomBytes } from "node:crypto";

import type { Command } from "commander";

import { resolveConfig } from "@/config/index";
import type { Result } from "@/config/types";
import {
  AGENT,
  type Agent,
  type HarnessEnvironmentConfig,
  harnessEnvironmentConfigDescriptor,
} from "@/domains/agent-environment/config";
import {
  type HookSessionStartEnv,
  parseHookSessionStartPayload,
  resolveHookSessionStartEnvFile,
  resolveHookSessionStartProductDir,
} from "@/domains/hooks/session-start";
import type { ControllingProcessEnv } from "@/domains/worktree/controlling-process";
import type { OccupancyFileSystem } from "@/domains/worktree/occupancy-store";
import type { ProcessTable } from "@/domains/worktree/process-table";
import { inferInvokingCodingAgent, resolveInvokingAgent } from "@/interfaces/cli/coding-agent";
import type { Domain } from "@/interfaces/cli/domain";
import type { CliInvocation } from "@/interfaces/cli/product-context";
import {
  ERROR_DETAIL_SEPARATOR,
  HOOK_CONFIG_ERROR_PREFIX,
  type HookCliRunOptions,
  type HookProcessIo,
  processHookIo,
  runHookCli,
} from "@/interfaces/hooks/cli-runner";
import { HOOK_ERROR, HOOK_EVENT, isHookEvent } from "@/interfaces/hooks/registry";
import type { HookEnvFileSystem, HookTranscriptFileSystem } from "@/interfaces/hooks/session-start";
import type { RandomBytes } from "@/lib/atomic-file-write";
import type { FileTree } from "@/lib/file-system/file-tree";
import { defaultGitDependencies, type GitDependencies } from "@/lib/git/root";
import type { MethodologyTreeFileSystem } from "@/lib/methodology";
import { sanitizeCliArgument } from "@/lib/sanitize-cli-argument";
import { defaultOccupancyFileSystem } from "@/lib/worktree-occupancy-file-system";
import { defaultProcessTable } from "@/lib/worktree-process-table";

/** Source-owned `spx hook` command and flag vocabulary, shared with CLI tests. */
export const HOOK_CLI = {
  COMMAND: "hook",
  RUN: "run",
  EVENT_ARGUMENT: "<event>",
  ENV_FILE_FLAG: "--hook-env-file",
  WORKTREES_DIR_FLAG: "--worktrees-dir",
} as const;

export interface HookDomainDependencies {
  readonly env?: HookSessionStartEnv & ControllingProcessEnv;
  readonly fs?: OccupancyFileSystem;
  readonly envFileSystem?: HookEnvFileSystem;
  readonly transcriptFileSystem?: HookTranscriptFileSystem;
  readonly files?: FileTree;
  readonly methodologyTreeFs?: MethodologyTreeFileSystem;
  readonly gitDeps?: GitDependencies;
  readonly io?: HookProcessIo;
  readonly processTable?: ProcessTable;
  readonly claimRandomBytes?: RandomBytes;
  readonly selfPid?: number;
}

const HOOK_DOMAIN_DESCRIPTION = "Run host lifecycle hook events";

interface HookCommandOptions {
  readonly hookEnvFile?: string;
  readonly worktreesDir?: string;
}

interface HookExecutionContext {
  readonly runOptions: Omit<HookCliRunOptions, "event">;
  readonly warnings: readonly string[];
}

/**
 * The agent whose compact stdout policy applies: the invoking agent, defaulting
 * to Codex when no marker identifies one. Tree selection reads the invoking
 * agent directly, so an unidentified invocation reaches the shipped layout's
 * own single-agent-or-fail resolution rather than this policy default.
 */
function resolveHookCliAgent(env: HookSessionStartEnv): Agent {
  return resolveInvokingAgent(env) ?? AGENT.CODEX;
}

async function resolveHookCliCompactStdout(
  productDir: string,
  env: HookSessionStartEnv,
  files?: FileTree,
): Promise<Result<boolean>> {
  const loaded = await resolveConfig(productDir, [harnessEnvironmentConfigDescriptor], files);
  if (!loaded.ok) return loaded;
  const harnessEnvironment = loaded.value[harnessEnvironmentConfigDescriptor.section] as HarnessEnvironmentConfig;
  return {
    ok: true,
    value: harnessEnvironment.agents[resolveHookCliAgent(env)].hooks.sessionStart.compactStdout,
  };
}

function defaultHookCliCompactStdout(env: HookSessionStartEnv): boolean {
  return harnessEnvironmentConfigDescriptor.defaults.agents[resolveHookCliAgent(env)].hooks.sessionStart
    .compactStdout;
}

async function resolveHookExecutionContext(
  invocation: CliInvocation,
  event: string,
  options: HookCommandOptions,
  deps: HookDomainDependencies,
): Promise<HookExecutionContext> {
  const env = deps.env ?? process.env;
  const io = deps.io ?? processHookIo;
  const cwd = invocation.resolveEffectiveInvocationDir();
  const stdinContent = await io.readStdin();
  const productDir = resolveHookCliConfigProductDir(invocation, event, cwd, stdinContent);
  const compactStdout = await resolveHookCliCompactStdout(productDir, env, deps.files);
  return {
    runOptions: {
      compactStdout: compactStdout.ok ? compactStdout.value : defaultHookCliCompactStdout(env),
      codingAgent: inferInvokingCodingAgent(env),
      methodologyTreeRoot: invocation.methodologyTreeRoot,
      cwd,
      env,
      envFile: resolveHookSessionStartEnvFile(env, options.hookEnvFile),
      fs: deps.fs ?? defaultOccupancyFileSystem,
      envFileSystem: deps.envFileSystem,
      transcriptFileSystem: deps.transcriptFileSystem,
      files: deps.files,
      methodologyTreeFs: deps.methodologyTreeFs,
      gitDeps: deps.gitDeps ?? defaultGitDependencies,
      io,
      onWarning: (warning) => writeInvocationWarning(invocation, warning),
      processTable: deps.processTable ?? defaultProcessTable,
      claimRandomBytes: deps.claimRandomBytes ?? nodeRandomBytes,
      selfPid: deps.selfPid ?? process.pid,
      stdinContent,
      worktreesDir: options.worktreesDir,
    },
    warnings: compactStdout.ok
      ? []
      : [`${HOOK_CONFIG_ERROR_PREFIX}${ERROR_DETAIL_SEPARATOR}${compactStdout.error}`],
  };
}

function resolveHookCliConfigProductDir(
  invocation: CliInvocation,
  event: string,
  cwd: string,
  stdinContent: Result<string | undefined>,
): string {
  if (event === HOOK_EVENT.SESSION_START && stdinContent.ok) {
    const payload = parseHookSessionStartPayload(stdinContent.value);
    if (payload.ok) return resolveHookSessionStartProductDir(payload.value, cwd);
  }
  return invocation.resolveProductContext().productDir;
}

function writeError(invocation: CliInvocation, output: string): void {
  invocation.io.writeStderr(`${output}\n`);
}

function writeInvocationWarning(invocation: CliInvocation, warning: string | undefined): void {
  if (warning !== undefined) {
    writeError(invocation, warning);
  }
}

function registerHookCommands(
  hookCmd: Command,
  invocation: CliInvocation,
  deps: HookDomainDependencies = {},
): void {
  hookCmd
    .command(`${HOOK_CLI.RUN} ${HOOK_CLI.EVENT_ARGUMENT}`)
    .description("Run a hook lifecycle event")
    .option(`${HOOK_CLI.ENV_FILE_FLAG} <path>`, "Hook env file to append; defaults to $CLAUDE_ENV_FILE")
    .option(`${HOOK_CLI.WORKTREES_DIR_FLAG} <path>`, "Explicit .spx/worktrees directory")
    .action(async (event: string, options: HookCommandOptions) => {
      if (!isHookEvent(event)) {
        writeError(invocation, `${HOOK_ERROR.UNKNOWN_EVENT}: ${sanitizeCliArgument(event)}`);
        invocation.io.exit(1);
        return;
      }
      const hookContext = await resolveHookExecutionContext(invocation, event, options, deps);
      for (const warning of hookContext.warnings) {
        writeInvocationWarning(invocation, warning);
      }
      const result = await runHookCli({
        ...hookContext.runOptions,
        event,
      });
      if (!result.ok) invocation.io.exit(1);
    });
}

/** Builds the hook CLI domain with optional injected dependencies for level-1 tests. */
export function createHookDomain(deps: HookDomainDependencies = {}): Domain {
  return {
    name: HOOK_CLI.COMMAND,
    description: HOOK_DOMAIN_DESCRIPTION,
    register: (program: Command, invocation: CliInvocation) => {
      const hookCmd = program.command(HOOK_CLI.COMMAND).description(HOOK_DOMAIN_DESCRIPTION);

      registerHookCommands(hookCmd, invocation, deps);
    },
  };
}

/** Hook CLI — Commander registration descriptor for hook events. */
export const hookDomain: Domain = createHookDomain();
