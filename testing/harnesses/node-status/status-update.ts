/**
 * Harness that runs `spx spec status --update` over a product whose committed claim differs from its
 * recorded evidence, so a level-2 test compares what the update writes in memory with what it writes
 * on the real file system.
 *
 * @module testing/harnesses/node-status/status-update
 */

import { statusCommand } from "@/commands/spec/status";
import type { Config } from "@/config/types";
import { getHeadSha } from "@/lib/git/root";
import {
  createNodeStatusFile,
  NODE_STATUS_EVIDENCE_OUTCOME,
  NODE_STATUS_FILENAME,
  serializeNodeStatus,
} from "@/lib/node-status";
import { SPEC_TREE_GRAMMAR } from "@/lib/spec-tree";
import type { PinnedNodeFixture } from "@testing/generators/node-status/node-status";
import { readNodeStatusFiles, withPinnedNodeRepository } from "@testing/harnesses/node-status/node-status";
import type { StatusProductProvider } from "@testing/harnesses/node-status/status-product";

/** What stands for the commit the update pins, whose id differs between two repositories that hold the same files. */
const HEAD_COMMIT = "head-commit";

export interface DriftedUpdateScenario {
  readonly config: Config;
  readonly node: PinnedNodeFixture;
  /** The status file of a node-shaped directory git does not track. */
  readonly untrackedStatusPath: string;
}

export interface DriftedUpdateObservation {
  /** The status file of the tracked node. */
  readonly trackedStatusPath: string;
  /** The claim committed before the update. */
  readonly committedClaim: string;
  /** The text of every status file after the update, by path. */
  readonly statusFiles: Readonly<Record<string, string>>;
}

/** Commits a passing claim, records a failed run of the node's first test, and runs the update. */
export async function observeDriftedStatusUpdate(
  scenario: DriftedUpdateScenario,
  withProduct: StatusProductProvider,
): Promise<DriftedUpdateObservation> {
  let observation: DriftedUpdateObservation | undefined;
  await withPinnedNodeRepository(
    scenario.node,
    scenario.config,
    async (repository) => {
      const { env, target } = repository;
      const trackedStatusPath = [repository.nodePath, NODE_STATUS_FILENAME].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR);
      await repository.recordPassingClaim();
      const committedClaim = await env.readFile(trackedStatusPath);
      await env.writeRaw(scenario.untrackedStatusPath, serializeNodeStatus(createNodeStatusFile({})));
      const resolvers = repository.resolversOfRecordedRuns({
        tests: {
          [repository.testPaths[0] ?? ""]: {
            verdict: NODE_STATUS_EVIDENCE_OUTCOME.FAILED,
            read: [repository.subjectPaths[0] ?? ""],
          },
        },
        audit: {},
        evidence: {},
      });
      await statusCommand({
        cwd: env.productDir,
        ...target,
        update: true,
        resolveOutcomeFor: () => resolvers.resolveOutcome,
        resolveReadPathsFor: () => resolvers.resolveReadPaths,
        resolveAttributedResultsFor: () => resolvers.resolveAttributedResults,
      });
      const head = await getHeadSha(env.productDir, target.gitDependencies);
      if (head === null) throw new Error("The repository has no commit");
      const statusFiles = Object.entries(await readNodeStatusFiles(env)).map(
        ([path, text]) => [path, text.replaceAll(head, HEAD_COMMIT)] as const,
      );
      observation = { trackedStatusPath, committedClaim, statusFiles: Object.fromEntries(statusFiles) };
    },
    undefined,
    withProduct,
  );
  if (observation === undefined) throw new Error("The update was not observed");
  return observation;
}
