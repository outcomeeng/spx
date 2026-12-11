import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { statusCommand } from "@/commands/spec/status";
import { NODE_STATUS_EVIDENCE_OUTCOME } from "@/lib/node-status";
import { fixtureNodePath } from "@testing/harnesses/spec-tree/fixture-nodes";
import {
  addNodeTestFile,
  createReadCountingTestRunStateFileSystem,
  holdsTestingRuns,
  readRecordedStatusFile,
  recordedEvidenceResolverFor,
  recordTestingRun,
  withStatusTree,
} from "@testing/harnesses/spec-tree/spec-cli-commands";
import { createRecordingCommandRunner } from "@testing/harnesses/testing/typescript-recording-runner";

describe("status-to-testing delegation compliance", () => {
  it("NEVER: plain status executes verification over a node whose tests have no recorded evidence", async () => {
    await withStatusTree(async (tree) => {
      const { env, target } = tree;
      const rootPath = fixtureNodePath(env.fixture.root);
      await addNodeTestFile(env, rootPath);

      const output = await statusCommand(target);

      // A run records its evidence under the testing runs directory and the
      // update path writes the claim; the read produces neither.
      expect(output).toContain(rootPath);
      expect(await holdsTestingRuns(tree)).toBe(false);
      expect(await readRecordedStatusFile(env, rootPath)).toBeUndefined();
    });
  });

  it("NEVER: status update executes verification when recorded evidence is absent", async () => {
    await withStatusTree(async (tree) => {
      const { env, target } = tree;
      const rootPath = fixtureNodePath(env.fixture.root);
      const rootTestFile = await addNodeTestFile(env, rootPath);

      await statusCommand({ ...target, update: true, resolveOutcomeFor: recordedEvidenceResolverFor(tree) });

      expect(await holdsTestingRuns(tree)).toBe(false);
      expect((await readRecordedStatusFile(env, rootPath))?.verification.test?.[rootTestFile]).toBe(
        NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN,
      );
    });
  });

  it("ALWAYS: identical covered path sets compute current staleness inputs once", async () => {
    await withStatusTree(async (tree) => {
      const { env, target } = tree;
      const rootPath = fixtureNodePath(env.fixture.root);
      const peerPath = fixtureNodePath(env.fixture.peer);
      const rootTestFile = await addNodeTestFile(env, rootPath);
      const peerTestFile = await addNodeTestFile(env, peerPath);
      const counting = createReadCountingTestRunStateFileSystem(
        tree.stateFiles,
        new Set([join(env.productDir, rootTestFile), join(env.productDir, peerTestFile)]),
      );
      const runner = createRecordingCommandRunner({ present: true, exitCode: 0 });

      await recordTestingRun(tree, runner);
      await statusCommand({
        ...target,
        update: true,
        resolveOutcomeFor: recordedEvidenceResolverFor(tree, counting.fs),
      });

      expect(counting.readCount(join(env.productDir, rootTestFile))).toBe(1);
      expect(counting.readCount(join(env.productDir, peerTestFile))).toBe(1);
    });
  });
});
