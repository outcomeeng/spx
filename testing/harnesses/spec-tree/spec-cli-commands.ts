/**
 * What the spec commands run over in a test, held in memory: a product tree with its repository and the
 * store its testing runs record in, and the operations that build and read its state.
 *
 * @module testing/harnesses/spec-tree/spec-cli-commands
 */

import { join } from "node:path";

import { createNodeOutcomeResolver } from "@/commands/spec/node-outcome-resolver";
import { statusCommand } from "@/commands/spec/status";
import { runTestsCommand } from "@/commands/test";
import type { GitDependencies } from "@/lib/git/root";
import {
  classifyNodeStatus,
  createNodeStatusFile,
  createNodeStatusMechanismRecord,
  hasNodeStatusVerificationReferences,
  NODE_STATUS_CLAIM_SHAPE,
  NODE_STATUS_EVIDENCE_OUTCOME,
  NODE_STATUS_FILENAME,
  NODE_STATUS_VERIFICATION_MECHANISM,
  type NodeAttributedResultResolver,
  type NodeOutcomeResolver,
  type NodeReadPathResolver,
  type NodeStatusClaim,
  type NodeStatusClaimDifference,
  type NodeStatusEvidenceOutcome,
  type NodeStatusFile,
  readNodeStatus,
  serializeNodeStatus,
  serializeNodeStatusClaim,
} from "@/lib/node-status";
import { SPEC_TREE_CONFIG, SPEC_TREE_EVIDENCE_FILE, SPEC_TREE_GRAMMAR } from "@/lib/spec-tree";
import { ERROR_CODE_NOT_FOUND, hasErrorCode } from "@/lib/state-store";
import type { TerminalText } from "@/lib/terminal-text/terminal-text";
import { testingRegistry } from "@/test/registry";
import {
  TEST_PATH_VERDICT,
  testingRunsDir,
  type TestPathVerdictValue,
  type TestRunStateFileSystem,
} from "@/test/run-state";
import { CLASSIFICATION_TEST } from "@testing/fixtures/node-status/payloads";
import { MINIMAL_SPEC_TREE_CONFIG } from "@testing/generators/config/config";
import { createClaimedTestStatus } from "@testing/generators/node-status/node-status";
import { evidenceFileNameFor, evidenceSubject } from "@testing/generators/spec-tree/evidence-file-name";
import { sampleSpecTreeTestValue, SPEC_TREE_TEST_GENERATOR } from "@testing/generators/spec-tree/spec-tree";
import { listFilePaths } from "@testing/harnesses/file-tree-walk";
import { type PinnedNodeRepository, readNodeStatusFiles } from "@testing/harnesses/node-status/node-status";
import {
  type ProductFiles,
  type StatusProduct,
  type StatusTarget,
  statusTargetOf,
  withInMemoryStatusProduct,
} from "@testing/harnesses/node-status/status-product";
import {
  createCurrentSpecTreeEnv,
  type CurrentSpecTreeEnv,
  type SpecTreeEnv,
} from "@testing/harnesses/spec-tree/spec-tree-env";
import { createDelegatingStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";
import { SIMULATED_EXIT_CODE, SIMULATED_REPORT } from "@testing/harnesses/testing/simulated-report";
import { createRecordingCommandRunner } from "@testing/harnesses/testing/typescript-recording-runner";

/** A product tree the status commands run over, with the repository it may be tracked in. */
export interface StatusTree extends StatusProduct {
  readonly env: CurrentSpecTreeEnv;
  /** Spread into a command's options, so it runs over this product. */
  readonly target: StatusTarget & { readonly cwd: string };
}

/** Hands the callback a product under the minimal spec-tree configuration that holds no node. */
export function withEmptyStatusTree(callback: (tree: StatusTree) => Promise<void>): Promise<void> {
  return withInMemoryStatusProduct(MINIMAL_SPEC_TREE_CONFIG, (product) =>
    callback({
      ...product,
      env: createCurrentSpecTreeEnv(product.env, {}),
      target: { ...statusTargetOf(product), cwd: product.env.productDir },
    }));
}

/** Hands the callback a product whose tree holds the representative fixture. */
export function withStatusTree(callback: (tree: StatusTree) => Promise<void>): Promise<void> {
  return withEmptyStatusTree(async (tree) => {
    await tree.env.materialize();
    await callback(tree);
  });
}

/** The product testing runs are recorded in and read back from. */
export interface TestingRunProduct {
  readonly env: ProductFiles;
  readonly git: GitDependencies;
  readonly stateFiles: TestRunStateFileSystem;
}

/** Whether anything recorded a testing run in the product: a run writes its evidence to the testing runs directory. */
export async function holdsTestingRuns({ env, stateFiles }: TestingRunProduct): Promise<boolean> {
  const runsDir = testingRunsDir(env.productDir);
  if ((await listFilePaths(env.files, env.productDir)).some((path) => path.startsWith(runsDir))) return true;
  try {
    await stateFiles.lstat(runsDir);
    return true;
  } catch (error) {
    if (hasErrorCode(error, ERROR_CODE_NOT_FOUND)) return false;
    throw error;
  }
}

/**
 * The production resolver over the testing evidence recorded in the product, as the `--update` descriptor
 * composes it, reading run states through `fs` when a test gives one.
 */
export function recordedEvidenceResolverFor(
  product: TestingRunProduct,
  fs: TestRunStateFileSystem = product.stateFiles,
): (productDir: string) => NodeOutcomeResolver {
  return (productDir) =>
    createNodeOutcomeResolver({ productDir, registry: testingRegistry, fs, files: product.env.files });
}

/**
 * A controlled resolver under the combinatorial-cost exception: it reports
 * every evidence path at `outcome`, so a case exercises status writing and
 * rollup apart from the production resolver's recorded-evidence logic.
 */
export function uniformOutcomeResolverFor(outcome: NodeStatusEvidenceOutcome): () => NodeOutcomeResolver {
  return () => (_nodeId, evidencePaths) =>
    Promise.resolve(Object.fromEntries(evidencePaths.map((path) => [path, outcome])));
}

/**
 * A recording test-run-state filesystem under the observability exception: it
 * reads through `files` and counts each read of a watched path, so the test
 * decides how often staleness inputs were computed.
 */
export function createReadCountingTestRunStateFileSystem(
  files: TestRunStateFileSystem,
  watched: ReadonlySet<string>,
): {
  readonly fs: TestRunStateFileSystem;
  readonly readCount: (path: string) => number;
} {
  const counts = new Map<string, number>();
  return {
    fs: createDelegatingStateStoreFileSystem(files, {
      readFile: async (path, encoding) => {
        if (watched.has(path)) counts.set(path, (counts.get(path) ?? 0) + 1);
        return files.readFile(path, encoding);
      },
    }),
    readCount: (path) => counts.get(path) ?? 0,
  };
}

/** Appends a passing case to an evidence file, so any run recorded against its earlier content is stale. */
export async function changeNodeEvidenceContent(
  env: SpecTreeEnv,
  evidenceFile: string,
): Promise<void> {
  await env.writeRaw(evidenceFile, `${await env.readFile(evidenceFile)}${CLASSIFICATION_TEST}`);
}

/** A TypeScript spec-tree evidence path (`<slug>.<mode>.<level>.test.ts`) under `nodePath`'s tests directory. */
export function nodeEvidencePath(nodePath: string, evidenceIndex = 0): string {
  const [mode] = SPEC_TREE_EVIDENCE_FILE.MODES;
  const [level] = SPEC_TREE_EVIDENCE_FILE.LEVELS;
  const slug = sampleSpecTreeTestValue(SPEC_TREE_TEST_GENERATOR.sourceSlug(), evidenceIndex);
  const filename = evidenceFileNameFor(
    [evidenceSubject(slug), mode, level],
    SPEC_TREE_EVIDENCE_FILE.TAILS.TYPESCRIPT,
  );
  return [SPEC_TREE_CONFIG.ROOT_DIRECTORY, nodePath, SPEC_TREE_EVIDENCE_FILE.DIRECTORY_NAME, filename].join(
    SPEC_TREE_GRAMMAR.PATH_SEPARATOR,
  );
}

/**
 * Writes an empty TypeScript evidence file under the node, so the node reaches
 * the test-outcome stage and the TypeScript runner dispatches it; returns its
 * product-relative path.
 */
export async function addNodeTestFile(
  env: Pick<SpecTreeEnv, "writeRaw">,
  nodePath: string,
  evidenceIndex = 0,
): Promise<string> {
  const evidenceFile = nodeEvidencePath(nodePath, evidenceIndex);
  await env.writeRaw(evidenceFile, "");
  return evidenceFile;
}

/** The product-relative path of a node's committed status claim. */
export function nodeStatusPath(nodePath: string): string {
  return [SPEC_TREE_CONFIG.ROOT_DIRECTORY, nodePath, NODE_STATUS_FILENAME].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR);
}

