import { describe, expect, it } from "vitest";

import { TEST_RELEVANT_SOURCE_ROOT_PREFIX, TEST_RELEVANT_SOURCE_ROOT_PREFIXES } from "@/config/source-roots";
import { arbitraryDomainLiteral, arbitrarySpecTreeTestFilePath } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  IN_MEMORY_SPEC_TREE_IMPORT_BOUNDARY_SOURCES,
  IN_MEMORY_SPEC_TREE_MODULE_INTERCEPTION_SOURCES,
  observeInMemorySpecTreeLintErrors,
  specTreeSiblingConsumerPaths,
} from "@testing/harnesses/spec-tree/lint-boundary-memory";

function sampledConsumerPath(rootPrefix: string): string {
  return `${rootPrefix}${sampleGeneratedValue(arbitraryDomainLiteral())}.ts`;
}

describe("spec-tree library import boundary in memory", () => {
  it.each(TEST_RELEVANT_SOURCE_ROOT_PREFIXES)(
    "accepts a consumer under %s that imports spec-tree contracts through the public surface",
    (rootPrefix) => {
      expect(
        observeInMemorySpecTreeLintErrors(
          IN_MEMORY_SPEC_TREE_IMPORT_BOUNDARY_SOURCES.PUBLIC_SURFACE_CONSUMER,
          sampledConsumerPath(rootPrefix),
        ),
      ).toEqual([]);
    },
  );

  it.each(TEST_RELEVANT_SOURCE_ROOT_PREFIXES)(
    "rejects a consumer under %s that imports an internal spec-tree module",
    (rootPrefix) => {
      expect(
        observeInMemorySpecTreeLintErrors(
          IN_MEMORY_SPEC_TREE_IMPORT_BOUNDARY_SOURCES.INTERNAL_MODULE_CONSUMER,
          sampledConsumerPath(rootPrefix),
        ),
      ).not.toEqual([]);
    },
  );

  it("rejects a sibling module directly in src/lib that imports ./spec-tree/<module>", () => {
    const { root } = specTreeSiblingConsumerPaths(sampleGeneratedValue(arbitraryDomainLiteral()));
    expect(
      observeInMemorySpecTreeLintErrors(IN_MEMORY_SPEC_TREE_IMPORT_BOUNDARY_SOURCES.ROOT_SIBLING_CONSUMER, root),
    ).not.toEqual([]);
  });

  it("rejects a sibling module one directory below src/lib that imports ../spec-tree/<module>", () => {
    const { nested } = specTreeSiblingConsumerPaths(sampleGeneratedValue(arbitraryDomainLiteral()));
    expect(
      observeInMemorySpecTreeLintErrors(IN_MEMORY_SPEC_TREE_IMPORT_BOUNDARY_SOURCES.NESTED_SIBLING_CONSUMER, nested),
    ).not.toEqual([]);
  });

  it("accepts a ../spec-tree/<module> specifier outside src/lib, where it names no spec-tree library module", () => {
    const stem = sampleGeneratedValue(arbitraryDomainLiteral());
    expect(
      observeInMemorySpecTreeLintErrors(
        IN_MEMORY_SPEC_TREE_IMPORT_BOUNDARY_SOURCES.NESTED_SIBLING_CONSUMER,
        `${TEST_RELEVANT_SOURCE_ROOT_PREFIX.TESTING}${stem}/${stem}.ts`,
      ),
    ).toEqual([]);
  });
});

describe("spec-tree test module interception in memory", () => {
  it("accepts a spec-tree test that injects its source explicitly", () => {
    expect(
      observeInMemorySpecTreeLintErrors(
        IN_MEMORY_SPEC_TREE_MODULE_INTERCEPTION_SOURCES.INJECTED_SOURCE,
        sampleGeneratedValue(arbitrarySpecTreeTestFilePath()),
      ),
    ).toEqual([]);
  });

  it.each([
    ["intercepts a module with vi.mock()", IN_MEMORY_SPEC_TREE_MODULE_INTERCEPTION_SOURCES.VI_MOCK],
    ["intercepts a module with vi.doMock()", IN_MEMORY_SPEC_TREE_MODULE_INTERCEPTION_SOURCES.VI_DO_MOCK],
    ["intercepts a module with jest.mock()", IN_MEMORY_SPEC_TREE_MODULE_INTERCEPTION_SOURCES.JEST_MOCK],
    ["replaces the filesystem with memfs", IN_MEMORY_SPEC_TREE_MODULE_INTERCEPTION_SOURCES.MEMFS],
  ])("rejects a spec-tree test that %s", (_violation, sourceText) => {
    expect(
      observeInMemorySpecTreeLintErrors(sourceText, sampleGeneratedValue(arbitrarySpecTreeTestFilePath())),
    ).not.toEqual([]);
  });
});
