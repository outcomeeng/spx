/**
 * Real-boundary Level 2 harness for the `spx verification <type> run` command surface.
 *
 * Builds the temporary git repositories once per test file so every Level 2 case runs against the
 * shared fixture: one product carrying the linked Vitest toolchain and a committed passing test
 * suite for the built CLI agreement check, and one runnerless product with a detached linked
 * worktree for production root resolution and worktree-shared store placement.
 */
import { access, copyFile, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";

import { execa } from "execa";

import { JOURNAL_CLI_ENV } from "@/commands/journal/cli";
import type { ExecuteRunReport } from "@/commands/verification-exec";
import { JOURNAL_BACKEND } from "@/domains/journal/backend-selection";
import { VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import { EXECUTE_RUN_CLI_SURFACE, VERIFICATION_RUN_CLI_SURFACE, verifyDomain } from "@/interfaces/cli/verify";
import { defaultStateStoreFileSystem } from "@/lib/state-store";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import { TYPESCRIPT_MARKER } from "@/validation/discovery/language-finder";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { TEST_DISPATCH_GENERATOR } from "@testing/generators/testing/dispatch";
import { CLI_PATH, NODE_EXECUTABLE, PRODUCT_ROOT } from "@testing/harnesses/constants";
import {
  buildGitTestEnvironment,
  GIT_TEST_COMMAND,
  GIT_TEST_FLAGS,
  GIT_TEST_SUBCOMMANDS,
} from "@testing/harnesses/git-test-constants";
import { writeTestFileFixture } from "@testing/harnesses/testing/harness";
import { linkProductRunnerToolchain } from "@testing/harnesses/testing/journal-reporter";
import {
  type GeneratedTestProduct,
  productRootNodePath,
  type RecordedRunObservation,
  recordedRuns,
} from "@testing/harnesses/verify/execute-run";

const BUILT_CLI_BUNDLE = join(PRODUCT_ROOT, "dist", "cli.js");
const VITEST_FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "fixtures", "vitest");
const PASSING_FIXTURE = "passing.test.ts.fixture";
const TEMP_PREFIX = "spx-execute-run-boundary-";
const EMPTY_TYPESCRIPT_MARKER = "{}";
const LINKED_WORKTREE_DIRECTORY = "linked";
const INITIAL_COMMIT_MESSAGE = "initial";
const GIT_IDENTITY_OVERRIDES = ["user.name=spx", "user.email=spx@example.invalid"] as const;

/** What the built `spx verification test run` executable returned from a nested directory. */
export interface BuiltExecuteRunObservation {
  readonly productDir: string;
  readonly invocationDir: string;
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
  readonly report: ExecuteRunReport | undefined;
}

/** What the whole production command path wrote and recorded for one parsed command line. */
export interface ExecuteRunProductionObservation {
  readonly product: GeneratedTestProduct;
  /** The directory the program was started from. */
  readonly invocationDir: string;
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | undefined;
  /** The structured result parsed from standard output, or `undefined` when nothing was written there. */
  readonly report: ExecuteRunReport | undefined;
  /** Every run the recorder opened in the product's own store, with its sealed state. */
  readonly recordedRuns: readonly RecordedRunObservation[];
}

/** What the production command path wrote and recorded when started inside a linked worktree. */
export interface ExecuteRunLinkedWorktreeObservation {
  /** The main checkout's root — the Git common-dir product root the linked worktree shares. */
  readonly mainDir: string;
  /** The linked worktree's root — the local worktree root the invocation directory resolves to. */
  readonly linkedDir: string;
  /** The directory the program was started from, inside the linked worktree. */
  readonly invocationDir: string;
  /** The structured result parsed from standard output, or `undefined` when nothing was written there. */
  readonly report: ExecuteRunReport | undefined;
  /** Every run the recorder opened under the main checkout's store, with its sealed state. */
  readonly mainRecordedRuns: readonly RecordedRunObservation[];
  /** Every run the recorder opened under the linked worktree's own store, with its sealed state. */
  readonly linkedRecordedRuns: readonly RecordedRunObservation[];
}

/** Shared real-boundary fixture built once per test file and disposed in `afterAll`. */
export interface ExecuteRunBoundaryFixture {
  observeBuiltPassingRun(): Promise<BuiltExecuteRunObservation>;
  observeThroughProduction(
    selectInvocationDir: (product: GeneratedTestProduct) => string,
  ): Promise<ExecuteRunProductionObservation>;
  observeThroughLinkedWorktree(): Promise<ExecuteRunLinkedWorktreeObservation>;
  dispose(): Promise<void>;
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

async function materializeDiskTestProduct(tempDir: string): Promise<GeneratedTestProduct> {
  await execa(GIT_TEST_COMMAND, [GIT_TEST_SUBCOMMANDS.INIT, GIT_TEST_FLAGS.QUIET], {
    cwd: tempDir,
    env: buildGitTestEnvironment(),
    extendEnv: false,
  });
  const productDir = await realpath(tempDir);
  const [firstNode, secondNode] = sampleGeneratedValue(TEST_DISPATCH_GENERATOR.distinctNodePaths());
  const descendantNode = sampleGeneratedValue(TEST_DISPATCH_GENERATOR.descendantOf(secondNode));
  const firstTest = sampleGeneratedValue(TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, firstNode));
  const secondTest = sampleGeneratedValue(
    TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, secondNode),
  );
  const descendantTest = sampleGeneratedValue(
    TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, descendantNode),
  );
  await writeTestFileFixture(productDir, firstTest);
  await writeTestFileFixture(productDir, secondTest);
  await writeTestFileFixture(productDir, descendantTest);
  return {
    productDir,
    gitRepository: true,
    nodePaths: [productRootNodePath(firstNode), productRootNodePath(secondNode)],
    descendantNodePath: productRootNodePath(descendantNode),
    testPaths: [firstTest, secondTest, descendantTest],
  };
}

