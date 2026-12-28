/**
 * In-memory Level 1 CLI harness for the `spx verification` command family: registers the real
 * Commander command tree through `registerVerifyCommands` over the real verify command handlers,
 * an in-memory `StateStoreFileSystem`, and a scripted `RecordingGitRunner` repository, so every
 * CLI option grammar, help output, handler orchestration, and error diagnostic runs in process
 * without touching the filesystem or spawning child processes.
 *
 * @module testing/harnesses/verify/in-memory-cli
 */

import { createHash } from "node:crypto";
import { dirname, join, posix, relative, sep } from "node:path";

import { type Command, CommanderError } from "commander";

import { executeRunCommand } from "@/commands/verification-exec";
import { verifyBatchSealCommand } from "@/commands/verify/batch-seal";
import { verifyChangeRunsCommand, verifyRunComparisonCommand } from "@/commands/verify/change-runs";
import {
  VERIFY_CLI_EXIT_CODE,
  verifyAppendFindingCommand,
  verifyAppendScopeCommand,
  verifyFinishCommand,
  verifyInputCommand,
  verifyPathsCommand,
  verifyReconcileCommand,
  verifyRenderCommand,
  verifyStartCommand,
  type VerifyStartReport,
  verifyStatusCommand,
} from "@/commands/verify/cli";
import { verifyInputInspectCommand } from "@/commands/verify/input-inspect";
import {
  VERIFY_INPUT_SOURCE,
  VERIFY_SCOPE_SEPARATOR,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import type { Domain } from "@/interfaces/cli/domain";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import {
  registerVerifyCommands,
  VERIFICATION_RUN_CLI_SURFACE,
  VERIFY_CLI,
  type VerifyCliHandlers,
  type VerifyCliSourceReaders,
} from "@/interfaces/cli/verify";
import type { GitDependencies } from "@/lib/git/root";
import {
  branchScopesDir,
  compareAsciiStrings,
  ERROR_CODE_NOT_FOUND,
  hasErrorCode,
  STATE_STORE_TEXT_ENCODING,
  type StateStoreFileSystem,
} from "@/lib/state-store";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  CHANGE_RUNS_TEST_GENERATOR,
  type ChangeRunsScenario,
  type RunComparisonScenario,
} from "@testing/generators/verify/change-runs";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import {
  createDelegatingStateStoreFileSystem,
  createInMemoryStateStoreFileSystem,
} from "@testing/harnesses/state/in-memory-file-system";
import {
  createInMemoryVerificationInputHarness,
  type InMemoryVerificationInputHarness,
} from "@testing/harnesses/verification-input/in-memory";
import {
  createInMemoryVerifyRepository,
  IN_MEMORY_DEFAULT_BRANCH,
} from "@testing/harnesses/verify/in-memory-repository";
import { sampleIdempotencyKey } from "@testing/harnesses/verify/payload-run";
import { REPOSITORY_STATE_ENTRY_KIND, type RepositoryStateEntry } from "@testing/harnesses/verify/run-repositories";
import { createScriptedRepository, type ScriptedRepository } from "@testing/harnesses/verify/scripted-repository";

const BASE_COMMIT_MESSAGE = "Initialize verify CLI fixture";
const PERMISSION_DENIED_ERROR_CODE = "EACCES";
const PAYLOAD_REMOVAL_BLOCKED_REASON = "EACCES: permission denied";

/** Wrap `fs` so removing `blockedDirectory` fails with a permission error while leaving all other operations intact. */
export function createBlockingRemovalFileSystem(
  fs: StateStoreFileSystem,
  blockedDirectory: string,
): StateStoreFileSystem {
  return createDelegatingStateStoreFileSystem(fs, {
    rm: async (path, options) => {
      if (path === blockedDirectory) {
        throw Object.assign(new Error(PAYLOAD_REMOVAL_BLOCKED_REASON), { code: PERMISSION_DENIED_ERROR_CODE });
      }
      return fs.rm(path, options);
    },
  });
}

/** A file system that answers as `fs` does and counts the directory listings and file reads it answered. */
export interface ReadCountingFileSystem {
  readonly fs: StateStoreFileSystem;
  readCount(): number;
}

/** Wrap `fs` so every directory listing and file read is counted, leaving all other operations intact. */
export function createReadCountingFileSystem(fs: StateStoreFileSystem): ReadCountingFileSystem {
  let reads = 0;
  return {
    fs: createDelegatingStateStoreFileSystem(fs, {
      readdir: async (path, options) => {
        reads += 1;
        return fs.readdir(path, options);
      },
      readFile: async (path, encoding) => {
        reads += 1;
        return fs.readFile(path, encoding);
      },
    }),
    readCount: () => reads,
  };
}

