/**
 * In-memory spec-tree lint-boundary harness for level-1 tests: runs ESLint `Linter`
 * over the exact production import-boundary and restricted-syntax rules with zero
 * filesystem reads.
 *
 * @module testing/harnesses/spec-tree/lint-boundary-memory
 */

import { Linter } from "eslint";
import { posix } from "node:path";
import tseslint from "typescript-eslint";

import { TEST_RELEVANT_SOURCE_ROOT_PREFIX } from "@/config/source-roots";
import {
  NO_RESTRICTED_SYNTAX_RULE_ID,
  testRestrictedSyntax,
  tsRestrictedSyntax,
} from "@eslint-rules/restricted-syntax";
import { specTreeImportBoundaryConfigs } from "@eslint-rules/spec-tree-boundary";

const IN_MEMORY_PRODUCT_ROOT = "/in-memory-product";
const ESLINT_ERROR_SEVERITY: Linter.Severity = 2;
const SOURCE_LIBRARY_ROOT = `${TEST_RELEVANT_SOURCE_ROOT_PREFIX.SOURCE}lib/`;

export interface SpecTreeLintErrorObservation {
  readonly ruleId: string | null;
  readonly line: number;
  readonly message: string;
}

/** In-memory source payloads that cross, or stay inside, the spec-tree library import boundary. */
export const IN_MEMORY_SPEC_TREE_IMPORT_BOUNDARY_SOURCES = {
  PUBLIC_SURFACE_CONSUMER: `import { SPEC_TREE_CONFIG } from "@/lib/spec-tree";

export function specTreeKinds(): typeof SPEC_TREE_CONFIG.KINDS {
  return SPEC_TREE_CONFIG.KINDS;
}
`,
  INTERNAL_MODULE_CONSUMER: `import { SPEC_TREE_CONFIG } from "@/lib/spec-tree/config";

export function specTreeKinds(): typeof SPEC_TREE_CONFIG.KINDS {
  return SPEC_TREE_CONFIG.KINDS;
}
`,
  ROOT_SIBLING_CONSUMER: `import { SPEC_TREE_CONFIG } from "./spec-tree/config";

export function specTreeKinds(): typeof SPEC_TREE_CONFIG.KINDS {
  return SPEC_TREE_CONFIG.KINDS;
}
`,
  NESTED_SIBLING_CONSUMER: `import { SPEC_TREE_CONFIG } from "../spec-tree/config";

export function specTreeKinds(): typeof SPEC_TREE_CONFIG.KINDS {
  return SPEC_TREE_CONFIG.KINDS;
}
`,
} as const;

/** In-memory spec-tree test payloads that inject the source explicitly or intercept a module. */
export const IN_MEMORY_SPEC_TREE_MODULE_INTERCEPTION_SOURCES = {
  INJECTED_SOURCE: `import { describe, expect, it } from "vitest";

import { readSpecTree } from "@/lib/spec-tree";
import { createSource } from "@testing/generators/spec-tree/spec-tree";

describe("spec-tree source", () => {
  it("reads an explicitly injected source", async () => {
    await expect(readSpecTree({ source: createSource([]) })).resolves.toMatchObject({ decisions: [] });
  });
});
`,
  VI_MOCK: `import { describe, expect, it, vi } from "vitest";

import { readSpecTree } from "@/lib/spec-tree";
import { createSource } from "@testing/generators/spec-tree/spec-tree";

vi.mock("@/lib/spec-tree/config");

describe("spec-tree source", () => {
  it("reads an explicitly injected source", async () => {
    await expect(readSpecTree({ source: createSource([]) })).resolves.toMatchObject({ decisions: [] });
  });
});
`,
  VI_DO_MOCK: `import { describe, expect, it, vi } from "vitest";

import { readSpecTree } from "@/lib/spec-tree";
import { createSource } from "@testing/generators/spec-tree/spec-tree";

describe("spec-tree source", () => {
  it("reads an explicitly injected source", async () => {
    vi.doMock("@/lib/spec-tree/config");
    await expect(readSpecTree({ source: createSource([]) })).resolves.toMatchObject({ decisions: [] });
  });
});
`,
  JEST_MOCK: `import { describe, expect, it } from "vitest";

import { readSpecTree } from "@/lib/spec-tree";
import { createSource } from "@testing/generators/spec-tree/spec-tree";

jest.mock("@/lib/spec-tree/config");

describe("spec-tree source", () => {
  it("reads an explicitly injected source", async () => {
    await expect(readSpecTree({ source: createSource([]) })).resolves.toMatchObject({ decisions: [] });
  });
});
`,
  MEMFS: `import { vol } from "memfs";
import { describe, expect, it } from "vitest";

import { readSpecTree } from "@/lib/spec-tree";
import { createSource } from "@testing/generators/spec-tree/spec-tree";

describe("spec-tree source", () => {
  it("reads an explicitly injected source", async () => {
    vol.reset();
    await expect(readSpecTree({ source: createSource([]) })).resolves.toMatchObject({ decisions: [] });
  });
});
`,
} as const;

/**
 * Product paths of a sibling module of the spec-tree library under `src/lib`, where a relative specifier reaches an
 * internal spec-tree module: a file directly in `src/lib`, and a file one directory below it, each named by `stem`.
 */
export function specTreeSiblingConsumerPaths(stem: string): {
  readonly root: string;
  readonly nested: string;
} {
  return {
    root: `${SOURCE_LIBRARY_ROOT}${stem}.ts`,
    nested: `${SOURCE_LIBRARY_ROOT}${stem}/${stem}.ts`,
  };
}

const IN_MEMORY_SPEC_TREE_BOUNDARY_CONFIG: Linter.Config[] = [
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      parser: tseslint.parser,
    },
    rules: {
      [NO_RESTRICTED_SYNTAX_RULE_ID]: ["error", ...tsRestrictedSyntax],
    },
  },
  {
    files: ["**/*.test.ts", "**/*.test.tsx"],
    rules: {
      [NO_RESTRICTED_SYNTAX_RULE_ID]: ["error", ...tsRestrictedSyntax, ...testRestrictedSyntax],
    },
  },
  ...specTreeImportBoundaryConfigs(),
];

const inMemoryLinter = new Linter({ configType: "flat", cwd: IN_MEMORY_PRODUCT_ROOT });

/**
 * Lints an in-memory TypeScript source string with ESLint's flat `Linter` using the product's
 * spec-tree import-boundary and test restricted-syntax rules, reporting error-severity diagnostics.
 */
export function observeInMemorySpecTreeLintErrors(
  sourceText: string,
  productPath: string,
): readonly SpecTreeLintErrorObservation[] {
  const messages = inMemoryLinter.verify(sourceText, IN_MEMORY_SPEC_TREE_BOUNDARY_CONFIG, {
    filename: posix.join(IN_MEMORY_PRODUCT_ROOT, productPath),
  });
  return messages
    .filter((message) => message.fatal === true || message.severity === ESLINT_ERROR_SEVERITY)
    .map(({ ruleId, line, message }) => ({ ruleId, line, message }));
}
