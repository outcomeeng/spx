/**
 * A real Vitest run recorded as a sealed `test` run journal in a real repository, for tests above level 1.
 *
 * @module testing/harnesses/testing/real-status-run
 */

import { copyFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { recorderTerminalStatusFor } from "@/commands/verification-exec/executor";
import type { JournalRunStateStatus } from "@/domains/journal/run-state";
import type { NodeStatusEvidenceOutcome } from "@/lib/node-status";
import {
  createVitestRunStarter,
  productVitestNodeApiLoader,
  runTestsStreaming,
} from "@/test/languages/journal-reporter";
import type { TestFinding, TestScopeUnit } from "@/test/languages/types";
import { withRealStatusProduct } from "@testing/harnesses/node-status/node-status-boundary";
import { createRecordingEvidenceSink, linkProductRunnerToolchain } from "@testing/harnesses/testing/journal-reporter";
import { withJournaledNode } from "@testing/harnesses/testing/status-journal";

const VITEST_FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "fixtures", "vitest");
const IMPORTS_MISSING_FILE_SUITE = "imports-missing-file.test.ts.fixture";
const PASSING_SUITE = "passing.test.ts.fixture";

/** What a real Vitest run streamed and how it ended, in the recorder's vocabulary. */
interface RealVitestRun {
  readonly scopes: readonly TestScopeUnit[];
  readonly findings: readonly TestFinding[];
  readonly terminalStatus: JournalRunStateStatus;
}

/** A real run over two linked tests, and the outcome each reference resolves to from its journal. */
export interface RealRunResolution {
  readonly run: RealVitestRun;
  /** The outcome of the reference whose module imports a missing file. */
  readonly unloadable: NodeStatusEvidenceOutcome | undefined;
  /** The outcome of the reference whose module passes. */
  readonly loadable: NodeStatusEvidenceOutcome | undefined;
}

/** Links the repository's runner toolchain into `productDir` and drives a real Vitest run over `testPaths`. */
async function runRealVitestOver(productDir: string, testPaths: readonly string[]): Promise<RealVitestRun> {
  await linkProductRunnerToolchain(productDir);
  const sink = createRecordingEvidenceSink();
  const outcome = await runTestsStreaming(
    { productDir, testPaths },
    { sink, starter: createVitestRunStarter(productVitestNodeApiLoader) },
  );
  if (!outcome.started) throw new Error(`no Vitest Node API resolved in ${outcome.unresolvedProductDir}`);
  return {
    scopes: sink.scopes,
    findings: sink.findings,
    terminalStatus: recorderTerminalStatusFor(outcome.terminalStatus),
  };
}

/** Runs a module that fails to load beside one that passes, seals the run, and resolves both references from it. */
export async function observeRealRunResolution(): Promise<RealRunResolution> {
  let observed: RealRunResolution | undefined;
  await withJournaledNode(async ({ repository, resolvers, record }) => {
    const [unloadable = "", loadable = ""] = repository.testPaths;
    const { productDir } = repository.env;
    await copyFile(join(VITEST_FIXTURE_DIR, IMPORTS_MISSING_FILE_SUITE), join(productDir, unloadable));
    await copyFile(join(VITEST_FIXTURE_DIR, PASSING_SUITE), join(productDir, loadable));
    const headCommit = await repository.commitAll();

    const run = await runRealVitestOver(productDir, [unloadable, loadable]);
    await record({ ...run, headCommit });
    const outcomes = await resolvers.resolveOutcome(repository.nodeId, [unloadable, loadable]);
    observed = { run, unloadable: outcomes[unloadable], loadable: outcomes[loadable] };
  }, withRealStatusProduct);
  if (observed === undefined) throw new Error("The real run resolved no reference");
  return observed;
}