const DIGEST_ALGORITHM = "sha256";
const DIGEST_ENCODING = "hex";
const NOT_A_GIT_REPO_EXIT_CODE = 128;
const NOT_A_GIT_REPO_STDERR = "fatal: not a git repository (or any of the parent directories): .git";

/** The command path of every `spx verification run` subcommand, each below `spx verification run`. */
export const VERIFY_RUN_SUBCOMMAND_PATHS: readonly (readonly string[])[] = [
  [VERIFY_CLI.pathsCommandName],
  [VERIFY_CLI.startCommandName],
  [VERIFY_CLI.inputCommandName],
  [VERIFY_CLI.scopeCommandName, VERIFY_CLI.addCommandName],
  [VERIFY_CLI.findingCommandName, VERIFY_CLI.addCommandName],
  [VERIFY_CLI.reconcileCommandName],
  [VERIFY_CLI.finishCommandName],
  [VERIFY_CLI.statusCommandName],
  [VERIFY_CLI.renderCommandName],
  [VERIFY_CLI.listCommandName],
  [VERIFY_CLI.compareCommandName],
  [VERIFY_CLI.batchCommandName],
];

/** The flag spelling of a Commander option expression such as `--run <token>`. */
export function cliFlagOf(optionExpression: string): string {
  const [flag] = optionExpression.split(" ");
  return flag;
}

