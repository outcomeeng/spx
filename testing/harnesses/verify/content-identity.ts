/**
 * Harness for the content identity of a verification run's recorded input: it starts runs over
 * input bytes, replays them against a checked file, and returns what happened. It owns the
 * input-reader and check-file-reader doubles and the in-memory run state; the linked tests own every
 * predicate.
 */
import { join, resolve } from "node:path";

import {
  VERIFY_CLI_EXIT_CODE,
  type VerifyCliDeps,
  type VerifyInputCheckReport,
  type VerifyInputCliOptions,
  verifyInputCommand,
  type VerifyStartCliOptions,
  verifyStartCommand,
  type VerifyStartReport,
} from "@/commands/verify/cli";
import type { CliCommandResult } from "@/config/types";
import { type RecordedInput, VERIFY_INPUT_SOURCE } from "@/domains/verify/verify";
import type { Domain } from "@/interfaces/cli/domain";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import { registerVerifyCommands, VERIFICATION_RUN_CLI_SURFACE, VERIFY_CLI } from "@/interfaces/cli/verify";
import { STATE_STORE_SCOPE_PATH, STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { VERIFY_CONTENT_IDENTITY_TEST_GENERATOR } from "@testing/generators/verify/content-identity";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";

import {
  createVerifyRunContextScenario,
  parseStartReport,
  verifyDeps,
  verifyInputOptions,
  verifyInputRecordFilePath,
  type VerifyRunContextScenario,
  verifyStartOptions,
} from "./harness";

const ENOENT = "ENOENT";

/** The content-identity options a `start` request can carry. */
export interface StartContentOptions {
  readonly expectContentSha256?: string;
  readonly contentNormalization?: string;
}

export interface StartObservation {
  readonly scenario: VerifyRunContextScenario;
  readonly command: CliCommandResult;
  /** The start report, present only when `start` succeeded. */
  readonly report: VerifyStartReport | undefined;
  /** The recorded-input sidecar the run persisted, present only when `start` succeeded. */
  readonly recordedInput: RecordedInput | undefined;
  /** Whether any run state exists under the product's state root. */
  readonly stateRootExists: boolean;
}

async function readRecordedInput(
  scenario: VerifyRunContextScenario,
  runToken: string,
  fs: ReturnType<typeof createInMemoryStateStoreFileSystem>,
): Promise<RecordedInput> {
  const content = await fs.readFile(verifyInputRecordFilePath(scenario, runToken), STATE_STORE_TEXT_ENCODING);
  return JSON.parse(content) as RecordedInput;
}

/** Start a run whose input reader returns `bytes`, with the content-identity options given. */
export async function observeStartOverInputBytes(
  bytes: Uint8Array,
  contentOptions: StartContentOptions = {},
): Promise<StartObservation> {
  const scenario = createVerifyRunContextScenario();
  const fs = createInMemoryStateStoreFileSystem();
  const options: VerifyStartCliOptions = { ...verifyStartOptions(scenario), ...contentOptions };
  const command = await verifyStartCommand(options, verifyDeps(scenario, fs, { inputBytes: bytes }));
  const report = command.exitCode === VERIFY_CLI_EXIT_CODE.OK ? parseStartReport(command.output) : undefined;
  return {
    scenario,
    command,
    report,
    recordedInput: report === undefined ? undefined : await readRecordedInput(scenario, report.runToken, fs),
    stateRootExists: await fs.lstat(join(scenario.productDir, STATE_STORE_SCOPE_PATH.SPX_DIR)).then(
      () => true,
      () => false,
    ),
  };
}

/** A file a replay checks: its product-relative name and its bytes, or `undefined` bytes when it cannot be read. */
export interface CheckedFile {
  readonly path: string;
  readonly bytes: Uint8Array | undefined;
}

interface CheckFileReaderDouble {
  readonly read: NonNullable<VerifyCliDeps["readCheckFile"]>;
  /** Every path the double was asked to read, in order. */
  readonly reads: readonly string[];
}

/**
 * The check-file reader double: it returns the file's bytes only for the path the file's name
 * resolves to against the invocation directory, fails as a missing file for any other path
 * and for a file declared unreadable (Stage-5 exception 1, failure simulation), and records every
 * path it is asked to read (Stage-5 exception 6, observability).
 */
function createCheckFileReader(invocationDir: string, file: CheckedFile | undefined): CheckFileReaderDouble {
  const resolvedPath = file === undefined ? undefined : resolve(invocationDir, file.path);
  const reads: string[] = [];
  return {
    reads,
    read: async (path: string) => {
      reads.push(path);
      if (file?.bytes !== undefined && path === resolvedPath) return file.bytes;
      throw Object.assign(new Error(`${ENOENT}: no such file ${path}`), { code: ENOENT });
    },
  };
}

export interface InputCheckRequest {
  /** The bytes the run's input reader returns at start. */
  readonly recordedBytes: Uint8Array;
  readonly checkedFile?: CheckedFile;
  readonly contentNormalization?: string;
  /** Rewrite the recorded-input sidecar without its content digests, as a run started before they were recorded holds it. */
  readonly omitRecordedContentDigests?: boolean;
}

export interface InputCheckObservation {
  readonly scenario: VerifyRunContextScenario;
  /** The product root, the worktree root, and the directory the commands are invoked from: three distinct paths. */
  readonly roots: {
    readonly productDir: string;
    readonly worktreeRoot: string;
    readonly invocationDir: string;
  };
  /** Every path the check-file reader was asked to read. */
  readonly checkFileReads: readonly string[];
  readonly startReport: VerifyStartReport;
  readonly recordedInput: RecordedInput;
  readonly command: CliCommandResult;
}

const cachedInputCheckRoots = new Map<
  string,
  { readonly worktreeRoot: string; readonly invocationDir: string }
>();

function inputCheckRootsFor(productDir: string): { readonly worktreeRoot: string; readonly invocationDir: string } {
  const existing = cachedInputCheckRoots.get(productDir);
  if (existing !== undefined) return existing;
  const worktreeRoot = sampleGeneratedValue(STATE_STORE_TEST_GENERATOR.linkedWorktreeRoot(productDir));
  const invocationDir = sampleGeneratedValue(
    VERIFY_CONTENT_IDENTITY_TEST_GENERATOR.invocationDirectory(worktreeRoot),
  );
  const roots = Object.freeze({ worktreeRoot, invocationDir });
  cachedInputCheckRoots.set(productDir, roots);
  return roots;
}

/** Start a run over `recordedBytes`, then replay its input with the check request given. */
export async function observeInputCheck(request: InputCheckRequest): Promise<InputCheckObservation> {
  const scenario = createVerifyRunContextScenario();
  const fs = createInMemoryStateStoreFileSystem();
  const { worktreeRoot, invocationDir } = inputCheckRootsFor(scenario.productDir);
  const checkFileReader = createCheckFileReader(invocationDir, request.checkedFile);
  const deps = verifyDeps(scenario, fs, {
    inputBytes: request.recordedBytes,
    readCheckFile: checkFileReader.read,
    invocation: { cwd: invocationDir, worktreeRoot },
  });
  const started = await verifyStartCommand(verifyStartOptions(scenario), deps);
  if (started.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    throw new Error(`content-identity harness: the run did not start: ${started.output}`);
  }
  const startReport = parseStartReport(started.output);
  if (request.omitRecordedContentDigests === true) {
    const { contentDigests: _omitted, ...withoutDigests } = await readRecordedInput(scenario, startReport.runToken, fs);
    await fs.writeFile(verifyInputRecordFilePath(scenario, startReport.runToken), JSON.stringify(withoutDigests));
  }
  const options: VerifyInputCliOptions = {
    ...verifyInputOptions(scenario, startReport.runToken),
    ...(request.checkedFile === undefined ? {} : { checkFile: request.checkedFile.path }),
    ...(request.contentNormalization === undefined ? {} : { contentNormalization: request.contentNormalization }),
  };
  const command = await verifyInputCommand(options, deps);
  return {
    scenario,
    roots: { productDir: scenario.productDir, worktreeRoot, invocationDir },
    checkFileReads: [...checkFileReader.reads],
    startReport,
    recordedInput: await readRecordedInput(scenario, startReport.runToken, fs),
    command,
  };
}

export function parseInputCheckReport(output: string): VerifyInputCheckReport {
  return JSON.parse(output) as VerifyInputCheckReport;
}

/** Captured process-boundary streams and exit code of one in-memory verify CLI parse. */
export interface InMemoryVerifyCliRun {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

/** Content-identity options passed on the CLI for `spx verification run start`. */
export interface StartContentCliExpectation {
  readonly sha256?: string;
  readonly normalization?: string;
}

/** The in-memory CLI `start` and `input --check-file` runs for one content-check observation. */
export interface CliInputCheckObservation {
  readonly start: InMemoryVerifyCliRun;
  readonly check: InMemoryVerifyCliRun;
}

const NOT_UNDER_TEST = "verify handler not under test";

function cliFlagOf(optionExpression: string): string {
  const [flag] = optionExpression.split(" ");
  return flag;
}

async function runInMemoryVerifyCli(
  argv: readonly string[],
  cwd: string,
  deps: VerifyCliDeps,
): Promise<InMemoryVerifyCliRun> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  let exitCode: number = VERIFY_CLI_EXIT_CODE.OK;
  const domain: Domain = {
    name: VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
    description: VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
    register: (program, invocation) => {
      registerVerifyCommands(program, invocation, {
        appendFinding: () => Promise.reject(new Error(NOT_UNDER_TEST)),
        appendScope: () => Promise.reject(new Error(NOT_UNDER_TEST)),
        batch: () => Promise.reject(new Error(NOT_UNDER_TEST)),
        compare: () => Promise.reject(new Error(NOT_UNDER_TEST)),
        executeRun: () => Promise.reject(new Error(NOT_UNDER_TEST)),
        finish: () => Promise.reject(new Error(NOT_UNDER_TEST)),
        input: (options) => verifyInputCommand(options, deps),
        inputInspect: () => Promise.reject(new Error(NOT_UNDER_TEST)),
        list: () => Promise.reject(new Error(NOT_UNDER_TEST)),
        paths: () => Promise.reject(new Error(NOT_UNDER_TEST)),
        reconcile: () => Promise.reject(new Error(NOT_UNDER_TEST)),
        render: () => Promise.reject(new Error(NOT_UNDER_TEST)),
        start: (options) => verifyStartCommand(options, deps),
        status: () => Promise.reject(new Error(NOT_UNDER_TEST)),
      });
    },
  };
  const program = createCliProgram({
    domains: [domain],
    processCwd: () => cwd,
    writeStdout: (chunk) => stdout.push(chunk),
    writeStderr: (chunk) => stderr.push(chunk),
    setExitCode: (code) => {
      exitCode = code;
    },
  });
  await program.parseAsync(
    [VERIFICATION_RUN_CLI_SURFACE.rootCommandName, VERIFICATION_RUN_CLI_SURFACE.runCommandName, ...argv],
    { from: SPX_COMMANDER_PARSE_SOURCE },
  );
  return { stdout: stdout.join(""), stderr: stderr.join(""), exitCode };
}

function scenarioSelectors(scenario: VerifyRunContextScenario): readonly string[] {
  return [
    cliFlagOf(VERIFY_CLI.verificationTypeOption),
    scenario.verificationType,
    cliFlagOf(VERIFY_CLI.scopeTypeOption),
    scenario.scopeType,
    cliFlagOf(VERIFY_CLI.scopeOption),
    scenario.scope,
  ];
}

/** Parse and execute `spx verification run start` wholly in memory with content-identity flags. */
export async function observeCliStartContentExpectation(
  input: Uint8Array,
  expectation: StartContentCliExpectation,
): Promise<InMemoryVerifyCliRun> {
  const scenario = createVerifyRunContextScenario();
  const fs = createInMemoryStateStoreFileSystem();
  const deps = verifyDeps(scenario, fs, { inputBytes: input });
  return runInMemoryVerifyCli(
    [
      VERIFY_CLI.startCommandName,
      ...scenarioSelectors(scenario),
      cliFlagOf(VERIFY_CLI.inputOption),
      VERIFY_INPUT_SOURCE.STDIN,
      ...(expectation.sha256 === undefined
        ? []
        : [cliFlagOf(VERIFY_CLI.expectContentSha256Option), expectation.sha256]),
      ...(expectation.normalization === undefined
        ? []
        : [cliFlagOf(VERIFY_CLI.contentNormalizationOption), expectation.normalization]),
    ],
    scenario.productDir,
    deps,
  );
}

/** Parse and execute `start` then `input --check-file` wholly in memory against an in-memory store. */
export async function observeCliInputCheck(
  recordedInput: Uint8Array,
  checkedFile: CheckedFile,
  normalization?: string,
): Promise<CliInputCheckObservation> {
  const scenario = createVerifyRunContextScenario();
  const fs = createInMemoryStateStoreFileSystem();
  const checkFileReader = createCheckFileReader(scenario.productDir, checkedFile);
  const deps = verifyDeps(scenario, fs, {
    inputBytes: recordedInput,
    readCheckFile: checkFileReader.read,
  });
  const selectors = scenarioSelectors(scenario);
  const start = await runInMemoryVerifyCli(
    [VERIFY_CLI.startCommandName, ...selectors, cliFlagOf(VERIFY_CLI.inputOption), VERIFY_INPUT_SOURCE.STDIN],
    scenario.productDir,
    deps,
  );
  if (start.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    throw new Error(`content-identity CLI harness: start failed: ${start.stderr}`);
  }
  const { runToken } = parseStartReport(start.stdout);
  const check = await runInMemoryVerifyCli(
    [
      VERIFY_CLI.inputCommandName,
      ...selectors,
      cliFlagOf(VERIFY_CLI.runOption),
      runToken,
      cliFlagOf(VERIFY_CLI.checkFileOption),
      checkedFile.path,
      ...(normalization === undefined ? [] : [cliFlagOf(VERIFY_CLI.contentNormalizationOption), normalization]),
    ],
    scenario.productDir,
    deps,
  );
  return { start, check };
}

/** Parse and execute `spx verification run input --check-file` wholly in memory for an unknown run token. */
export async function observeCliInputCheckOfUnknownRun(
  runToken: string,
  checkedFilePath: string,
): Promise<InMemoryVerifyCliRun> {
  const scenario = createVerifyRunContextScenario();
  const fs = createInMemoryStateStoreFileSystem();
  const deps = verifyDeps(scenario, fs);
  return runInMemoryVerifyCli(
    [
      VERIFY_CLI.inputCommandName,
      ...scenarioSelectors(scenario),
      cliFlagOf(VERIFY_CLI.runOption),
      runToken,
      cliFlagOf(VERIFY_CLI.checkFileOption),
      checkedFilePath,
    ],
    scenario.productDir,
    deps,
  );
}
