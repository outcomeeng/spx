/**
 * Built-executable Level 2 harness for the `spx verification run` command paths: runs `node bin/spx.js`
 * against a single real Git repository built once per test file in a temporary directory, so each
 * Node's minimal real-boundary cases exercise the packaged Commander wiring, standard-input reading,
 * filesystem containment, real git commits, and process exit codes sharing one `beforeAll` fixture.
 *
 * @module testing/harnesses/verify/built-cli
 */

import { access, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";

import { execa } from "execa";

import { JOURNAL_CLI_ENV } from "@/commands/journal/cli";
import { VERIFY_CLI_EXIT_CODE, type VerifyStartReport, type VerifyStatusReport } from "@/commands/verify/cli";
import { JOURNAL_BACKEND } from "@/domains/journal/backend-selection";
import {
  VERIFY_INPUT_SOURCE,
  VERIFY_SCOPE_SEPARATOR,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import { VERIFICATION_RUN_CLI_SURFACE, VERIFY_CLI } from "@/interfaces/cli/verify";
import { branchScopesDir } from "@/lib/state-store";
import { RUN_PAYLOAD_REPORTING_FIXTURE } from "@testing/fixtures/verify/record-run/run-payload-reporting";
import { VERIFICATION_SURFACE_RULE } from "@testing/fixtures/verify/verification-surface";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  CHANGE_RUNS_TEST_GENERATOR,
  type ChangeRunsScenario,
  type RunComparisonScenario,
} from "@testing/generators/verify/change-runs";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { CLI_PATH, NODE_EXECUTABLE, PRODUCT_ROOT } from "@testing/harnesses/constants";
import {
  buildGitTestEnvironment,
  GIT_TEST_FLAGS,
  GIT_TEST_REF,
  GIT_TEST_SUBCOMMANDS,
  readGit,
  runGit,
} from "@testing/harnesses/git-test-constants";
import { sampleIdempotencyKey, samplePayloadFileName } from "@testing/harnesses/verify/payload-run";
import {
  GIT_COMMIT_IDENTITY_ARGS,
  initializeVerifyRepository,
  snapshotRepositoryState,
} from "@testing/harnesses/verify/repository";
import type { RepositoryStateEntry } from "@testing/harnesses/verify/run-repositories";

/** The bundle `bin/spx.js` loads; absent until `pnpm run build` produces it. */
const BUILT_CLI_BUNDLE = join(PRODUCT_ROOT, "dist", "cli.js");
const BUILT_CLI_MISSING_EXIT_CODE = 1;
const VERIFICATION_FIXTURE_TEMP_PREFIX = "verify-built-verification-";
const RECORD_RUN_FIXTURE_TEMP_PREFIX = "verify-built-record-run-";
const COMMIT_FILES_MESSAGE = "Add comparison fixture files";

/** Captured streams and exit code of one built-executable run. */
export interface BuiltVerificationCliRun {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

/** The flag spelling of a Commander option expression such as `--run <token>`. */
export function flagOf(optionExpression: string): string {
  const [flag] = optionExpression.split(" ");
  return flag;
}

async function requireBuiltCli(): Promise<void> {
  try {
    await access(BUILT_CLI_BUNDLE);
  } catch {
    throw new Error(`built spx executable not found at ${BUILT_CLI_BUNDLE}; run \`pnpm run build\` first`);
  }
}

function builtCliEnvironment(): NodeJS.ProcessEnv {
  const env = buildGitTestEnvironment();
  delete env[JOURNAL_CLI_ENV.BRANCH];
  return {
    ...env,
    [JOURNAL_CLI_ENV.BACKEND]: JOURNAL_BACKEND.LOCAL,
  };
}

/** Run `node bin/spx.js <argv...>` from `cwd`, piping `input` to stdin. */
async function runBuiltCli(
  cwd: string,
  argv: readonly string[],
  input?: string | Uint8Array,
): Promise<BuiltVerificationCliRun> {
  await requireBuiltCli();
  const result = await execa(
    NODE_EXECUTABLE,
    [CLI_PATH, ...argv],
    { cwd, env: builtCliEnvironment(), extendEnv: false, input: input ?? "", reject: false },
  );
  return {
    stdout: result.stdout,
    stderr: result.stderr,
    exitCode: result.exitCode ?? BUILT_CLI_MISSING_EXIT_CODE,
  };
}

/** Run `node bin/spx.js verification run <commandPath> <options>` from `cwd`, piping `input` to stdin. */
async function runBuiltVerificationRun(
  cwd: string,
  commandPath: readonly string[],
  options: readonly string[],
  input?: string | Uint8Array,
): Promise<BuiltVerificationCliRun> {
  return runBuiltCli(
    cwd,
    [
      VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
      VERIFICATION_RUN_CLI_SURFACE.runCommandName,
      ...commandPath,
      ...options,
    ],
    input,
  );
}

interface ChangesetRunRepository {
  readonly productDir: string;
  readonly baseCommit: string;
  readonly headCommit: string;
}

function changesetReviewSelectors(repository: ChangesetRunRepository): readonly string[] {
  return [
    flagOf(VERIFY_CLI.verificationTypeOption),
    VERIFY_VERIFICATION_TYPE.REVIEW,
    flagOf(VERIFY_CLI.scopeTypeOption),
    VERIFY_SCOPE_TYPE.CHANGESET,
    flagOf(VERIFY_CLI.scopeOption),
    `${repository.baseCommit}${VERIFY_SCOPE_SEPARATOR}${repository.headCommit}`,
  ];
}

async function commitRepositoryFiles(
  productDir: string,
  files: ReadonlyArray<{ readonly path: string; readonly content: string }>,
): Promise<string> {
  for (const file of files) {
    const absoluteFile = join(productDir, file.path);
    await mkdir(dirname(absoluteFile), { recursive: true });
    await writeFile(absoluteFile, file.content);
    await runGit(productDir, [GIT_TEST_SUBCOMMANDS.ADD, file.path]);
  }
  await runGit(productDir, [
    ...GIT_COMMIT_IDENTITY_ARGS,
    GIT_TEST_SUBCOMMANDS.COMMIT,
    GIT_TEST_FLAGS.COMMIT_MESSAGE,
    COMMIT_FILES_MESSAGE,
  ]);
  return readGit(productDir, [GIT_TEST_SUBCOMMANDS.REV_PARSE, GIT_TEST_REF.HEAD_NAME]);
}

function startedRunReport(start: BuiltVerificationCliRun, operation: string): VerifyStartReport {
  if (start.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    throw new Error(`built-cli harness: ${operation} failed: ${start.stderr}`);
  }
  return JSON.parse(start.stdout) as VerifyStartReport;
}

/** One unsealed review run recorded in the shared verification fixture. */
export interface BuiltStartedVerificationRun {
  readonly runToken: string;
  readonly branchSlug: string;
}

/**
 * Shared built-CLI fixture for `spx verification run list` and `compare`, built once in `beforeAll`:
 * one real Git repository holding two judged review runs of one Change across two commits whose
 * blobs differ in one judged file, plus one judged review run of a distinct Change.
 */
export interface BuiltVerificationRunsFixture {
  readonly scenario: ChangeRunsScenario;
  readonly comparison: RunComparisonScenario;
  readonly firstHead: string;
  readonly secondHead: string;
  readonly firstRun: BuiltStartedVerificationRun;
  readonly secondRun: BuiltStartedVerificationRun;
  readonly otherChangeRun: BuiltStartedVerificationRun;
  runListForChange(): Promise<BuiltVerificationCliRun>;
  runCompare(firstRunToken: string, secondRunToken: string): Promise<BuiltVerificationCliRun>;
  dispose(): Promise<void>;
}

async function startJudgedBuiltReviewRun(
  productDir: string,
  baseCommit: string,
  headCommit: string,
  judgedPaths: readonly string[],
  change: string,
): Promise<BuiltStartedVerificationRun> {
  const selectors = changesetReviewSelectors({ productDir, baseCommit, headCommit });
  const start = await runBuiltVerificationRun(
    productDir,
    [VERIFY_CLI.startCommandName],
    [...selectors, flagOf(VERIFY_CLI.inputOption), VERIFY_INPUT_SOURCE.STDIN, flagOf(VERIFY_CLI.changeOption), change],
    JSON.stringify(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.inputPayload())),
  );
  const report = startedRunReport(start, "start judged review run");
  const scopeIdentity = `${baseCommit}${VERIFY_SCOPE_SEPARATOR}${headCommit}`;
  const scopeUnit = sampleGeneratedValue(
    VERIFY_TEST_GENERATOR.judgedScopeUnit(VERIFY_VERIFICATION_TYPE.REVIEW, scopeIdentity, judgedPaths),
  );
  const scopeAdd = await runBuiltVerificationRun(
    productDir,
    [VERIFY_CLI.scopeCommandName, VERIFY_CLI.addCommandName],
    [
      ...selectors,
      flagOf(VERIFY_CLI.runOption),
      report.runToken,
      flagOf(VERIFY_CLI.payloadOption),
      VERIFY_INPUT_SOURCE.STDIN,
      flagOf(VERIFY_CLI.idempotencyKeyOption),
      sampleIdempotencyKey(),
    ],
    JSON.stringify(scopeUnit),
  );
  if (scopeAdd.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    throw new Error(`built-cli harness: scope add failed: ${scopeAdd.stderr}`);
  }
  const [branchSlug] = relative(branchScopesDir(productDir), report.locator.storageNamespace).split(sep);
  return { runToken: report.runToken, branchSlug };
}

/** Build the shared verification-runs Level 2 fixture once per test file. */
export async function createBuiltVerificationRunsFixture(): Promise<BuiltVerificationRunsFixture> {
  const scenario = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.scenario());
  const comparison = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.runComparison());
  const workspaceRoot = await realpath(await mkdtemp(join(tmpdir(), VERIFICATION_FIXTURE_TEMP_PREFIX)));
  const repoDir = join(workspaceRoot, "repo");
  await mkdir(repoDir);

  const initial = await initializeVerifyRepository(repoDir, scenario.filePath);
  const firstHead = await commitRepositoryFiles(repoDir, comparison.files);
  const secondHead = await commitRepositoryFiles(repoDir, [comparison.revision]);

  const [firstRun, secondRun, otherChangeRun] = await Promise.all([
    startJudgedBuiltReviewRun(repoDir, initial.baseCommit, firstHead, comparison.firstJudgedPaths, scenario.change),
    startJudgedBuiltReviewRun(repoDir, initial.baseCommit, secondHead, comparison.secondJudgedPaths, scenario.change),
    startJudgedBuiltReviewRun(
      repoDir,
      initial.baseCommit,
      secondHead,
      comparison.secondJudgedPaths,
      scenario.otherChange,
    ),
  ]);

  return {
    scenario,
    comparison,
    firstHead,
    secondHead,
    firstRun,
    secondRun,
    otherChangeRun,

    runListForChange(): Promise<BuiltVerificationCliRun> {
      return runBuiltCli(repoDir, [
        VERIFICATION_SURFACE_RULE.rootCommandName,
        VERIFICATION_SURFACE_RULE.runCommandName,
        VERIFICATION_SURFACE_RULE.listCommandName,
        VERIFICATION_SURFACE_RULE.changeFlag,
        scenario.change,
      ]);
    },

    runCompare(firstRunToken: string, secondRunToken: string): Promise<BuiltVerificationCliRun> {
      return runBuiltCli(repoDir, [
        VERIFICATION_SURFACE_RULE.rootCommandName,
        VERIFICATION_SURFACE_RULE.runCommandName,
        VERIFICATION_SURFACE_RULE.compareCommandName,
        VERIFICATION_SURFACE_RULE.changeFlag,
        scenario.change,
        VERIFICATION_SURFACE_RULE.runFlag,
        firstRunToken,
        VERIFICATION_SURFACE_RULE.runFlag,
        secondRunToken,
      ]);
    },

    async dispose(): Promise<void> {
      await rm(workspaceRoot, { recursive: true, force: true });
    },
  };
}