/** Captured streams and exit code of one in-memory CLI invocation. */
export interface InMemoryVerifyCliRun {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

/** Per-invocation overrides for an in-memory CLI run. */
export interface InMemoryVerifyCliRunOptions {
  readonly input?: string | Uint8Array;
  readonly cwd?: string;
  readonly fs?: StateStoreFileSystem;
  readonly git?: GitDependencies;
  readonly processEnv?: NodeJS.ProcessEnv;
}

/** An in-memory `spx verification` CLI harness backed by real verify handlers and scripted git/fs state. */
export interface InMemoryVerifyCli {
  readonly productDir: string;
  readonly repository: ScriptedRepository;
  readonly fs: StateStoreFileSystem;
  readonly inputHarness: InMemoryVerificationInputHarness;
  run(argv: readonly string[], options?: InMemoryVerifyCliRunOptions): Promise<InMemoryVerifyCliRun>;
  runVerify(
    commandPath: readonly string[],
    options?: readonly string[],
    runOptions?: InMemoryVerifyCliRunOptions,
  ): Promise<InMemoryVerifyCliRun>;
  captureSubcommandHelp(commandPath: readonly string[]): string;
  writeFile(path: string, content: string): Promise<void>;
  snapshotTree(root?: string): Promise<readonly RepositoryStateEntry[]>;
  snapshotBranchScopes(): Promise<Readonly<Record<string, string>>>;
}

/** A `GitDependencies` whose every git call reports `not a git repository` (for headless-run scenarios). */
export function createNonGitDependencies(): GitDependencies {
  return {
    execa: async () => ({ exitCode: NOT_A_GIT_REPO_EXIT_CODE, stdout: "", stderr: NOT_A_GIT_REPO_STDERR }),
  };
}

function installExitOverrideRecursive(command: Command): void {
  command.exitOverride();
  for (const child of command.commands) {
    installExitOverrideRecursive(child);
  }
}

function toBytes(input: string | Uint8Array | undefined): Uint8Array {
  if (input === undefined) return new Uint8Array();
  return typeof input === "string" ? new TextEncoder().encode(input) : input;
}

function createRealVerifyHandlers(
  fs: StateStoreFileSystem,
  git: GitDependencies,
  processEnv: NodeJS.ProcessEnv,
  inputHarness: InMemoryVerificationInputHarness,
): VerifyCliHandlers {
  const realpath = async (path: string): Promise<string> => {
    await fs.lstat(path);
    return path;
  };
  const base = { fs, git, realpath, processEnv };
  return {
    appendFinding: (options, deps) => verifyAppendFindingCommand(options, { ...deps, ...base }),
    appendScope: (options, deps) => verifyAppendScopeCommand(options, { ...deps, ...base }),
    batch: (options, deps) => verifyBatchSealCommand(options, { ...deps, ...base }),
    compare: (options, deps) => verifyRunComparisonCommand(options, { cwd: deps.cwd, fs, git }),
    executeRun: (options, deps) => executeRunCommand(options, deps),
    finish: (options, deps) => verifyFinishCommand(options, { ...deps, ...base }),
    input: (options, deps) => verifyInputCommand(options, { ...deps, ...base }),
    inputInspect: (options, deps) =>
      verifyInputInspectCommand(options, {
        cwd: deps.cwd,
        git,
        listFiles: inputHarness.listFiles,
        files: inputHarness.fileAccess,
      }),
    list: (options, deps) => verifyChangeRunsCommand(options, { cwd: deps.cwd, fs, git }),
    paths: (options, deps) => verifyPathsCommand(options, { ...deps, ...base }),
    reconcile: (options, deps) => verifyReconcileCommand(options, { ...deps, ...base }),
    render: (options, deps) => verifyRenderCommand(options, { ...deps, ...base }),
    start: (options, deps) => verifyStartCommand(options, { ...deps, ...base }),
    status: (options, deps) => verifyStatusCommand(options, { ...deps, ...base }),
  };
}

async function collectTreeEntries(
  fs: StateStoreFileSystem,
  directory: string,
  entries: RepositoryStateEntry[],
): Promise<void> {
  let children;
  try {
    children = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (hasErrorCode(error, ERROR_CODE_NOT_FOUND)) return;
    throw error;
  }
  for (const child of children) {
    const childPath = join(directory, child.name);
    const stats = await fs.lstat(childPath);
    if (child.isFile()) {
      const content = await fs.readFile(childPath, STATE_STORE_TEXT_ENCODING);
      const digest = createHash(DIGEST_ALGORITHM).update(content).digest(DIGEST_ENCODING);
      entries.push({ kind: REPOSITORY_STATE_ENTRY_KIND.FILE, path: childPath, mtimeMs: stats.birthtimeMs, digest });
    } else {
      entries.push({
        kind: REPOSITORY_STATE_ENTRY_KIND.DIRECTORY,
        path: childPath,
        mtimeMs: stats.birthtimeMs,
        digest: "",
      });
      await collectTreeEntries(fs, childPath, entries);
    }
  }
}

async function collectBranchScopeFiles(
  fs: StateStoreFileSystem,
  root: string,
  directory: string,
  snapshot: Record<string, string>,
): Promise<void> {
  let children;
  try {
    children = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (hasErrorCode(error, ERROR_CODE_NOT_FOUND)) return;
    throw error;
  }
  const sorted = [...children].sort((left, right) => compareAsciiStrings(left.name, right.name));
  for (const child of sorted) {
    const childPath = join(directory, child.name);
    if (child.isFile()) {
      snapshot[relative(root, childPath)] = await fs.readFile(childPath, STATE_STORE_TEXT_ENCODING);
    } else {
      await collectBranchScopeFiles(fs, root, childPath, snapshot);
    }
  }
}

function findSubcommand(root: Command, commandPath: readonly string[]): Command {
  let current: Command = root;
  for (const segment of commandPath) {
    const next = current.commands.find((candidate) => candidate.name() === segment);
    if (next === undefined) {
      throw new Error(`subcommand not found: ${commandPath.join(" ")}`);
    }
    current = next;
  }
  return current;
}

/** Create an in-memory `spx verification` CLI harness with an empty repository and in-memory filesystem. */
export async function createInMemoryVerifyCli(
  options: {
    readonly inputHarness?: InMemoryVerificationInputHarness;
  } = {},
): Promise<InMemoryVerifyCli> {
  const inputHarness = options.inputHarness ?? createInMemoryVerificationInputHarness();
  const { repository, fs } = options.inputHarness === undefined
    ? createInMemoryVerifyRepository()
    : {
      repository: createScriptedRepository(inputHarness.env.root, {
        branch: IN_MEMORY_DEFAULT_BRANCH,
        files: {},
        message: BASE_COMMIT_MESSAGE,
      }),
      fs: createInMemoryStateStoreFileSystem(),
    };
  const productDir = repository.productDir;
  await fs.mkdir(productDir, { recursive: true });

  const run = async (
    argv: readonly string[],
    runOptions: InMemoryVerifyCliRunOptions = {},
  ): Promise<InMemoryVerifyCliRun> => {
    const activeFs = runOptions.fs ?? fs;
    const activeGit = runOptions.git ?? repository.git;
    const activeCwd = runOptions.cwd ?? productDir;
    const activeEnv = runOptions.processEnv ?? {};
    const stdinBytes = toBytes(runOptions.input);
    const stdout: string[] = [];
    const stderr: string[] = [];
    let exitCode: number = VERIFY_CLI_EXIT_CODE.OK;

    const sourceReaders: VerifyCliSourceReaders = {
      readFileBytes: async (path) => {
        const resolved = posix.isAbsolute(path) ? path : posix.resolve(activeCwd, path);
        const content = await activeFs.readFile(resolved, STATE_STORE_TEXT_ENCODING);
        return new TextEncoder().encode(content);
      },
      readStdinBytes: async () => stdinBytes,
    };
    const handlers = createRealVerifyHandlers(activeFs, activeGit, activeEnv, inputHarness);
    const domain: Domain = {
      name: VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
      description: VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
      register: (program, invocation) => registerVerifyCommands(program, invocation, handlers, sourceReaders),
    };
    const program = createCliProgram({
      domains: [domain],
      processCwd: () => activeCwd,
      setExitCode: (code) => {
        exitCode = code;
      },
      writeStderr: (chunk) => stderr.push(chunk),
      writeStdout: (chunk) => stdout.push(chunk),
    });
    installExitOverrideRecursive(program);
    program.configureOutput({
      writeOut: (chunk) => stdout.push(chunk),
      writeErr: (chunk) => stderr.push(chunk),
    });

    try {
      await program.parseAsync([...argv], { from: SPX_COMMANDER_PARSE_SOURCE });
    } catch (error) {
      if (error instanceof CommanderError) {
        exitCode = error.exitCode;
      } else {
        throw error;
      }
    }
    return { stdout: stdout.join(""), stderr: stderr.join(""), exitCode };
  };

  return {
    productDir,
    repository,
    fs,
    inputHarness,
    run,
    runVerify: (commandPath, cliOptions = [], runOptions = {}) =>
      run(
        [
          VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
          VERIFICATION_RUN_CLI_SURFACE.runCommandName,
          ...commandPath,
          ...cliOptions,
        ],
        runOptions,
      ),
    captureSubcommandHelp: (commandPath) => {
      const chunks: string[] = [];
      const domain: Domain = {
        name: VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
        description: VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
        register: (program, invocation) => registerVerifyCommands(program, invocation),
      };
      const program = createCliProgram({
        domains: [domain],
        processCwd: () => productDir,
        setExitCode: () => undefined,
        writeStderr: () => undefined,
        writeStdout: (chunk) => chunks.push(chunk),
      });
      const subcommand = findSubcommand(program, [
        VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
        VERIFICATION_RUN_CLI_SURFACE.runCommandName,
        ...commandPath,
      ]);
      subcommand.configureOutput({ writeOut: (chunk) => chunks.push(chunk) });
      subcommand.outputHelp();
      return chunks.join("");
    },
    writeFile: async (path, content) => {
      await fs.mkdir(dirname(path), { recursive: true });
      await fs.writeFile(path, content);
    },
    snapshotTree: async (root = productDir) => {
      const entries: RepositoryStateEntry[] = [];
      await collectTreeEntries(fs, root, entries);
      return entries.sort((left, right) => compareAsciiStrings(left.path, right.path));
    },
    snapshotBranchScopes: async () => {
      const root = branchScopesDir(productDir);
      const snapshot: Record<string, string> = {};
      await collectBranchScopeFiles(fs, root, root, snapshot);
      return snapshot;
    },
  };
}

/** One unsealed review run recorded in an in-memory change-runs CLI fixture. */
export interface InMemoryStartedVerificationRun {
  readonly runToken: string;
  readonly branchSlug: string;
}

/** Shared in-memory CLI fixture with two runs of one Change, one of another Change, and one changeless run. */
export interface InMemoryChangeRunsCliFixture {
  readonly cli: InMemoryVerifyCli;
  readonly scenario: ChangeRunsScenario;
  readonly comparison: RunComparisonScenario;
  readonly firstRun: InMemoryStartedVerificationRun;
  readonly secondRun: InMemoryStartedVerificationRun;
  readonly otherChangeRun: InMemoryStartedVerificationRun;
  readonly changelessRun: InMemoryStartedVerificationRun;
  readonly storeRoot: string;
  readonly storeBefore: Readonly<Record<string, string>>;
}

/** Start one more review run without a Change in the fixture's repository and return its run token. */
export async function startChangelessReviewRun(fixture: InMemoryChangeRunsCliFixture): Promise<string> {
  const start = await fixture.cli.runVerify(
    [VERIFY_CLI.startCommandName],
    [
      cliFlagOf(VERIFY_CLI.verificationTypeOption),
      VERIFY_VERIFICATION_TYPE.REVIEW,
      cliFlagOf(VERIFY_CLI.scopeTypeOption),
      VERIFY_SCOPE_TYPE.FILE,
      cliFlagOf(VERIFY_CLI.scopeOption),
      fixture.scenario.filePath,
      cliFlagOf(VERIFY_CLI.inputOption),
      VERIFY_INPUT_SOURCE.STDIN,
    ],
    { input: JSON.stringify(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.inputPayload())) },
  );
  if (start.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    throw new Error(`in-memory-cli harness: start failed: ${start.stderr}`);
  }
  return (JSON.parse(start.stdout) as VerifyStartReport).runToken;
}

