import type { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

import { TEST_RELEVANT_SOURCE_ROOT_PREFIX } from "@/config/source-roots";
import { arbitraryDomainLiteral, arbitrarySpecTreeTestFilePath } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  createProductSpecTreeEslint,
  observeSpecTreeLintErrors,
  SPEC_TREE_IMPORT_BOUNDARY_FIXTURES,
  SPEC_TREE_MODULE_INTERCEPTION_FIXTURES,
} from "@testing/harnesses/spec-tree/lint-boundary";

function sampledSourceConsumerPath(): string {
  return `${TEST_RELEVANT_SOURCE_ROOT_PREFIX.SOURCE}${sampleGeneratedValue(arbitraryDomainLiteral())}.ts`;
}

describe("spec-tree library lint boundary against real eslint.config.ts", () => {
  let eslint: ESLint | undefined;

  function requireEslint(): ESLint {
    if (eslint === undefined) throw new Error("Shared ESLint instance not initialized");
    return eslint;
  }

  beforeAll(() => {
    eslint = createProductSpecTreeEslint();
  });

  it("accepts a public-surface consumer and an injected-source spec-tree test", async () => {
    const instance = requireEslint();
    expect(
      await observeSpecTreeLintErrors(
        instance,
        SPEC_TREE_IMPORT_BOUNDARY_FIXTURES.PUBLIC_SURFACE_CONSUMER,
        sampledSourceConsumerPath(),
      ),
    ).toEqual([]);
    expect(
      await observeSpecTreeLintErrors(
        instance,
        SPEC_TREE_MODULE_INTERCEPTION_FIXTURES.INJECTED_SOURCE,
        sampleGeneratedValue(arbitrarySpecTreeTestFilePath()),
      ),
    ).toEqual([]);
  });

  it("rejects an internal spec-tree import and a module-interception spec-tree test", async () => {
    const instance = requireEslint();
    expect(
      await observeSpecTreeLintErrors(
        instance,
        SPEC_TREE_IMPORT_BOUNDARY_FIXTURES.INTERNAL_MODULE_CONSUMER,
        sampledSourceConsumerPath(),
      ),
    ).not.toEqual([]);
    expect(
      await observeSpecTreeLintErrors(
        instance,
        SPEC_TREE_MODULE_INTERCEPTION_FIXTURES.VI_MOCK,
        sampleGeneratedValue(arbitrarySpecTreeTestFilePath()),
      ),
    ).not.toEqual([]);
  });
});
