/**
 * Spec-tree library import-boundary ESLint configuration.
 *
 * Extracted into a standalone pure module so both `eslint.config.ts` and
 * in-memory Linter-based level-1 tests evaluate the exact same boundary rules
 * without pulling in filesystem-reading manifest loaders.
 */
import type { Linter } from "eslint";

export const SPEC_TREE_LIBRARY_ROOT = "src/lib/spec-tree";
export const SPEC_TREE_BOUNDARY_MESSAGE =
  "Import spec-tree contracts through the library index `@/lib/spec-tree`; internal spec-tree modules stay behind the library boundary.";

export const SPEC_TREE_INTERNAL_ALIAS_PATTERN = {
  group: ["@/lib/spec-tree/*", "**/lib/spec-tree/*"],
  message: SPEC_TREE_BOUNDARY_MESSAGE,
};

/**
 * The relative specifiers that reach an internal spec-tree module from a sibling under `src/lib`: `./spec-tree/<module>`
 * from a file directly in `src/lib`, and `../spec-tree/<module>` from a file one directory below it. A deeper climb is
 * the deep-relative-import rule's to reject.
 */
export const SPEC_TREE_RELATIVE_SIBLING_SCOPES = [
  { files: ["src/lib/*.ts", "src/lib/*.tsx"], regex: "^\\./spec-tree/" },
  { files: ["src/lib/*/*.ts", "src/lib/*/*.tsx"], regex: "^\\.\\./spec-tree/" },
] as const;

/** Flat-config blocks enforcing the spec-tree library import boundary across alias and sibling relative imports. */
export function specTreeImportBoundaryConfigs(): Linter.Config[] {
  return [
    {
      files: ["**/*.ts", "**/*.tsx"],
      ignores: [`${SPEC_TREE_LIBRARY_ROOT}/**`],
      rules: {
        "no-restricted-imports": ["error", { patterns: [SPEC_TREE_INTERNAL_ALIAS_PATTERN] }],
      },
    },
    ...SPEC_TREE_RELATIVE_SIBLING_SCOPES.map(({ files, regex }): Linter.Config => ({
      files: [...files],
      ignores: [`${SPEC_TREE_LIBRARY_ROOT}/**`],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [SPEC_TREE_INTERNAL_ALIAS_PATTERN, { regex, message: SPEC_TREE_BOUNDARY_MESSAGE }],
          },
        ],
      },
    })),
  ];
}