async function startJudgedInMemoryReviewRun(
  cli: InMemoryVerifyCli,
  baseCommit: string,
  headCommit: string,
  judgedPaths: readonly string[],
  change?: string,
): Promise<InMemoryStartedVerificationRun> {
  const scopeIdentity = `${baseCommit}${VERIFY_SCOPE_SEPARATOR}${headCommit}`;
  const selectors = [
    cliFlagOf(VERIFY_CLI.verificationTypeOption),
    VERIFY_VERIFICATION_TYPE.REVIEW,
    cliFlagOf(VERIFY_CLI.scopeTypeOption),
    VERIFY_SCOPE_TYPE.CHANGESET,
    cliFlagOf(VERIFY_CLI.scopeOption),
    scopeIdentity,
  ];
  const start = await cli.runVerify(
    [VERIFY_CLI.startCommandName],
    [
      ...selectors,
      cliFlagOf(VERIFY_CLI.inputOption),
      VERIFY_INPUT_SOURCE.STDIN,
      ...(change === undefined ? [] : [cliFlagOf(VERIFY_CLI.changeOption), change]),
    ],
    { input: JSON.stringify(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.inputPayload())) },
  );
  if (start.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    throw new Error(`in-memory-cli harness: start failed: ${start.stderr}`);
  }
  const report = JSON.parse(start.stdout) as VerifyStartReport;
  const scopeUnit = sampleGeneratedValue(
    VERIFY_TEST_GENERATOR.judgedScopeUnit(VERIFY_VERIFICATION_TYPE.REVIEW, scopeIdentity, judgedPaths),
  );
  const scopeAdd = await cli.runVerify(
    [VERIFY_CLI.scopeCommandName, VERIFY_CLI.addCommandName],
    [
      ...selectors,
      cliFlagOf(VERIFY_CLI.runOption),
      report.runToken,
      cliFlagOf(VERIFY_CLI.payloadOption),
      VERIFY_INPUT_SOURCE.STDIN,
      cliFlagOf(VERIFY_CLI.idempotencyKeyOption),
      sampleIdempotencyKey(),
    ],
    { input: JSON.stringify(scopeUnit) },
  );
  if (scopeAdd.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    throw new Error(`in-memory-cli harness: scope add failed: ${scopeAdd.stderr}`);
  }
  const [branchSlug] = relative(branchScopesDir(cli.productDir), report.locator.storageNamespace).split(sep);
  return { runToken: report.runToken, branchSlug };
}

