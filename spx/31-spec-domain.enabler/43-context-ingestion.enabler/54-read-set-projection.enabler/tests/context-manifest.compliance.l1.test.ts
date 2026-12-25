import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  KIND_REGISTRY,
  SPEC_CONTEXT_MODE,
  SPEC_CONTEXT_MODE_NAME,
  SPEC_CONTEXT_PRODUCT_ROOT_TARGET,
  SPEC_CONTEXT_SELECTION_REASON,
  SPEC_TREE_GRAMMAR,
} from "@/lib/spec-tree";
import {
  compareSpecContextWalkPositions,
  divergentOrderSlugPair,
  freeSiblingOrder,
  markdownFixtureBody,
  richContextBoundaryTargetSets,
  richContextCanonicalTarget,
  siblingDirectoryName,
  SPEC_CONTEXT_ESCAPE_TARGET_FILENAME,
  specFilePath,
  specFixtureBody,
} from "@testing/generators/spec-tree/rich-context";
import { segmentOrderGovernanceCases } from "@testing/generators/spec-tree/segment-order-governance";
import { sampleSpecTreeTestValue, SPEC_TREE_TEST_GENERATOR } from "@testing/generators/spec-tree/spec-tree";
import { withSegmentOrderGovernanceEnv } from "@testing/harnesses/spec-tree/segment-order-governance";
import {
  allManifestPaths,
  contextListJson,
  contextListManifest,
  contextListText,
  contextShowEntries,
  entryPaths,
  manifestEntryAt,
  manifestPathsForReason,
  methodologyDeclaredConfig,
  parseContextManifest,
} from "@testing/harnesses/spec/context";
import { withInMemoryContextEnv, withInMemoryRichContextEnv } from "@testing/harnesses/spec/in-memory-context";

/**
 * Orders the given tree paths by the index their entry name carries: segments compare
 * numerically, and an index that is a proper prefix of another comes first.
 */
function orderPathsByIndexSegments(paths: readonly string[]): readonly string[] {
  const segmentsOf = (path: string): readonly number[] => {
    const [, entryName = ""] = path.split(SPEC_TREE_GRAMMAR.PATH_SEPARATOR);
    const [index = ""] = entryName.split(SPEC_TREE_GRAMMAR.ORDER.SEPARATOR);
    return index.split(SPEC_TREE_GRAMMAR.ORDER.SEGMENT_SEPARATOR).map(Number);
  };
  return [...paths].sort((left, right) => {
    const leftSegments = segmentsOf(left);
    const rightSegments = segmentsOf(right);
    for (let position = 0; position < Math.min(leftSegments.length, rightSegments.length); position++) {
      const difference = leftSegments[position] - rightSegments[position];
      if (difference !== 0) return difference;
    }
    return leftSegments.length - rightSegments.length;
  });
}