/** Writes a committed status claim recording one passing test reference at `evidencePath`. */
export async function writePassingStatusClaim(
  env: CurrentSpecTreeEnv,
  nodePath: string,
  evidencePath: string,
): Promise<void> {
  await env.writeRaw(
    nodeStatusPath(nodePath),
    serializeNodeStatus(createNodeStatusFile({
      [NODE_STATUS_VERIFICATION_MECHANISM.TEST]: createNodeStatusMechanismRecord({
        [evidencePath]: NODE_STATUS_EVIDENCE_OUTCOME.PASSED,
      }),
    })),
  );
}

/** The node's recorded status claim, or `undefined` when no claim was written. */
export async function readRecordedStatusFile(
  env: CurrentSpecTreeEnv,
  nodePath: string,
): Promise<NodeStatusFile | undefined> {
  const claim = (await readNodeStatusFiles(env))[nodeStatusPath(nodePath)];
  return claim === undefined ? undefined : JSON.parse(claim) as NodeStatusFile;
}

/** The lifecycle state the node's recorded claim classifies to, or `undefined` when no claim was written. */
export async function readRecordedStatusState(env: CurrentSpecTreeEnv, nodePath: string): Promise<string | undefined> {
  const status = await readRecordedStatusFile(env, nodePath);
  if (status === undefined) return undefined;
  return classifyNodeStatus({
    hasVerificationReferences: hasNodeStatusVerificationReferences(status.verification),
    isExcluded: false,
    verification: status.verification,
  });
}