/** Populate an in-memory CLI fixture with two runs of one Change, one of another Change, and one changeless run. */
export async function createInMemoryChangeRunsCliFixture(): Promise<InMemoryChangeRunsCliFixture> {
  const scenario = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.scenario());
  const comparison = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.runComparison());
  const cli = await createInMemoryVerifyCli();
  const baseCommit = cli.repository.headCommit();
  const firstFiles: Record<string, string> = {};
  for (const file of comparison.files) firstFiles[file.path] = file.content;
  const commitMessage = sampleGeneratedValue(arbitraryDomainLiteral());
  const firstHead = cli.repository.commit(firstFiles, commitMessage);
  const secondHead = cli.repository.commit(
    { [comparison.revision.path]: comparison.revision.content },
    commitMessage,
  );

  const firstRun = await startJudgedInMemoryReviewRun(
    cli,
    baseCommit,
    firstHead,
    comparison.firstJudgedPaths,
    scenario.change,
  );
  const secondRun = await startJudgedInMemoryReviewRun(
    cli,
    baseCommit,
    secondHead,
    comparison.secondJudgedPaths,
    scenario.change,
  );
  const otherChangeRun = await startJudgedInMemoryReviewRun(
    cli,
    baseCommit,
    secondHead,
    comparison.secondJudgedPaths,
    scenario.otherChange,
  );
  const changelessRun = await startJudgedInMemoryReviewRun(
    cli,
    baseCommit,
    secondHead,
    comparison.secondJudgedPaths,
  );

  return {
    cli,
    scenario,
    comparison,
    firstRun,
    secondRun,
    otherChangeRun,
    changelessRun,
    storeRoot: branchScopesDir(cli.productDir),
    storeBefore: await cli.snapshotBranchScopes(),
  };
}
