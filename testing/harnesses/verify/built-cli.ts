/**
 * Built-executable Level 2 harness for the `spx verification run` command paths: runs `node bin/spx.js`
 * against a real Git repository built once per test file in a temporary directory, so Level 2
 * evidence exercises the packaged Commander wiring, standard-input reading, and process exit codes
 * without spinning up a fresh repository per case.
 *
 * @module testing/harnesses/verify/built-cli
 */

import { access, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";

import { execa } from "execa";

import { JOURNAL_CLI_ENV } from "@/commands/journal/cli";
import { VERIFY_CLI_EXIT_CODE, type VerifyStartReport, type VerifyStatusReport } from "@/commands/verify/cli";
import { JOURNAL_BACKEND } from "@/domains/journal/backend-selection";
import {
  VERIFY_EXPECTATIONS_FIELD,
  VERIFY_EXPECTATIONS_SCHEMA_VERSION,
  VERIFY_INPUT_SOURCE,
  VERIFY_SCOPE_SEPARATOR,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import { VERIFICATION_RUN_CLI_SURFACE, VERIFY_CLI } from "@/interfaces/cli/verify";
import { branchScopesDir, compareAsciiStrings, STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import { RUN_PAYLOAD_REPORTING_FIXTURE } from "@testing/fixtures/verify/record-run/run-payload-reporting";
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
  GIT_TEST_ENVIRONMENT_KEYS,
  GIT_TEST_FLAGS,
  GIT_TEST_REF,
  GIT_TEST_SUBCOMMANDS,
  readGit,
  runGit,
} from "@testing/harnesses/git-test-constants";
import {
  sampleDirectoryName,
  sampleIdempotencyKey,
  samplePayloadFileName,
} from "@testing/harnesses/verify/payload-run";
import { initializeVerifyRepository, snapshotRepositoryState } from "@testing/harnesses/verify/repository";
import type { RepositoryStateEntry } from "@testing/harnesses/verify/run-repositories";

/** The bundle `bin/spx.js` loads; absent until `pnpm run build` produces it. */
const BUILT_CLI_BUNDLE = join(PRODUCT_ROOT, "dist", "cli.js");
const BUILT_CLI_MISSING_EXIT_CODE = 1;
const VERIFICATION_FIXTURE_TEMP_PREFIX = "verify-built-verification-";
const RECORD_RUN_FIXTURE_TEMP_PREFIX = "verify-built-record-run-";
const EXPECTATIONS_FILE_NAME = "expectations.json";
const COMMIT_FILES_MESSAGE = "Add comparison fixture files";
const DELETE_FILE_MESSAGE = "Delete the file the base holds";
const HELP_FLAG = "--help";

/** Captured streams and exit code of one built-executable run. */
export interface BuiltVerificationCliRun {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

/** Every file under the store's branch scopes, keyed by its path relative to `.spx/branch/`, with its content. */
export type BuiltRunStoreSnapshot = Readonly<Record<string, string>>;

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

function builtCliEnvironment(gitDiscoveryCeiling?: string): NodeJS.ProcessEnv {
  const env = buildGitTestEnvironment();
  delete env[JOURNAL_CLI_ENV.BRANCH];
  return {
    ...env,
    ...(gitDiscoveryCeiling === undefined
      ? {}
      : { [GIT_TEST_ENVIRONMENT_KEYS.CEILING_DIRECTORIES]: gitDiscoveryCeiling }),
    [JOURNAL_CLI_ENV.BACKEND]: JOURNAL_BACKEND.LOCAL,
  };
}

/**
 * Run `node bin/spx.js verification run <commandPath> <options>` from `cwd`, piping `input` to stdin.
 * With `gitDiscoveryCeiling`, git's repository discovery for the run stops before that directory.
 */
async function runBuiltVerificationRun(
  cwd: string,
  commandPath: readonly string[],
  options: readonly string[],
  input?: string | Uint8Array,
  gitDiscoveryCeiling?: string,
): Promise<BuiltVerificationCliRun> {
  await requireBuiltCli();
  const result = await execa(
    NODE_EXECUTABLE,
    [
      CLI_PATH,
      VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
      VERIFICATION_RUN_CLI_SURFACE.runCommandName,
      ...commandPath,
      ...options,
    ],
    { cwd, env: builtCliEnvironment(gitDiscoveryCeiling), extendEnv: false, input: input ?? "", reject: false },
  );
  return {
    stdout: result.stdout,
    stderr: result.stderr,
    exitCode: result.exitCode ?? BUILT_CLI_MISSING_EXIT_CODE,
  };
}

async function readBranchScopesSnapshot(productDir: string): Promise<BuiltRunStoreSnapshot> {
  const root = branchScopesDir(productDir);
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort(compareAsciiStrings);
  const snapshot: Record<string, string> = {};
  for (const file of files) {
    snapshot[relative(root, file)] = await readFile(file, STATE_STORE_TEXT_ENCODING);
  }
  return snapshot;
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

function fileReviewSelectors(filePath: string): readonly string[] {
  return [
    flagOf(VERIFY_CLI.verificationTypeOption),
    VERIFY_VERIFICATION_TYPE.REVIEW,
    flagOf(VERIFY_CLI.scopeTypeOption),
    VERIFY_SCOPE_TYPE.FILE,
    flagOf(VERIFY_CLI.scopeOption),
    filePath,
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
  await runGit(productDir, [GIT_TEST_SUBCOMMANDS.COMMIT, GIT_TEST_FLAGS.COMMIT_MESSAGE, COMMIT_FILES_MESSAGE]);
  return readGit(productDir, [GIT_TEST_SUBCOMMANDS.REV_PARSE, GIT_TEST_REF.HEAD_NAME]);
}

async function deleteFileAndCommit(productDir: string, path: string): Promise<string> {
  await runGit(productDir, [GIT_TEST_SUBCOMMANDS.RM, path]);
  await runGit(productDir, [GIT_TEST_SUBCOMMANDS.COMMIT, GIT_TEST_FLAGS.COMMIT_MESSAGE, DELETE_FILE_MESSAGE]);
  return readGit(productDir, [GIT_TEST_SUBCOMMANDS.REV_PARSE, GIT_TEST_REF.HEAD_NAME]);
}

function startedRunReport(start: BuiltVerificationCliRun, operation: string): VerifyStartReport {
  if (start.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    throw new Error(`built-cli harness: ${operation} failed: ${start.stderr}`);
  }
  return JSON.parse(start.stdout) as VerifyStartReport;
}

async function startBuiltRun(
  cwd: string,
  selectors: readonly string[],
  change?: string,
  gitDiscoveryCeiling?: string,
): Promise<BuiltVerificationCliRun> {
  const input = JSON.stringify(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.inputPayload()));
  return runBuiltVerificationRun(
    cwd,
    [VERIFY_CLI.startCommandName],
    [
      ...selectors,
      flagOf(VERIFY_CLI.inputOption),
      VERIFY_INPUT_SOURCE.STDIN,
      ...(change === undefined ? [] : [flagOf(VERIFY_CLI.changeOption), change]),
    ],
    input,
    gitDiscoveryCeiling,
  );
}

/** One unsealed review run recorded in the shared verification fixture. */
export interface BuiltStartedVerificationRun {
  readonly runToken: string;
  readonly branchSlug: string;
}

/** Output and store snapshot after running `list` on the shared verification fixture. */
export interface BuiltVerificationListResult {
  readonly list: BuiltVerificationCliRun;
  readonly storeAfterList: BuiltRunStoreSnapshot;
}

/** Output and store snapshot after running `compare` on the shared verification fixture. */
export interface BuiltVerificationCompareResult {
  readonly compare: BuiltVerificationCliRun;
  readonly storeAfterCompare: BuiltRunStoreSnapshot;
}

/** Output and store snapshots for comparing a headed run with a headless run. */
export interface BuiltHeadlessRunComparisonObservation {
  readonly firstRun: VerifyStartReport;
  readonly secondRun: VerifyStartReport;
  readonly compare: BuiltVerificationCliRun;
  readonly storeBeforeCompare: BuiltRunStoreSnapshot;
  readonly storeAfterCompare: BuiltRunStoreSnapshot;
}

/**
 * Shared built-CLI fixture for `spx verification run list` and `compare`, built once in `beforeAll`:
 * one single-branch repository holding four review runs (two of the scenario's Change, one of another
 * Change, one serving no Change) plus one companion checkout holding a headless run of the Change.
 */
export interface BuiltVerificationRunsFixture {
  readonly scenario: ChangeRunsScenario;
  readonly comparison: RunComparisonScenario;
  readonly firstHead: string;
  readonly secondHead: string;
  readonly firstRun: BuiltStartedVerificationRun;
  readonly secondRun: BuiltStartedVerificationRun;
  readonly otherChangeRun: BuiltStartedVerificationRun;
  readonly changelessRun: BuiltStartedVerificationRun;
  readonly storeRoot: string;
  readonly storeBefore: BuiltRunStoreSnapshot;
  runListForChange(): Promise<BuiltVerificationListResult>;
  runListWithoutChange(): Promise<BuiltVerificationListResult>;
  runCompare(firstRunToken: string, secondRunToken: string): Promise<BuiltVerificationCompareResult>;
  runCompareWithHeadless(): Promise<BuiltHeadlessRunComparisonObservation>;
  dispose(): Promise<void>;
}

async function startJudgedBuiltReviewRun(
  productDir: string,
  baseCommit: string,
  headCommit: string,
  judgedPaths: readonly string[],
  change?: string,
): Promise<BuiltStartedVerificationRun> {
  const selectors = changesetReviewSelectors({ productDir, baseCommit, headCommit });
  const start = await startBuiltRun(productDir, selectors, change);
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
  const headlessRoot = join(workspaceRoot, "headless");
  const headlessProductDir = join(headlessRoot, "product");
  await mkdir(repoDir);
  await mkdir(headlessProductDir, { recursive: true });

  // 1. Build main repo and headless checkout in parallel; start the four main-repo runs in parallel.
  const [
    { firstHead, secondHead, firstRun, secondRun, otherChangeRun, changelessRun, storeRoot, storeBefore },
    { headlessFirstRun, headlessSecondRun, headlessStoreBefore },
  ] = await Promise.all([
    (async () => {
      const initial = await initializeVerifyRepository(repoDir, scenario.filePath);
      const firstHeadCommit = await commitRepositoryFiles(repoDir, comparison.files);
      const secondHeadCommit = await commitRepositoryFiles(repoDir, [comparison.revision]);

      const [first, second, otherChange, changeless] = await Promise.all([
        startJudgedBuiltReviewRun(
          repoDir,
          initial.baseCommit,
          firstHeadCommit,
          comparison.firstJudgedPaths,
          scenario.change,
        ),
        startJudgedBuiltReviewRun(
          repoDir,
          initial.baseCommit,
          secondHeadCommit,
          comparison.secondJudgedPaths,
          scenario.change,
        ),
        startJudgedBuiltReviewRun(
          repoDir,
          initial.baseCommit,
          secondHeadCommit,
          comparison.secondJudgedPaths,
          scenario.otherChange,
        ),
        startJudgedBuiltReviewRun(
          repoDir,
          initial.baseCommit,
          secondHeadCommit,
          comparison.secondJudgedPaths,
        ),
      ]);
      return {
        firstHead: firstHeadCommit,
        secondHead: secondHeadCommit,
        firstRun: first,
        secondRun: second,
        otherChangeRun: otherChange,
        changelessRun: changeless,
        storeRoot: branchScopesDir(repoDir),
        storeBefore: await readBranchScopesSnapshot(repoDir),
      };
    })(),
    (async () => {
      const second = startedRunReport(
        await startBuiltRun(headlessProductDir, fileReviewSelectors(scenario.filePath), scenario.change, headlessRoot),
        "file-scoped start outside a repository",
      );
      const headlessCommits = await initializeVerifyRepository(headlessProductDir, scenario.filePath);
      const first = startedRunReport(
        await startBuiltRun(
          headlessProductDir,
          changesetReviewSelectors({ productDir: headlessProductDir, ...headlessCommits }),
          scenario.change,
          headlessRoot,
        ),
        "changeset-scoped start in the repository",
      );
      return {
        headlessFirstRun: first,
        headlessSecondRun: second,
        headlessStoreBefore: await readBranchScopesSnapshot(headlessProductDir),
      };
    })(),
  ]);

  return {
    scenario,
    comparison,
    firstHead,
    secondHead,
    firstRun,
    secondRun,
    otherChangeRun,
    changelessRun,
    storeRoot,
    storeBefore,

    async runListForChange(): Promise<BuiltVerificationListResult> {
      const list = await runBuiltVerificationRun(
        repoDir,
        [VERIFY_CLI.listCommandName],
        [flagOf(VERIFY_CLI.changeOption), scenario.change],
      );
      return { list, storeAfterList: await readBranchScopesSnapshot(repoDir) };
    },

    async runListWithoutChange(): Promise<BuiltVerificationListResult> {
      const list = await runBuiltVerificationRun(repoDir, [VERIFY_CLI.listCommandName], []);
      return { list, storeAfterList: await readBranchScopesSnapshot(repoDir) };
    },

    async runCompare(firstRunToken: string, secondRunToken: string): Promise<BuiltVerificationCompareResult> {
      const compare = await runBuiltVerificationRun(
        repoDir,
        [VERIFY_CLI.compareCommandName],
        [
          flagOf(VERIFY_CLI.changeOption),
          scenario.change,
          flagOf(VERIFY_CLI.runOption),
          firstRunToken,
          flagOf(VERIFY_CLI.runOption),
          secondRunToken,
        ],
      );
      return { compare, storeAfterCompare: await readBranchScopesSnapshot(repoDir) };
    },

    async runCompareWithHeadless(): Promise<BuiltHeadlessRunComparisonObservation> {
      const compare = await runBuiltVerificationRun(
        headlessProductDir,
        [VERIFY_CLI.compareCommandName],
        [
          flagOf(VERIFY_CLI.changeOption),
          scenario.change,
          flagOf(VERIFY_CLI.runOption),
          headlessFirstRun.runToken,
          flagOf(VERIFY_CLI.runOption),
          headlessSecondRun.runToken,
        ],
        undefined,
        headlessRoot,
      );
      return {
        firstRun: headlessFirstRun,
        secondRun: headlessSecondRun,
        compare,
        storeBeforeCompare: headlessStoreBefore,
        storeAfterCompare: await readBranchScopesSnapshot(headlessProductDir),
      };
    },

    async dispose(): Promise<void> {
      await rm(workspaceRoot, { recursive: true, force: true });
    },
  };
}

/** The command path of every `spx verification run` subcommand, each below `spx verification run`. */
const BUILT_RUN_SUBCOMMAND_PATHS: readonly (readonly string[])[] = [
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

/** The built `--help` of one run subcommand, keyed by its command path. */
export interface BuiltRunHelp {
  readonly commandPath: readonly string[];
  readonly help: BuiltVerificationCliRun;
}

/** One rejected `paths` invocation captured before any run creates `.spx/`. */
export interface BuiltRunPathsRejectionObservation {
  readonly option: string;
  readonly run: BuiltVerificationCliRun;
  readonly stateBefore: readonly RepositoryStateEntry[];
  readonly stateAfter: readonly RepositoryStateEntry[];
}

/** The built `paths` run and following `start` run captured on the clean repository. */
export interface BuiltRunPathsAgainstStartObservation {
  readonly productDir: string;
  readonly paths: BuiltVerificationCliRun;
  readonly start: BuiltVerificationCliRun;
  readonly stateBeforePaths: readonly RepositoryStateEntry[];
  readonly stateAfterPaths: readonly RepositoryStateEntry[];
  readonly stateAfterStart: readonly RepositoryStateEntry[];
}

/** The `start --change` and `status` runs captured on the shared repository. */
export interface BuiltRunStartChangeObservation {
  readonly change: string;
  readonly start: BuiltVerificationCliRun;
  readonly status?: BuiltVerificationCliRun;
  readonly statusReport?: VerifyStatusReport;
}

/** An expectations-bound changeset run prepared on the shared repository. */
export interface BuiltBoundRun {
  readonly unaccountedPath: string;
  readonly unaccountedDeletedPath?: string;
  readonly terminalStatus: string;
  readonly expectationsFile: string;
  readonly selectors: readonly string[];
  readonly runSelectors: readonly string[];
  readonly start: BuiltVerificationCliRun;
}

/** A file-scoped review run started on the shared repository for payload-source checks. */
export interface BuiltPayloadRun {
  readonly productDir: string;
  readonly start: BuiltVerificationCliRun;
  readonly report: VerifyStartReport | undefined;
  readonly runSelectors: readonly string[];
  readonly scopeUnit: string;
  readonly finding: string;
  readonly terminalMetadata: string;
  idempotencyOption(): readonly string[];
  payloadDirectory(): string;
  stageRunPayload(content?: string): Promise<string>;
  stageInvocationDirectoryPayload(name: string): Promise<string>;
  stageCheckoutPayload(content?: string): Promise<string>;
  stageEscapingPayload(): Promise<{ readonly outsidePath: string; readonly linkName: string }>;
  run(
    commandPath: readonly string[],
    options: readonly string[],
    input?: string,
    cwd?: string,
  ): Promise<BuiltVerificationCliRun>;
}

/** Shared built-CLI fixture for all `record-run` Level 2 cases, built once in `beforeAll`. */
export interface BuiltRecordRunFixture {
  readonly helps: readonly BuiltRunHelp[];
  readonly pathsOmittedRejections: readonly BuiltRunPathsRejectionObservation[];
  readonly pathsForbiddenRejections: readonly BuiltRunPathsRejectionObservation[];
  readonly pathsAgainstStart: BuiltRunPathsAgainstStartObservation;
  readonly startChange: BuiltRunStartChangeObservation;
  readonly boundEveryChanged: BuiltBoundRun;
  readonly boundAllButOne: BuiltBoundRun;
  readonly boundHeldAndDeleted: BuiltBoundRun;
  run(
    commandPath: readonly string[],
    options: readonly string[],
    input?: string,
    cwd?: string,
  ): Promise<BuiltVerificationCliRun>;
  startPayloadRun(): Promise<BuiltPayloadRun>;
  dispose(): Promise<void>;
}

async function startBuiltBoundRunIn(
  productDir: string,
  baseCommit: string,
  headCommit: string,
  judgedPaths: readonly string[],
  unaccountedPath: string,
  expectationsFile: string,
  unaccountedDeletedPath?: string,
): Promise<BuiltBoundRun> {
  const selectors = changesetReviewSelectors({ productDir, baseCommit, headCommit });
  const scopeIdentity = `${baseCommit}${VERIFY_SCOPE_SEPARATOR}${headCommit}`;
  const evidence = sampleVerifyTestValue(
    VERIFY_TEST_GENERATOR.judgedEvidenceTerminalCase(VERIFY_VERIFICATION_TYPE.REVIEW, scopeIdentity, judgedPaths),
  );
  const start = await runBuiltVerificationRun(
    productDir,
    [VERIFY_CLI.startCommandName],
    [
      ...selectors,
      flagOf(VERIFY_CLI.inputOption),
      VERIFY_INPUT_SOURCE.STDIN,
      flagOf(VERIFY_CLI.expectationsOption),
      expectationsFile,
    ],
    JSON.stringify(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.inputPayload())),
  );
  const report = startedRunReport(start, "bound-run start");
  const runSelectors = [...selectors, flagOf(VERIFY_CLI.runOption), report.runToken];
  const scopeAdd = await runBuiltVerificationRun(
    productDir,
    [VERIFY_CLI.scopeCommandName, VERIFY_CLI.addCommandName],
    [
      ...runSelectors,
      flagOf(VERIFY_CLI.payloadOption),
      VERIFY_INPUT_SOURCE.STDIN,
      flagOf(VERIFY_CLI.idempotencyKeyOption),
      sampleVerifyTestValue(VERIFY_TEST_GENERATOR.argvIdempotencyKey()),
    ],
    JSON.stringify(evidence.payload),
  );
  if (scopeAdd.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    throw new Error(`built-cli harness: bound-run scope add failed: ${scopeAdd.stderr}`);
  }
  return {
    unaccountedPath,
    ...(unaccountedDeletedPath === undefined ? {} : { unaccountedDeletedPath }),
    terminalStatus: evidence.terminalStatus,
    expectationsFile,
    selectors,
    runSelectors,
    start,
  };
}

/** Build the single shared `record-run` Level 2 fixture once per test file. */
export async function createBuiltRecordRunFixture(): Promise<BuiltRecordRunFixture> {
  const workspaceRoot = await realpath(await mkdtemp(join(tmpdir(), RECORD_RUN_FIXTURE_TEMP_PREFIX)));
  const repoDir = join(workspaceRoot, "repo");
  await mkdir(repoDir);

  // 1. Run `--help` for all subcommands from workspaceRoot in parallel with repo setup.
  const helpsPromise = Promise.all(
    BUILT_RUN_SUBCOMMAND_PATHS.map(async (commandPath): Promise<BuiltRunHelp> => ({
      commandPath,
      help: await runBuiltVerificationRun(workspaceRoot, commandPath, [HELP_FLAG]),
    })),
  );

  // 2. Clean repo holding RUN_PAYLOAD_REPORTING_FIXTURE.filePath with no `.spx/` directory.
  const initial = await initializeVerifyRepository(repoDir, RUN_PAYLOAD_REPORTING_FIXTURE.filePath);

  // 3. Capture all 5 rejected `paths` invocations in parallel before any run creates `.spx/`.
  const drawnType = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.verificationType());
  const basePathOptions: ReadonlyArray<readonly [string, string]> = [
    [VERIFY_CLI.verificationTypeOption, drawnType],
    [VERIFY_CLI.scopeTypeOption, VERIFY_SCOPE_TYPE.FILE],
    [VERIFY_CLI.scopeOption, RUN_PAYLOAD_REPORTING_FIXTURE.filePath],
  ];
  const stateBeforeRejected = await snapshotRepositoryState(repoDir);
  const omittedSpecs = [VERIFY_CLI.verificationTypeOption, VERIFY_CLI.scopeTypeOption, VERIFY_CLI.scopeOption];
  const forbiddenSpecs = [VERIFY_CLI.runOption, VERIFY_CLI.inputOption];
  const [omittedRuns, forbiddenRuns] = await Promise.all([
    Promise.all(
      omittedSpecs.map((omitted) =>
        runBuiltVerificationRun(
          repoDir,
          [VERIFY_CLI.pathsCommandName],
          basePathOptions
            .filter(([expression]) => expression !== omitted)
            .flatMap(([expression, value]) => [flagOf(expression), value]),
        )
      ),
    ),
    Promise.all(
      forbiddenSpecs.map((forbidden) =>
        runBuiltVerificationRun(
          repoDir,
          [VERIFY_CLI.pathsCommandName],
          [
            ...basePathOptions,
            [forbidden, sampleVerifyTestValue(VERIFY_TEST_GENERATOR.changeIdentity())] as const,
          ].flatMap(([expression, value]) => [flagOf(expression), value]),
        )
      ),
    ),
  ]);
  const stateAfterRejected = await snapshotRepositoryState(repoDir);
  const pathsOmittedRejections: BuiltRunPathsRejectionObservation[] = omittedSpecs.map((option, index) => ({
    option,
    run: omittedRuns[index],
    stateBefore: stateBeforeRejected,
    stateAfter: stateAfterRejected,
  }));
  const pathsForbiddenRejections: BuiltRunPathsRejectionObservation[] = forbiddenSpecs.map((option, index) => ({
    option,
    run: forbiddenRuns[index],
    stateBefore: stateBeforeRejected,
    stateAfter: stateAfterRejected,
  }));

  // 4. Capture `paths` followed by `start` against the still-clean `.spx/`-free repository.
  const reportingSelectors = [
    flagOf(VERIFY_CLI.verificationTypeOption),
    RUN_PAYLOAD_REPORTING_FIXTURE.verificationType,
    flagOf(VERIFY_CLI.scopeTypeOption),
    VERIFY_SCOPE_TYPE.FILE,
    flagOf(VERIFY_CLI.scopeOption),
    RUN_PAYLOAD_REPORTING_FIXTURE.filePath,
  ];
  const stateBeforePaths = stateAfterRejected;
  const pathsRun = await runBuiltVerificationRun(repoDir, [VERIFY_CLI.pathsCommandName], reportingSelectors);
  const stateAfterPaths = await snapshotRepositoryState(repoDir);
  const startRun = await runBuiltVerificationRun(
    repoDir,
    [VERIFY_CLI.startCommandName],
    [...reportingSelectors, flagOf(VERIFY_CLI.inputOption), VERIFY_INPUT_SOURCE.STDIN],
    RUN_PAYLOAD_REPORTING_FIXTURE.input,
  );
  const stateAfterStart = await snapshotRepositoryState(repoDir);
  const pathsAgainstStart: BuiltRunPathsAgainstStartObservation = {
    productDir: repoDir,
    paths: pathsRun,
    start: startRun,
    stateBeforePaths,
    stateAfterPaths,
    stateAfterStart,
  };

  // 5. Commit additional files and a deletion commit for changeset-scoped bound runs.
  const comparison = sampleGeneratedValue(
    CHANGE_RUNS_TEST_GENERATOR.runComparison().filter(
      (candidate) => !candidate.files.some((file) => file.path === RUN_PAYLOAD_REPORTING_FIXTURE.filePath),
    ),
  );
  const filesCommit = await commitRepositoryFiles(repoDir, comparison.files);
  const deletedCommit = await deleteFileAndCommit(repoDir, RUN_PAYLOAD_REPORTING_FIXTURE.filePath);

  const change = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.changeIdentity());
  const changeSelectors = changesetReviewSelectors({
    productDir: repoDir,
    baseCommit: initial.baseCommit,
    headCommit: filesCommit,
  });
  const expectationsFile = join(workspaceRoot, EXPECTATIONS_FILE_NAME);
  await writeFile(
    expectationsFile,
    JSON.stringify({ [VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION]: VERIFY_EXPECTATIONS_SCHEMA_VERSION }),
  );
  const heldPaths = comparison.files.map((file) => file.path);
  const allAddedPaths = [RUN_PAYLOAD_REPORTING_FIXTURE.filePath, ...heldPaths];
  const unaccountedPath = comparison.secondOnlyPath;

  // 6. Start the independent change and expectations-bound runs in parallel, awaiting `--help`.
  const [helps, startChange, boundEveryChanged, boundAllButOne, boundHeldAndDeleted] = await Promise.all([
    helpsPromise,
    (async (): Promise<BuiltRunStartChangeObservation> => {
      const startChangeRun = await startBuiltRun(repoDir, changeSelectors, change);
      if (startChangeRun.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
        return { change, start: startChangeRun };
      }
      const { runToken } = JSON.parse(startChangeRun.stdout) as VerifyStartReport;
      const status = await runBuiltVerificationRun(
        repoDir,
        [VERIFY_CLI.statusCommandName],
        [...changeSelectors, flagOf(VERIFY_CLI.runOption), runToken],
      );
      return status.exitCode === VERIFY_CLI_EXIT_CODE.OK
        ? { change, start: startChangeRun, status, statusReport: JSON.parse(status.stdout) as VerifyStatusReport }
        : { change, start: startChangeRun, status };
    })(),
    startBuiltBoundRunIn(
      repoDir,
      initial.baseCommit,
      filesCommit,
      allAddedPaths,
      unaccountedPath,
      expectationsFile,
    ),
    startBuiltBoundRunIn(
      repoDir,
      initial.baseCommit,
      filesCommit,
      allAddedPaths.filter((path) => path !== unaccountedPath),
      unaccountedPath,
      expectationsFile,
    ),
    startBuiltBoundRunIn(
      repoDir,
      initial.headCommit,
      deletedCommit,
      heldPaths.filter((path) => path !== unaccountedPath),
      unaccountedPath,
      expectationsFile,
      RUN_PAYLOAD_REPORTING_FIXTURE.filePath,
    ),
  ]);

  const payloadScopeFile = comparison.files[0].path;

  return {
    helps,
    pathsOmittedRejections,
    pathsForbiddenRejections,
    pathsAgainstStart,
    startChange,
    boundEveryChanged,
    boundAllButOne,
    boundHeldAndDeleted,

    run(commandPath, options, input, cwd = repoDir): Promise<BuiltVerificationCliRun> {
      return runBuiltVerificationRun(cwd, commandPath, options, input);
    },

    async startPayloadRun(): Promise<BuiltPayloadRun> {
      const selectors = fileReviewSelectors(payloadScopeFile);
      const start = await runBuiltVerificationRun(
        repoDir,
        [VERIFY_CLI.startCommandName],
        [...selectors, flagOf(VERIFY_CLI.inputOption), VERIFY_INPUT_SOURCE.STDIN],
        payloadScopeFile,
      );
      const report = start.exitCode === VERIFY_CLI_EXIT_CODE.OK
        ? (JSON.parse(start.stdout) as VerifyStartReport)
        : undefined;
      const scopeUnit = JSON.stringify(
        sampleVerifyTestValue(
          VERIFY_TEST_GENERATOR.unjudgedScopeUnit(VERIFY_VERIFICATION_TYPE.REVIEW, payloadScopeFile),
        ),
      );
      const payloadDirectory = (): string => {
        if (report === undefined) throw new Error(`start reported no payload directory: ${start.stderr}`);
        return report.payloadDirectory;
      };
      return {
        productDir: repoDir,
        start,
        report,
        runSelectors: [...selectors, flagOf(VERIFY_CLI.runOption), report?.runToken ?? ""],
        scopeUnit,
        finding: JSON.stringify(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.reviewFinding())),
        terminalMetadata: JSON.stringify(
          sampleVerifyTestValue(VERIFY_TEST_GENERATOR.reviewChangesRequestedTerminalMetadata()),
        ),
        stageRunPayload: async (content = scopeUnit) => {
          const name = samplePayloadFileName();
          await writeFile(join(payloadDirectory(), name), content);
          return name;
        },
        stageEscapingPayload: async () => {
          const outsidePath = join(repoDir, samplePayloadFileName());
          await writeFile(outsidePath, scopeUnit);
          const linkName = samplePayloadFileName();
          await symlink(outsidePath, join(payloadDirectory(), linkName));
          return { outsidePath, linkName };
        },
        stageInvocationDirectoryPayload: async (name) => {
          const directory = join(repoDir, sampleDirectoryName());
          await mkdir(directory);
          await writeFile(join(directory, name), scopeUnit);
          return directory;
        },
        stageCheckoutPayload: async (content = scopeUnit) => {
          const name = samplePayloadFileName();
          await writeFile(join(repoDir, name), content);
          return name;
        },
        idempotencyOption: () => [flagOf(VERIFY_CLI.idempotencyKeyOption), sampleIdempotencyKey()],
        payloadDirectory,
        run: (commandPath, options, input, cwd = repoDir) => runBuiltVerificationRun(cwd, commandPath, options, input),
      };
    },

    async dispose(): Promise<void> {
      await rm(workspaceRoot, { recursive: true, force: true });
    },
  };
}