/** One git invocation the recording git root double received. */
export interface RecordedGitCall {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string | undefined;
}

/**
 * A recording git-root collaborator under the interaction-protocol exception:
 * it answers every invocation with `productDir` as the worktree root and
 * records the command, arguments, and working directory it received, so the
 * test decides whether the root resolution asked git the right question.
 */
export function createRecordingGitRoot(productDir: string): {
  readonly dependencies: GitDependencies;
  readonly calls: () => readonly RecordedGitCall[];
} {
  const calls: RecordedGitCall[] = [];
  return {
    dependencies: {
      execa: async (command, args, options) => {
        calls.push({ command, args: [...args], cwd: options?.cwd?.toString() });
        return { exitCode: 0, stderr: "", stdout: productDir };
      },
    },
    calls: () => calls,
  };
}

type RecordingRunnerDeps = ReturnType<NonNullable<Parameters<typeof runTestsCommand>[1]["runnerDepsFor"]>>;

/** Records one full testing run of the product through the injected `runner`, as the `--update` path reads it back. */
export async function recordTestingRun(product: TestingRunProduct, runner: RecordingRunnerDeps): Promise<void> {
  const { env, git, stateFiles } = product;
  await runTestsCommand(
    { productDir: env.productDir, passing: false },
    { registry: testingRegistry, runnerDepsFor: () => runner, git, fs: stateFiles, files: env.files },
  );
}

/**
 * Records one testing run whose report gives `testFile` the `verdict`, as the
 * `--update` path reads it back; a `not-run` verdict leaves the file out of the
 * report, so the run covers it without an outcome.
 */
