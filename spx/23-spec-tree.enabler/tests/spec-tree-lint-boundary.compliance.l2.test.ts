import { describe, expect, it } from "vitest";

import { TEST_RELEVANT_SOURCE_ROOT_PREFIXES } from "@/config/source-roots";
import { arbitraryDomainLiteral, arbitrarySpecTreeTestFilePath } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  observeSpecTreeLintErrors,
  SPEC_TREE_IMPORT_BOUNDARY_FIXTURES,
  SPEC_TREE_MODULE_INTERCEPTION_FIXTURES,
} from "@testing/harnesses/spec-tree/lint-boundary";

function sampledConsumerPath(rootPrefix: string): string {
  return `${rootPrefix}${sampleGeneratedValue(arbitraryDomainLiteral())}.ts`;
}

describe("spec-tree library import boundary", () => {
  it.each(TEST_RELEVANT_SOURCE_ROOT_PREFIXES)(
    "accepts a consumer under %s that imports spec-tree contracts through the public surface",
    async (rootPrefix) => {
      expect(
        await observeSpecTreeLintErrors(
          SPEC_TREE_IMPORT_BOUNDARY_FIXTURES.PUBLIC_SURFACE_CONSUMER,
          sampledConsumerPath(rootPrefix),
        ),
      ).toEqual([]);
    },
  );

  it.each(TEST_RELEVANT_SOURCE_ROOT_PREFIXES)(
    "rejects a consumer under %s that imports an internal spec-tree module",
    async (rootPrefix) => {
      expect(
        await observeSpecTreeLintErrors(
          SPEC_TREE_IMPORT_BOUNDARY_FIXTURES.INTERNAL_MODULE_CONSUMER,
          sampledConsumerPath(rootPrefix),
        ),
      ).not.toEqual([]);
    },
  );
});

describe("spec-tree test module interception", () => {
  it("accepts a spec-tree test that injects its source explicitly", async () => {
    expect(
      await observeSpecTreeLintErrors(
        SPEC_TREE_MODULE_INTERCEPTION_FIXTURES.INJECTED_SOURCE,
        sampleGeneratedValue(arbitrarySpecTreeTestFilePath()),
      ),
    ).toEqual([]);
  });

  it.each([
    ["intercepts a module with vi.mock()", SPEC_TREE_MODULE_INTERCEPTION_FIXTURES.VI_MOCK],
    ["intercepts a module with vi.doMock()", SPEC_TREE_MODULE_INTERCEPTION_FIXTURES.VI_DO_MOCK],
    ["intercepts a module with jest.mock()", SPEC_TREE_MODULE_INTERCEPTION_FIXTURES.JEST_MOCK],
    ["replaces the filesystem with memfs", SPEC_TREE_MODULE_INTERCEPTION_FIXTURES.MEMFS],
  ])("rejects a spec-tree test that %s", async (_violation, fixture) => {
    expect(await observeSpecTreeLintErrors(fixture, sampleGeneratedValue(arbitrarySpecTreeTestFilePath()))).not.toEqual(
      [],
    );
  });
});