/**
 * Builds the shared execute-run boundary fixture once:
 * - a temp git repo with one passing TypeScript test file and linked Vitest toolchain for the built CLI
 * - a runnerless temp git repo plus detached linked worktree for production root & store resolution
 */
export async function createExecuteRunBoundaryFixture(): Promise<ExecuteRunBoundaryFixture> {
  const workspaceRoot = await realpath(await mkdtemp(join(tmpdir(), TEMP_PREFIX)));
  const passingDir = join(workspaceRoot, "passing");
  const runnerlessDir = join(workspaceRoot, "runnerless");
  const linkedParentDir = join(workspaceRoot, "linked-parent");
  await mkdir(passingDir);
  await mkdir(runnerlessDir);
  await mkdir(linkedParentDir);

  const cleanGitEnv = buildGitTestEnvironment();
  const runCleanGit = (cwd: string, args: readonly string[]) =>
    execa(GIT_TEST_COMMAND, [...args], { cwd, env: cleanGitEnv, extendEnv: false });

  // 1. Passing product for the built CLI agreement scenario.
  await runCleanGit(passingDir, [GIT_TEST_SUBCOMMANDS.INIT, GIT_TEST_FLAGS.QUIET]);
  await writeFile(join(passingDir, TYPESCRIPT_MARKER), EMPTY_TYPESCRIPT_MARKER);
  await linkProductRunnerToolchain(passingDir);
  const [passingNode] = sampleGeneratedValue(TEST_DISPATCH_GENERATOR.distinctNodePaths());
  const passingTestPath = sampleGeneratedValue(
    TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, passingNode),
  );
  const passingTestAbsolute = join(passingDir, passingTestPath);
  await mkdir(dirname(passingTestAbsolute), { recursive: true });
  await copyFile(join(VITEST_FIXTURE_DIR, PASSING_FIXTURE), passingTestAbsolute);
  const passingInvocationDir = dirname(passingTestAbsolute);

  // 2. Runnerless product + detached linked worktree for production root and store checks.
  const runnerlessProduct = await materializeDiskTestProduct(runnerlessDir);
  await writeFile(join(runnerlessProduct.productDir, TYPESCRIPT_MARKER), EMPTY_TYPESCRIPT_MARKER);
  await runCleanGit(runnerlessProduct.productDir, [GIT_TEST_SUBCOMMANDS.ADD, GIT_TEST_FLAGS.ALL]);
  await runCleanGit(runnerlessProduct.productDir, [
    ...GIT_IDENTITY_OVERRIDES.flatMap((override) => [GIT_TEST_FLAGS.CONFIG_OVERRIDE, override]),
    GIT_TEST_SUBCOMMANDS.COMMIT,
    GIT_TEST_FLAGS.QUIET,
    GIT_TEST_FLAGS.COMMIT_MESSAGE,
    INITIAL_COMMIT_MESSAGE,
  ]);
  const linkedTarget = join(linkedParentDir, LINKED_WORKTREE_DIRECTORY);
  await runCleanGit(runnerlessProduct.productDir, [
    GIT_TEST_SUBCOMMANDS.WORKTREE,
    GIT_TEST_SUBCOMMANDS.ADD,
    GIT_TEST_FLAGS.DETACH,
    linkedTarget,
  ]);
  const linkedDir = await realpath(linkedTarget);

  return {
    async observeBuiltPassingRun(): Promise<BuiltExecuteRunObservation> {
      await requireBuiltCli();
      const result = await execa(
        NODE_EXECUTABLE,
        [
          CLI_PATH,
          VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
          VERIFY_VERIFICATION_TYPE.TEST,
          EXECUTE_RUN_CLI_SURFACE.runVerbName,
        ],
        {
          cwd: passingInvocationDir,
          env: builtCliEnvironment(),
          extendEnv: false,
          reject: false,
        },
      );
      const stdout = typeof result.stdout === "string" ? result.stdout : String(result.stdout);
      const stderr = typeof result.stderr === "string" ? result.stderr : String(result.stderr);
      const trimmed = stdout.trim();
      return {
        productDir: passingDir,
        invocationDir: passingInvocationDir,
        stdout,
        stderr,
        exitCode: result.exitCode ?? 1,
        report: trimmed.length === 0 ? undefined : JSON.parse(trimmed) as ExecuteRunReport,
      };
    },

    async observeThroughProduction(
      selectInvocationDir: (product: GeneratedTestProduct) => string,
    ): Promise<ExecuteRunProductionObservation> {
      const stdout: string[] = [];
      const stderr: string[] = [];
      let exitCode: number | undefined;
      const invocationDir = selectInvocationDir(runnerlessProduct);
      const program = createCliProgram({
        domains: [verifyDomain],
        processCwd: () => invocationDir,
        writeStdout: (output) => stdout.push(output),
        writeStderr: (output) => stderr.push(output),
        setExitCode: (code) => {
          exitCode = code;
        },
      });
      await program.parseAsync(
        [
          VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
          VERIFY_VERIFICATION_TYPE.TEST,
          EXECUTE_RUN_CLI_SURFACE.runVerbName,
        ],
        { from: SPX_COMMANDER_PARSE_SOURCE },
      );
      const written = stdout.join("");
      return {
        product: runnerlessProduct,
        invocationDir,
        stdout: written,
        stderr: stderr.join(""),
        exitCode,
        report: written.length === 0 ? undefined : JSON.parse(written) as ExecuteRunReport,
        recordedRuns: await recordedRuns(defaultStateStoreFileSystem, runnerlessProduct.productDir),
      };
    },

    async observeThroughLinkedWorktree(): Promise<ExecuteRunLinkedWorktreeObservation> {
      const invocationDir = join(linkedDir, posix.dirname(runnerlessProduct.testPaths[0]));
      const stdout: string[] = [];
      const program = createCliProgram({
        domains: [verifyDomain],
        processCwd: () => invocationDir,
        writeStdout: (output) => stdout.push(output),
        writeStderr: () => undefined,
        setExitCode: () => undefined,
      });
      await program.parseAsync(
        [
          VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
          VERIFY_VERIFICATION_TYPE.TEST,
          EXECUTE_RUN_CLI_SURFACE.runVerbName,
        ],
        { from: SPX_COMMANDER_PARSE_SOURCE },
      );
      const written = stdout.join("");
      return {
        mainDir: runnerlessProduct.productDir,
        linkedDir,
        invocationDir,
        report: written.length === 0 ? undefined : JSON.parse(written) as ExecuteRunReport,
        mainRecordedRuns: await recordedRuns(defaultStateStoreFileSystem, runnerlessProduct.productDir),
        linkedRecordedRuns: await recordedRuns(defaultStateStoreFileSystem, linkedDir),
      };
    },

    async dispose(): Promise<void> {
      await rm(workspaceRoot, { recursive: true, force: true });
    },
  };
}