export async function recordTestingRunReporting(
  product: TestingRunProduct,
  testFile: string,
  verdict: TestPathVerdictValue,
): Promise<void> {
  const reported = verdict === TEST_PATH_VERDICT.NOT_RUN ? [] : [[testFile, verdict] as const];
  await recordTestingRun(
    product,
    createRecordingCommandRunner({
      present: true,
      exitCode: SIMULATED_EXIT_CODE.SUCCESS,
      report: SIMULATED_REPORT.LISTED_FILES,
      reportedStatuses: new Map(reported),
    }),
  );
}

/**
 * Writes a version-1 claim into the node directory `nodeDirectory` (product-relative), recording `evidencePath`
 * at `verdict`.
 */
export async function writeVersionOneClaim(
  env: Pick<CurrentSpecTreeEnv, "writeRaw">,
  nodeDirectory: string,
  evidencePath: string,
  verdict: NodeStatusEvidenceOutcome,
): Promise<void> {
  await env.writeRaw(
    [nodeDirectory, NODE_STATUS_FILENAME].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
    serializeNodeStatus(createClaimedTestStatus([evidencePath], verdict)),
  );
}

/** The resolvers `spx spec status --update` is injected with, each answering every consulted reference as passed. */
export interface StatusProjectionResolvers {
  readonly resolveOutcomeFor: (productDir: string) => NodeOutcomeResolver;
  readonly resolveReadPathsFor: (productDir: string) => NodeReadPathResolver;
  readonly resolveAttributedResultsFor: (productDir: string) => NodeAttributedResultResolver;
}

/** The projection a pinned node repository commits: the resolvers that produced it and the claim it wrote. */
export interface CommittedProjection {
  readonly resolvers: StatusProjectionResolvers;
  readonly claim: NodeStatusClaim;
}

/**
 * Commits the projection `spx spec status --update` writes for the repository's node under passing resolvers,
 * after a later commit so the projection pins a commit other than the repository's first.
 */
export async function commitRegeneratedProjection(repository: PinnedNodeRepository): Promise<CommittedProjection> {
  await repository.commitUnrelatedFile();
  const read = [repository.specPath, repository.testPaths[0] ?? "", repository.subjectPaths[0] ?? ""];
  const resolvers: StatusProjectionResolvers = {
    resolveOutcomeFor: () => repository.passingOutcomes,
    resolveReadPathsFor: () => () => Promise.resolve(read),
    resolveAttributedResultsFor: () => repository.passedAttributedResults(read),
  };
  await statusCommand({
    cwd: repository.env.productDir,
    ...repository.target,
    update: true,
    ...resolvers,
  });
  await repository.commitAll();
  const written = readNodeStatus(join(repository.env.productDir, repository.nodePath), repository.env.files);
  if (written?.shape !== NODE_STATUS_CLAIM_SHAPE.CURRENT) {
    throw new Error(`The update wrote no current claim for ${repository.nodeId}`);
  }
  return { resolvers, claim: written.claim };
}

/** Replaces the repository node's committed claim with `claim` in a new commit. */
export async function commitNodeClaim(repository: PinnedNodeRepository, claim: NodeStatusClaim): Promise<void> {
  await repository.env.writeRaw(
    [repository.nodePath, NODE_STATUS_FILENAME].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
    serializeNodeStatusClaim(claim),
  );
  await repository.commitAll();
}

/** A `--update --check` that found differences, as the handler rejects with them. */
export interface StatusCheckFailure {
  readonly differences: readonly NodeStatusClaimDifference[];
  readonly report: TerminalText;
}

/** What `spx spec status --update --check` returned: the failure it rejected with, or the report it resolved to. */
export type StatusCheckOutcome =
  | { readonly failure: StatusCheckFailure; readonly output?: never }
  | { readonly failure?: never; readonly output: TerminalText };

/** Runs the check form against the repository and returns how the handler ended; any other rejection propagates. */
export async function runStatusCheck(
  repository: PinnedNodeRepository,
  resolvers: StatusProjectionResolvers,
): Promise<StatusCheckOutcome> {
  try {
    const output = await statusCommand({
      cwd: repository.env.productDir,
      ...repository.target,
      update: true,
      check: true,
      ...resolvers,
    });
    return { output };
  } catch (error) {
    if (error instanceof Error && "differences" in error && "report" in error) {
      return { failure: error as Error & StatusCheckFailure };
    }
    throw error;
  }
}
