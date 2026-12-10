/**
 * Level-2 harness that runs draft operations and the `spx draft` commands over a real temporary
 * repository: the file-system and git primitives its lifecycle uses, and the command line itself.
 *
 * @module testing/harnesses/change-drafts-cli
 */

import { Command, CommanderError } from "commander";
import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { createDraftDomain } from "@/interfaces/cli/draft";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import { changeDraftDependencies } from "@/lib/change-drafts/contract";
import { withoutGitEnvironment } from "@/lib/git/environment";
import { type ChangeDraftEnv, type DraftFiles, withChangeDraftRepository } from "@testing/harnesses/change-drafts";
import { PROPERTY_LEVEL, PROPERTY_TIMEOUTS_MS } from "@testing/harnesses/property/property";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

/** How long a draft command may run with an open standard input before it counts as reading it. */
const OPEN_STDIN_TIMEOUT_MS = PROPERTY_TIMEOUTS_MS[PROPERTY_LEVEL.L2];
const TEXT_ENCODING = "utf8";
const TEMP_GIT_ENV = {
  ...withoutGitEnvironment(process.env),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "Draft fixture",
  GIT_AUTHOR_EMAIL: "draft@example.invalid",
  GIT_COMMITTER_NAME: "Draft fixture",
  GIT_COMMITTER_EMAIL: "draft@example.invalid",
};

export interface DraftCliObservation {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface ChangeDraftCliEnv extends ChangeDraftEnv {
  runCli(args: readonly string[], cwd?: string): Promise<DraftCliObservation>;
  runPackagedCli(args: readonly string[], cwd?: string): DraftCliObservation;
  runPackagedCliWithOpenStdin(args: readonly string[]): Promise<DraftCliObservation & { timedOut: boolean }>;
}

const REAL_FILES: DraftFiles = {
  inspect: (path) => fs.lstat(path),
  readText: (path) => fs.readFile(path, TEXT_ENCODING),
  writeText: (path, text, mode) => fs.writeFile(path, text, { mode }),
  list: (path) => fs.readdir(path),
  makeDirectories: async (path, mode) => {
    await fs.mkdir(path, { recursive: true, mode });
  },
  setMode: (path, mode) => fs.chmod(path, mode),
  link: (target, path) => fs.symlink(target, path),
};

async function runGit(directory: string, args: readonly string[]): Promise<void> {
  const result = spawnSync("git", [...args], { cwd: directory, env: TEMP_GIT_ENV, encoding: TEXT_ENCODING });
  if (result.error || result.status !== 0) {
    throw new Error(`Temporary repository command failed: ${result.stderr}`, { cause: result.error });
  }
}

function packagedCliPath(): string {
  return fileURLToPath(new URL("../../bin/spx.js", import.meta.url));
}

function captureCommandExits(command: Command): void {
  command.exitOverride();
  for (const child of command.commands) captureCommandExits(child);
}

async function runCli(args: readonly string[], cwd: string): Promise<DraftCliObservation> {
  let status = 0;
  let stdout = "";
  let stderr = "";
  const program = createCliProgram({
    domains: [createDraftDomain()],
    processCwd: () => cwd,
    writeStdout: (text) => {
      stdout += text;
    },
    writeStderr: (text) => {
      stderr += text;
    },
    setExitCode: (code) => {
      status = code;
    },
  });
  captureCommandExits(program);
  try {
    await program.parseAsync([...args], { from: SPX_COMMANDER_PARSE_SOURCE });
  } catch (error) {
    if (!(error instanceof CommanderError)) throw error;
    status = error.exitCode;
  }
  return { status, stdout, stderr };
}

function runPackagedCli(args: readonly string[], cwd: string): DraftCliObservation {
  const result = spawnSync(process.execPath, [packagedCliPath(), ...args], {
    cwd,
    env: TEMP_GIT_ENV,
    encoding: TEXT_ENCODING,
    timeout: PROPERTY_TIMEOUTS_MS[PROPERTY_LEVEL.L2],
  });
  if (result.error) {
    throw new Error(`Packaged draft command could not complete: ${result.stderr}`, { cause: result.error });
  }
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function runPackagedCliWithOpenStdin(
  args: readonly string[],
  cwd: string,
): Promise<DraftCliObservation & { timedOut: boolean }> {
  return new Promise((resolveObservation) => {
    const child = spawn(process.execPath, [packagedCliPath(), ...args], {
      cwd,
      env: TEMP_GIT_ENV,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString(TEXT_ENCODING);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString(TEXT_ENCODING);
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, OPEN_STDIN_TIMEOUT_MS);
    child.on("close", (status) => {
      clearTimeout(timer);
      resolveObservation({ status, stdout, stderr, timedOut });
    });
  });
}

/** Runs the callback over a real temporary repository, with the draft commands at hand. */
export function withChangeDraftEnv<T>(callback: (env: ChangeDraftCliEnv) => Promise<T>): Promise<T> {
  return withChangeDraftRepository(
    {
      withDirectory: (prefix, run) => withTempDir(prefix, async (directory) => run(await fs.realpath(directory))),
      files: REAL_FILES,
      dependencies: changeDraftDependencies,
      git: runGit,
    },
    (env) =>
      callback({
        ...env,
        runCli: (args, cwd = env.productDir) => runCli(args, cwd),
        runPackagedCli: (args, cwd = env.productDir) => runPackagedCli(args, cwd),
        runPackagedCliWithOpenStdin: (args) => runPackagedCliWithOpenStdin(args, env.productDir),
      }),
  );
}