/** The built `paths`, `start --change`, and `status` runs captured once on the clean repository. */
export interface BuiltRunPathsAgainstStartObservation {
  readonly productDir: string;
  readonly change: string;
  readonly paths: BuiltVerificationCliRun;
  readonly start: BuiltVerificationCliRun;
  readonly startReport: VerifyStartReport;
  readonly status: BuiltVerificationCliRun;
  readonly statusReport: VerifyStatusReport;
  readonly runSelectors: readonly string[];
  readonly stateBeforePaths: readonly RepositoryStateEntry[];
  readonly stateAfterPaths: readonly RepositoryStateEntry[];
  readonly stateAfterStart: readonly RepositoryStateEntry[];
}

/** Shared built-CLI fixture for the minimal `record-run` Level 2 boundary cases, built once in `beforeAll`. */
export interface BuiltRecordRunFixture {
  readonly productDir: string;
  readonly pathsAgainstStart: BuiltRunPathsAgainstStartObservation;
  stageCheckoutPayload(content: string): Promise<string>;
  stageEscapingPayload(): Promise<{ readonly outsidePath: string; readonly linkName: string }>;
  idempotencyOption(): readonly string[];
  run(
    commandPath: readonly string[],
    options: readonly string[],
    input?: string,
    cwd?: string,
  ): Promise<BuiltVerificationCliRun>;
  dispose(): Promise<void>;
}

