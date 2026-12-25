/**
 * Built-executable harness for `spx spec status --update`: it runs `node bin/spx.js` against a real
 * Git repository whose sealed test journal it prepares, so level-2 evidence exercises the Commander
 * descriptor's option pass-through and rollup agreement through the process boundary.
 *
 * @module testing/harnesses/spec-tree/status-check-process
 */

import { execa } from "execa";
import { access, realpath } from "node:fs/promises";
import { join } from "node:path";

import { JOURNAL_CLI_ENV } from "@/commands/journal/cli";
import { JOURNAL_BACKEND } from "@/domains/journal/backend-selection";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { SPEC_DOMAIN_CLI } from "@/interfaces/cli/spec";
import { NODE_STATUS_CLAIM_SHAPE, readNodeStatus } from "@/lib/node-status";
import { NODE_STATUS_TEST_GENERATOR } from "@testing/generators/node-status/node-status";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { CLI_PATH, NODE_EXECUTABLE, PRODUCT_ROOT } from "@testing/harnesses/constants";
import { buildGitTestEnvironment } from "@testing/harnesses/git-test-constants";
import { currentMethodologyConfig, type PinnedNodeRepository } from "@testing/harnesses/node-status/node-status";
import { withRealPinnedNodeRepository } from "@testing/harnesses/node-status/node-status-boundary";
import { journalStoreOf, recordSealedTestJournal } from "@testing/harnesses/testing/status-journal";

/** The bundle `bin/spx.js` loads; absent until `pnpm run build` produces it. */
const BUILT_CLI_BUNDLE = join(PRODUCT_ROOT, "dist", "cli.js");
const BUILT_CLI_MISSING_EXIT_CODE = 1;

/** Captured streams and exit status of one built-executable run. */
export interface BuiltSpecStatusRun {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

/** Run `node bin/spx.js spec status <options>` from `productDir`, failing loudly when the executable is not built. */
async function runBuiltSpecStatus(
  productDir: string,
  options: readonly string[],
): Promise<BuiltSpecStatusRun> {
  await access(BUILT_CLI_BUNDLE).catch(() => {
    throw new Error(`built spx executable not found at ${BUILT_CLI_BUNDLE}; run \`pnpm run build\` first`);
  });
  const env = buildGitTestEnvironment();
  delete env[JOURNAL_CLI_ENV.BRANCH];
  const result = await execa(
    NODE_EXECUTABLE,
    [CLI_PATH, SPEC_DOMAIN_CLI.COMMAND, SPEC_DOMAIN_CLI.STATUS_COMMAND, ...options],
    {
      cwd: productDir,
      env: { ...env, [JOURNAL_CLI_ENV.BACKEND]: JOURNAL_BACKEND.LOCAL },
      extendEnv: false,
      reject: false,
    },
  );
  return {
    stdout: result.stdout,
    stderr: result.stderr,
    exitCode: result.exitCode ?? BUILT_CLI_MISSING_EXIT_CODE,
  };
}

/**
 * Commit the claim the built executable's `--update` writes for the repository's node, after a sealed passing
 * `test` run covering every linked test and a later commit, so the claim's entries carry a verdict, a pin commit,
 * and a read set.
 */
async function commitBuiltProjection(repository: PinnedNodeRepository): Promise<BuiltSpecStatusRun> {
  const { productDir } = repository.env;
  // The executable resolves the product directory through symbolic links, so a module identity names that path.
  const resolvedProductDir = await realpath(productDir);
  const headCommit = await repository.commitUnrelatedFile();
  await recordSealedTestJournal(journalStoreOf(repository), {
    headCommit,
    scopes: repository.testPaths.map((testPath) => ({
      moduleId: join(resolvedProductDir, testPath),
      readPaths: [repository.specPath, testPath, repository.subjectPaths[0] ?? ""],
    })),
    findings: [],
    terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
    at: new Date(),
  });
  const update = await runBuiltSpecStatus(productDir, [SPEC_DOMAIN_CLI.UPDATE_OPTION]);
  if (update.exitCode !== 0) throw new Error(`The built update failed: ${update.stderr}`);
  await repository.commitAll();
  const written = readNodeStatus(join(productDir, repository.nodePath));
  if (written?.shape !== NODE_STATUS_CLAIM_SHAPE.CURRENT) {
    throw new Error(`The built update wrote no current claim for ${repository.nodeId}`);
  }
  return update;
}

/** What the built executable reported for `--update` and the subsequent plain `status` read. */
export interface BuiltStatusObservation {
  readonly nodeId: string;
  /** The `--update` run that projected the claims. */
  readonly update: BuiltSpecStatusRun;
  /** The plain run that followed it. */
  readonly status: BuiltSpecStatusRun;
}

/** Projects a repository's claims through the built executable and observes the subsequent plain status read. */
export async function observeBuiltStatus(): Promise<BuiltStatusObservation> {
  const fixture = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.pinnedNode());
  let observed: BuiltStatusObservation | undefined;
  await withRealPinnedNodeRepository(fixture, currentMethodologyConfig(), async (repository) => {
    const update = await commitBuiltProjection(repository);
    const status = await runBuiltSpecStatus(repository.env.productDir, []);
    observed = {
      nodeId: repository.nodeId,
      update,
      status,
    };
  });
  if (observed === undefined) throw new Error("The built executable reported nothing");
  return observed;
}
