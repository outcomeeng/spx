import { describe, expect, it } from "vitest";

import { readSpecTree } from "@/lib/spec-tree";
import { MINIMAL_SPEC_TREE_CONFIG } from "@testing/generators/config/config";
import {
  laterOnlySuffixCases,
  newestSupersededVersionCases,
} from "@testing/generators/spec-tree/naming-schema-version";
import {
  orderedDirectoryName,
  SPEC_TREE_CASE_TITLE,
  specTreeConfigForLine,
  supersededNodeSuffixCases,
} from "@testing/generators/spec-tree/spec-tree";
import { withInMemorySpecTreeEnv } from "@testing/harnesses/spec-tree/in-memory-spec-tree";
import { writeOrderedDirectory } from "@testing/harnesses/spec-tree/spec-tree-env";

describe("residual retention", () => {
  it.each(supersededNodeSuffixCases())(SPEC_TREE_CASE_TITLE, async (testCase) => {
    const supersededDirectory = orderedDirectoryName(testCase.suffix);
    await withInMemorySpecTreeEnv(specTreeConfigForLine(testCase.line), async (env) => {
      await writeOrderedDirectory(env, supersededDirectory);
      const snapshot = await readSpecTree({ source: env.filesystemSource() });
      expect(snapshot.superseded.map((entry) => entry.id)).toEqual([supersededDirectory]);
      expect(snapshot.superseded[0]?.version).toBe(testCase.version);
      expect(snapshot.allNodes.map((node) => node.id)).not.toContain(supersededDirectory);
    });
  });

  it.each(newestSupersededVersionCases())(SPEC_TREE_CASE_TITLE, async (testCase) => {
    const supersededDirectory = orderedDirectoryName(testCase.suffix);
    await withInMemorySpecTreeEnv(MINIMAL_SPEC_TREE_CONFIG, async (env) => {
      await writeOrderedDirectory(env, supersededDirectory);
      const snapshot = await readSpecTree({
        source: env.treeSource({ selection: { known: testCase.schemaVersions, selected: testCase.selectedVersions } }),
      });
      expect(snapshot.superseded.map((entry) => entry.id)).toEqual([supersededDirectory]);
      expect(snapshot.superseded[0]?.version).toBe(testCase.expectedVersion);
      expect(snapshot.allNodes.map((node) => node.id)).not.toContain(supersededDirectory);
    });
  });

  it.each(laterOnlySuffixCases())(SPEC_TREE_CASE_TITLE, async (testCase) => {
    const invalidDirectory = orderedDirectoryName(testCase.suffix);
    await withInMemorySpecTreeEnv(MINIMAL_SPEC_TREE_CONFIG, async (env) => {
      await writeOrderedDirectory(env, invalidDirectory);
      const snapshot = await readSpecTree({
        source: env.treeSource({ selection: { known: testCase.schemaVersions, selected: testCase.selectedVersions } }),
      });
      expect(snapshot.residual.map((entry) => entry.id)).toEqual([invalidDirectory]);
      expect(snapshot.superseded).toEqual([]);
      expect(snapshot.allNodes.map((node) => node.id)).not.toContain(invalidDirectory);
    });
  });
});