/** Build the single shared `record-run` Level 2 fixture once per test file. */
export async function createBuiltRecordRunFixture(): Promise<BuiltRecordRunFixture> {
  const workspaceRoot = await realpath(await mkdtemp(join(tmpdir(), RECORD_RUN_FIXTURE_TEMP_PREFIX)));
  const repoDir = join(workspaceRoot, "repo");
  await mkdir(repoDir);

  await initializeVerifyRepository(repoDir, RUN_PAYLOAD_REPORTING_FIXTURE.filePath);

  const reportingSelectors = [
    flagOf(VERIFY_CLI.verificationTypeOption),
    RUN_PAYLOAD_REPORTING_FIXTURE.verificationType,
    flagOf(VERIFY_CLI.scopeTypeOption),
    VERIFY_SCOPE_TYPE.FILE,
    flagOf(VERIFY_CLI.scopeOption),
    RUN_PAYLOAD_REPORTING_FIXTURE.filePath,
  ];
  const change = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.changeIdentity());

  const stateBeforePaths = await snapshotRepositoryState(repoDir);
  const pathsRun = await runBuiltVerificationRun(repoDir, [VERIFY_CLI.pathsCommandName], reportingSelectors);
  const stateAfterPaths = await snapshotRepositoryState(repoDir);
  const startRun = await runBuiltVerificationRun(
    repoDir,
    [VERIFY_CLI.startCommandName],
    [
      ...reportingSelectors,
      flagOf(VERIFY_CLI.inputOption),
      VERIFY_INPUT_SOURCE.STDIN,
      flagOf(VERIFY_CLI.changeOption),
      change,
    ],
    RUN_PAYLOAD_REPORTING_FIXTURE.input,
  );
  const stateAfterStart = await snapshotRepositoryState(repoDir);
  const startReport = startedRunReport(startRun, "start --change");
  const runSelectors = [...reportingSelectors, flagOf(VERIFY_CLI.runOption), startReport.runToken];
  const statusRun = await runBuiltVerificationRun(repoDir, [VERIFY_CLI.statusCommandName], runSelectors);
  if (statusRun.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    throw new Error(`built-cli harness: status failed: ${statusRun.stderr}`);
  }
  const statusReport = JSON.parse(statusRun.stdout) as VerifyStatusReport;

  const scopeUnit = JSON.stringify(
    sampleVerifyTestValue(
      VERIFY_TEST_GENERATOR.unjudgedScopeUnit(
        RUN_PAYLOAD_REPORTING_FIXTURE.verificationType,
        RUN_PAYLOAD_REPORTING_FIXTURE.filePath,
      ),
    ),
  );

  return {
    productDir: repoDir,
    pathsAgainstStart: {
      productDir: repoDir,
      change,
      paths: pathsRun,
      start: startRun,
      startReport,
      status: statusRun,
      statusReport,
      runSelectors,
      stateBeforePaths,
      stateAfterPaths,
      stateAfterStart,
    },

    async stageCheckoutPayload(content: string): Promise<string> {
      const name = samplePayloadFileName();
      await writeFile(join(repoDir, name), content);
      return name;
    },

    async stageEscapingPayload(): Promise<{ readonly outsidePath: string; readonly linkName: string }> {
      const outsidePath = join(repoDir, samplePayloadFileName());
      await writeFile(outsidePath, scopeUnit);
      const linkName = samplePayloadFileName();
      await symlink(outsidePath, join(startReport.payloadDirectory, linkName));
      return { outsidePath, linkName };
    },

    idempotencyOption: () => [flagOf(VERIFY_CLI.idempotencyKeyOption), sampleIdempotencyKey()],

    run(commandPath, options, input, cwd = repoDir): Promise<BuiltVerificationCliRun> {
      return runBuiltVerificationRun(cwd, commandPath, options, input);
    },

    async dispose(): Promise<void> {
      await rm(workspaceRoot, { recursive: true, force: true });
    },
  };
}