describe("spec context manifest boundaries", () => {
  it("carries no entry for a document show does not select, the coordination plans on the path included", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      for (const targets of richContextBoundaryTargetSets(paths)) {
        const manifestPaths = allManifestPaths(
          await contextListManifest({ ...env.collaborators, targets, cwd: env.productDir }),
        );
        const shown = entryPaths(await contextShowEntries({ ...env.collaborators, targets, cwd: env.productDir }));
        for (const path of manifestPaths) expect(shown, `${targets.join(" ")} ${path}`).toContain(path);
        for (const plan of [paths.rootPlanPath, paths.ancestorPlanPath]) {
          expect(manifestPaths, `${targets.join(" ")} ${plan}`).not.toContain(plan);
        }
      }
    });
  });

  it("names every existing issue note on the target path as a path-only entry", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      const manifest = await contextListManifest({
        ...env.collaborators,
        targets: [paths.targetId],
        cwd: env.productDir,
      });
      expect(manifestPathsForReason(manifest, SPEC_CONTEXT_SELECTION_REASON.ISSUE)).toEqual([
        paths.rootIssuesPath,
        paths.ancestorIssuesPath,
        paths.targetIssuesPath,
      ]);
    });
  });

  it("never carries an issue note's body, heading, excerpt, or count", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      const options = { ...env.collaborators, targets: [paths.targetId], cwd: env.productDir };
      for (const output of [await contextListText(options), await contextListJson(options)]) {
        expect(output).toContain(paths.targetIssuesPath);
        expect(output).not.toContain(paths.targetIssuesHeading);
      }
      // Each issue entry carries exactly its path, the reference mode, and the
      // one selection naming it: no body, excerpt, or count field.
      const manifest = await contextListManifest(options);
      for (const path of [paths.rootIssuesPath, paths.ancestorIssuesPath, paths.targetIssuesPath]) {
        expect(manifestEntryAt(manifest, path), path).toStrictEqual({
          path,
          mode: SPEC_CONTEXT_MODE_NAME[SPEC_CONTEXT_MODE.REFERENCE],
          selections: [
            { target: richContextCanonicalTarget(paths.targetId), reason: SPEC_CONTEXT_SELECTION_REASON.ISSUE },
          ],
        });
      }
    });
  });

  it("keeps evidence, harness guides, local overlays, and unselected file classes outside list", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      for (const targets of richContextBoundaryTargetSets(paths)) {
        const manifestPaths = allManifestPaths(
          await contextListManifest({ ...env.collaborators, targets, cwd: env.productDir }),
        );
        for (
          const excluded of [
            paths.evidencePath,
            paths.targetEvalPath,
            paths.targetProbePath,
            ...paths.rootGuidePaths,
            paths.ancestorGuidePath,
            paths.lifecycleOverlayPath,
            paths.listedOverlayPath,
            paths.lowerSiblingOutcomePath,
            paths.lowerSiblingKnowledgeIndexPath,
          ]
        ) {
          expect(manifestPaths, `${targets.join(" ")} ${excluded}`).not.toContain(excluded);
        }
      }
    });
  });

  it("keeps a harness guide whose symbolic link escapes the product directory outside list", async () => {
    await withInMemoryContextEnv(methodologyDeclaredConfig(), async (env) => {
      await env.materialize();
      const snapshot = await env.readFilesystemSnapshot();
      const target = snapshot.allNodes[0];
      const outsideSecretPath = join(env.outsideDir, SPEC_CONTEXT_ESCAPE_TARGET_FILENAME);
      // The marker carries no newline or JSON-escapable character, so it
      // appears verbatim inside a JSON-encoded string — a leak is
      // observable in the raw output regardless of JSON string escaping.
      const secretMarker = sampleSpecTreeTestValue(SPEC_TREE_TEST_GENERATOR.sourceSlug());
      await env.files.writeText(outsideSecretPath, markdownFixtureBody(secretMarker));
      const escapingGuidePath = SPEC_TREE_GRAMMAR.GUIDE_FILES[1];
      env.symlink(outsideSecretPath, escapingGuidePath);

      const manifestJson = await contextListJson({ ...env.collaborators, targets: [target.id], cwd: env.productDir });
      const manifest = parseContextManifest(manifestJson);

      expect(allManifestPaths(manifest)).not.toContain(escapingGuidePath);
      expect(manifestJson).not.toContain(secretMarker);
    });
  });

  it("orders every entry by the declared depth-first walk from the product root", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      for (const targets of richContextBoundaryTargetSets(paths)) {
        const manifestPaths = allManifestPaths(
          await contextListManifest({ ...env.collaborators, targets, cwd: env.productDir }),
        );
        expect(manifestPaths, targets.join(" ")).toEqual([...manifestPaths].sort(compareSpecContextWalkPositions));
      }
      // The nested target's subtree interleaves its own artifacts, a decision,
      // and a child node, and the peer's cited decisions share one index with
      // names whose code-unit order reverses their locale order.
      const nested = allManifestPaths(
        await contextListManifest({ ...env.collaborators, targets: [paths.targetId], cwd: env.productDir }),
      );
      for (
        const path of [
          paths.targetOutcomePath,
          paths.targetKnowledgeIndexPath,
          paths.targetDecisionPath,
          paths.deepDescendantSpecPath,
          paths.citedDecisionPath,
          paths.peerDecisionPath,
        ]
      ) {
        expect(nested, path).toContain(path);
      }
    });
  });

  it("orders equal-index siblings by code units where locale collation disagrees, tracked or not", async () => {
    await withInMemoryContextEnv(methodologyDeclaredConfig(), async (env) => {
      await env.materialize();
      const fixture = env.fixture;
      const opening = KIND_REGISTRY[fixture.root.kind].opening;
      const slug = sampleSpecTreeTestValue(SPEC_TREE_TEST_GENERATOR.sourceSlug());
      const { codeUnitFirst: codeUnitFirstSlug, localeFirst: localeFirstSlug } = divergentOrderSlugPair();

      const lowerOrder = freeSiblingOrder(fixture);
      const targetOrder = lowerOrder + 1;
      const higherOrder = targetOrder + 1;
      const targetDirectory = siblingDirectoryName(fixture, targetOrder, slug);
      await env.writeRaw(specFilePath(targetDirectory, slug), specFixtureBody(slug, opening));
      const pairSpecPaths: string[] = [];
      for (const order of [lowerOrder, targetOrder, higherOrder]) {
        for (const pairSlug of [codeUnitFirstSlug, localeFirstSlug]) {
          const directory = siblingDirectoryName(fixture, order, pairSlug);
          await env.writeRaw(specFilePath(directory, pairSlug), specFixtureBody(pairSlug, opening));
          pairSpecPaths.push(specFilePath(directory, pairSlug));
        }
      }

      const pairOrderIn = async (): Promise<readonly string[]> =>
        allManifestPaths(
          await contextListManifest({ ...env.collaborators, targets: [targetDirectory], cwd: env.productDir }),
        )
          .filter((path) => pairSpecPaths.includes(path));

      // Lower index first; at each index the code-unit order wins although
      // locale collation reverses the pair.
      expect(await pairOrderIn()).toStrictEqual(pairSpecPaths);
      // The tracked-paths branch is the one a real git worktree takes.
      await env.trackSpecTree();
      expect(await pairOrderIn()).toStrictEqual(pairSpecPaths);
    });
  });

  for (const governance of segmentOrderGovernanceCases()) {
    it(`list manifest orders sibling nodes and decisions by numeric index segments, shorter prefix first, ${governance.title}`, async () => {
      await withSegmentOrderGovernanceEnv(governance, async (env) => {
        const delivered = allManifestPaths(
          await contextListManifest({
            ...env.collaborators,
            targets: [SPEC_CONTEXT_PRODUCT_ROOT_TARGET],
            cwd: env.productDir,
          }),
        );
        const nodes = [governance.higherSpecPath, governance.lowerSpecPath];
        const decisions = [governance.higherDecisionPath, governance.lowerDecisionPath];
        for (const group of [nodes, decisions]) {
          expect(delivered.filter((path) => group.includes(path)), group.join(" ")).toEqual(
            orderPathsByIndexSegments(group),
          );
        }
      });
    });
  }
});
