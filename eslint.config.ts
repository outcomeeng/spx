import js from "@eslint/js";
import importPlugin from "eslint-plugin-import";
import sonarjs from "eslint-plugin-sonarjs";
import unicorn from "eslint-plugin-unicorn";
import globals from "globals";
import { createJiti } from "jiti";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import tseslint from "typescript-eslint";

// Import custom rules and restricted syntax selectors
import { LEVEL_1_IN_MEMORY_RULE_ID } from "./eslint-rules/level-1-in-memory";
import { NO_ASYNC_SPAWN_OUTSIDE_LIFECYCLE_RULE_ID } from "./eslint-rules/no-async-spawn-outside-lifecycle";
import { NO_BARE_STRING_UNIONS_RULE_ID } from "./eslint-rules/no-bare-string-unions";
import { NO_BDD_TRY_CATCH_ANTI_PATTERN_RULE_ID } from "./eslint-rules/no-bdd-try-catch-anti-pattern";
import { NO_DEEP_RELATIVE_IMPORTS_RULE_ID } from "./eslint-rules/no-deep-relative-imports";
import { NO_HARDCODED_SESSION_FRONTMATTER_KEYS_RULE_ID } from "./eslint-rules/no-hardcoded-session-frontmatter-keys";
import { NO_IMPORT_SOURCE_EXTENSIONS_RULE_ID } from "./eslint-rules/no-import-source-extensions";
import { NO_PROCESS_CWD_FOR_PRODUCT_ROOTS_RULE_ID } from "./eslint-rules/no-process-cwd-for-product-roots";
import { NO_REGISTRY_POSITION_ACCESS_RULE_ID } from "./eslint-rules/no-registry-position-access";
import { NO_SPEC_REFERENCES_RULE_ID } from "./eslint-rules/no-spec-references";
import { NO_TASK_MARKER_COMMENTS_RULE_ID } from "./eslint-rules/no-task-marker-comments";
import { NO_TEST_OWNED_DOMAIN_CONSTANTS_RULE_ID } from "./eslint-rules/no-test-owned-domain-constants";
import {
  MIRROR_RULES,
  TASK_MARKER_COMMENT_FALLBACK_FILES,
  TYPE_AWARE_PARSER_OPTIONS,
} from "./eslint-rules/offline-mirror";
import {
  TEST_ASSERTION_STRING_LITERAL_RULE,
  TEST_READ_FILE_SYNC_IMPORT_RULE,
  testRestrictedSyntax,
  tsRestrictedSyntax,
} from "./eslint-rules/restricted-syntax";
import { readTypeScriptExcludeGlobs } from "./src/validation/eslint-config-exclusions";
import { LINT_POLICY_MANIFESTS, parseLintPolicyManifest } from "./src/validation/lint-policy-constants";

type CustomRulesModule = typeof import("./eslint-rules");
type NodeKindsRuleModule = typeof import("./eslint-rules/no-hardcoded-spec-tree-node-kinds");
type NodeStatesRuleModule = typeof import("./eslint-rules/no-hardcoded-spec-tree-node-states");

// ESLint loads this file through a jiti instance that resolves none of the
// project's path aliases. The custom rules read source registries through the
// spec-tree library index, which imports aliased modules, so they load through
// a jiti instance that maps `@` to `src/`.
const SOURCE_ALIAS_LOADER = createJiti(import.meta.url, {
  alias: { "@": fileURLToPath(new URL("src", import.meta.url)) },
});
const customRules = await SOURCE_ALIAS_LOADER.import<CustomRulesModule["default"]>("./eslint-rules", {
  default: true,
});
const { NO_HARDCODED_SPEC_TREE_NODE_KINDS_RULE_ID } = await SOURCE_ALIAS_LOADER.import<NodeKindsRuleModule>(
  "./eslint-rules/no-hardcoded-spec-tree-node-kinds",
);
const { NO_HARDCODED_SPEC_TREE_NODE_STATES_RULE_ID } = await SOURCE_ALIAS_LOADER.import<NodeStatesRuleModule>(
  "./eslint-rules/no-hardcoded-spec-tree-node-states",
);

/** The Nodes whose level-1 tests reach nothing outside memory, so the level-1 rule holds there as an error. */
const LEVEL_1_IN_MEMORY_NODES = [
  "spx/13-cli.enabler",
  "spx/13-cli.enabler/21-cli-subprocess-test-harness.enabler",
  "spx/13-cli.enabler/21-spawn-fixture-harness.enabler",
  "spx/15-agent-run-journal.enabler",
  "spx/16-config.enabler",
  "spx/16-config.enabler/21-config-cli.enabler",
  "spx/16-config.enabler/32-shared-config-primitives.enabler",
  "spx/16-config.enabler/43-domain-execution-descriptors.enabler",
  "spx/16-config.enabler/43-methodology-config.enabler",
  "spx/16-config.enabler/54-canonical-descriptor-digest.enabler",
  "spx/16-config.enabler/65-product-directory-api.enabler",
  "spx/17-file-inclusion.enabler",
  "spx/17-file-inclusion.enabler/21-ignore-source.enabler",
  "spx/17-file-inclusion.enabler/21-ignore-source.enabler/21-test-harness.enabler",
  "spx/17-file-inclusion.enabler/32-path-predicates.enabler",
  "spx/17-file-inclusion.enabler/43-scope-resolver.enabler",
  "spx/17-file-inclusion.enabler/43-scope-resolver.enabler/21-test-harness.enabler",
  "spx/17-file-inclusion.enabler/65-domain-path-filters.enabler",
  "spx/18-state.enabler/15-state-test-harness.enabler",
  "spx/18-state.enabler/21-product-root.enabler",
  "spx/18-state.enabler/32-scope-addressing.enabler",
  "spx/18-state.enabler/32-worktree-topology.enabler",
  "spx/18-state.enabler/43-git-utility.enabler",
  "spx/18-state.enabler/43-record-store.enabler",
  "spx/18-state.enabler/43-record-store.enabler/21-test-harness.enabler",
  "spx/18-state.enabler/71-appendable-journal-store.enabler",
  "spx/18-state.enabler/71-snapshot-store.enabler",
  "spx/21-infrastructure.enabler/11-atomic-file-write.enabler",
  "spx/21-infrastructure.enabler/11-host-command-lock.enabler",
  "spx/21-infrastructure.enabler/21-result-delivery.enabler",
  "spx/21-infrastructure.enabler/43-code-quality-analysis.enabler",
  "spx/21-infrastructure.enabler/43-github-ci.enabler/21-artifact-journal-store.enabler",
  "spx/21-infrastructure.enabler/43-precommit.enabler",
  "spx/21-infrastructure.enabler/43-precommit.enabler/15-test-harness.enabler",
  "spx/21-infrastructure.enabler/54-hooks.enabler",
  "spx/21-infrastructure.enabler/54-hooks.enabler/21-session-start.enabler/21-session-id.enabler",
  "spx/21-infrastructure.enabler/54-hooks.enabler/21-session-start.enabler/32-worktree-claim.enabler",
  "spx/21-infrastructure.enabler/54-hooks.enabler/21-session-start.enabler/43-compact-output.enabler",
  "spx/22-test-environment.enabler",
  "spx/22-test-environment.enabler/32-git-worktree.enabler",
  "spx/22-test-environment.enabler/32-git-worktree.enabler/21-git-command-test-harness.enabler",
  "spx/22-test-environment.enabler/32-spec-tree-fixtures.enabler",
  "spx/22-test-environment.enabler/32-worktree-layout.enabler",
  "spx/23-spec-tree.enabler",
  "spx/23-spec-tree.enabler/29-filename-grammar.enabler",
  "spx/23-spec-tree.enabler/32-spec-tree-source.enabler",
  "spx/23-spec-tree.enabler/43-entry-recognition.enabler",
  "spx/23-spec-tree.enabler/48-evidence-references.capability",
  "spx/23-spec-tree.enabler/54-spec-tree-assembly.enabler",
  "spx/25-outcomeeng.enabler/31-changes.enabler/32-change-drafts.enabler",
  "spx/25-outcomeeng.enabler/31-methodology-plugin.enabler",
  "spx/26-release.enabler",
  "spx/26-release.enabler/21-release-data.enabler",
  "spx/26-release.enabler/32-documentation-sync.enabler",
  "spx/26-release.enabler/32-release-notes.enabler",
  "spx/26-release.enabler/43-publish-dispatch.enabler",
  "spx/31-spec-domain.enabler/21-node-status.enabler",
  "spx/31-spec-domain.enabler/21-node-status.enabler/32-node-status-test-support.enabler",
  "spx/31-spec-domain.enabler/32-spec-cli-rendering.enabler",
  "spx/31-spec-domain.enabler/43-context-ingestion.enabler",
  "spx/31-spec-domain.enabler/43-context-ingestion.enabler/43-target-resolution.enabler",
  "spx/31-spec-domain.enabler/43-context-ingestion.enabler/54-read-set-projection.enabler",
  "spx/31-spec-domain.enabler/43-context-ingestion.enabler/65-citation-provenance.enabler",
  "spx/31-spec-domain.enabler/43-context-ingestion.enabler/65-content-projection.enabler",
  "spx/31-spec-domain.enabler/43-context-ingestion.enabler/65-understand-payload.enabler",
  "spx/31-spec-domain.enabler/43-context-ingestion.enabler/76-multi-target-composition.enabler",
  "spx/31-spec-domain.enabler/54-spec-cli-commands.enabler",
  "spx/33-harness-environment.enabler",
  "spx/33-harness-environment.enabler/32-agent-config.enabler",
  "spx/34-verification.enabler/21-verification-context.enabler",
  "spx/34-verification.enabler/21-verification-input.enabler",
  "spx/34-verification.enabler/32-verify.enabler",
  "spx/34-verification.enabler/32-verify.enabler/21-run-context.enabler",
  "spx/34-verification.enabler/32-verify.enabler/32-evidence-append.enabler",
  "spx/34-verification.enabler/32-verify.enabler/37-scope-reconciliation.enabler",
  "spx/34-verification.enabler/32-verify.enabler/43-terminal-projection.enabler",
  "spx/34-verification.enabler/32-verify.enabler/54-change-runs.enabler",
  "spx/34-verification.enabler/32-verify.enabler/65-audit.enabler/21-audit-evidence-model.enabler",
  "spx/34-verification.enabler/32-verify.enabler/65-audit.enabler/32-audit-run-projection.enabler",
  "spx/34-verification.enabler/32-verify.enabler/65-probe-evidence-model.enabler",
  "spx/34-verification.enabler/32-verify.enabler/65-review.enabler/32-review-run-projection.enabler",
  "spx/34-verification.enabler/32-verify.enabler/65-test-evidence-model.enabler",
  "spx/34-verification.enabler/43-execute.enabler",
  "spx/36-session.enabler",
  "spx/36-session.enabler/21-session-test-harness.enabler",
  "spx/36-session.enabler/32-session-identity.enabler",
  "spx/36-session.enabler/43-session-store.enabler",
  "spx/36-session.enabler/43-session-store.enabler/21-test-harness.enabler",
  "spx/36-session.enabler/54-auto-injection.enabler",
  "spx/36-session.enabler/54-session-reconciliation.enabler",
  "spx/36-session.enabler/54-session-retention.enabler",
  "spx/36-session.enabler/65-session-claim.enabler",
  "spx/36-session.enabler/76-session-cli.enabler",
  "spx/36-session.enabler/87-session-pick.enabler",
  "spx/36-session.enabler/87-session-pick.enabler/21-launch-runner-test-harness.enabler",
  "spx/37-compact.enabler",
  "spx/38-worktree.enabler/32-occupancy-store.enabler",
  "spx/38-worktree.enabler/32-occupancy-store.enabler/21-test-harness.enabler",
  "spx/38-worktree.enabler/43-worktree-cli.enabler",
  "spx/41-test.enabler",
  "spx/41-test.enabler/21-python-test.enabler",
  "spx/41-test.enabler/21-python-test.enabler/32-test-harness.enabler",
  "spx/41-test.enabler/21-typescript-test.enabler",
  "spx/41-test.enabler/21-typescript-test.enabler/32-journal-reporter.enabler",
  "spx/41-test.enabler/21-typescript-test.enabler/32-journal-reporter.enabler/32-read-recorder.enabler",
  "spx/41-test.enabler/21-typescript-test.enabler/32-journal-reporter.enabler/32-test-harness.enabler",
  "spx/41-test.enabler/21-typescript-test.enabler/32-test-harness.enabler",
  "spx/41-test.enabler/43-last-run-evidence.enabler",
  "spx/41-test.enabler/43-last-run-evidence.enabler/15-test-state-generator.enabler",
  "spx/41-test.enabler/85-agent-test-output.enabler",
  "spx/41-test.enabler/90-targeted-execution.enabler",
  "spx/41-test.enabler/95-changed-set-planning.enabler",
  "spx/41-validation.enabler",
  "spx/41-validation.enabler/32-typescript-validation.enabler",
  "spx/41-validation.enabler/32-typescript-validation.enabler/21-eslint-test-harness.enabler",
  "spx/41-validation.enabler/32-typescript-validation.enabler/32-ast-enforcement.enabler",
  "spx/41-validation.enabler/32-typescript-validation.enabler/32-circular-deps.enabler",
  "spx/41-validation.enabler/32-typescript-validation.enabler/32-lint.enabler",
  "spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/21-detection.enabler",
  "spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/32-path-filter.enabler",
  "spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/32-value-allowlist.enabler",
  "spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/32-value-allowlist.enabler/21-allowlist-existing.enabler",
  "spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/32-value-allowlist.enabler/21-allowlist-existing.enabler/21-test-harness.enabler",
  "spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/36-literal-fixture-harness.enabler",
  "spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/54-output-modes.enabler",
  "spx/41-validation.enabler/32-typescript-validation.enabler/32-type-check.enabler",
  "spx/41-validation.enabler/32-typescript-validation.enabler/32-unused-code.enabler",
  "spx/41-validation.enabler/65-markdown-validation.enabler",
  "spx/41-validation.enabler/76-formatting.enabler",
  "spx/46-agent.enabler",
  "spx/46-agent.enabler/21-resume.enabler",
  "spx/46-agent.enabler/32-search.enabler",
  "spx/54-diagnose.enabler",
  "spx/54-diagnose.enabler/43-methodology-context.enabler",
  "spx/54-diagnose.enabler/43-session-environment.enabler",
  "spx/54-diagnose.enabler/43-session-store.enabler",
  "spx/54-diagnose.enabler/43-worktree-pool.enabler",
  "spx/60-surfaces.enabler/21-cli-surface.enabler/21-draft.enabler",
  "spx/60-surfaces.enabler/21-cli-surface.enabler/21-journal.enabler",
  "spx/60-surfaces.enabler/21-cli-surface.enabler/21-orchestration.enabler",
  "spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler",
  "spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-execute-run.enabler",
  "spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-record-run.enabler",
] as const;

const TEST_LINT_DEBT_NODE_MANIFEST_FILE = LINT_POLICY_MANIFESTS.TEST_LINT_DEBT_NODES.file;
const TEST_LINT_DEBT_NODE_MANIFEST_KEY = LINT_POLICY_MANIFESTS.TEST_LINT_DEBT_NODES.key;
const TEST_OWNED_CONSTANT_DEBT_NODE_MANIFEST_FILE = LINT_POLICY_MANIFESTS.TEST_OWNED_CONSTANT_DEBT_NODES.file;
const TEST_OWNED_CONSTANT_DEBT_NODE_MANIFEST_KEY = LINT_POLICY_MANIFESTS.TEST_OWNED_CONSTANT_DEBT_NODES.key;
export const ESLINT_TYPESCRIPT_CONFIG_FILES = {
  FULL: "./tsconfig.json",
  PRODUCTION: "./tsconfig.production.json",
} as const;

/** Root build-config files: outside the TypeScript project's trees, each loaded by its own tool's native module loader. */
const ROOT_BUILD_CONFIG_FILES = ["*.config.ts", "eslint.config.*.ts"] as const;

const SPEC_TREE_LIBRARY_ROOT = "src/lib/spec-tree";
const SPEC_TREE_BOUNDARY_MESSAGE =
  "Import spec-tree contracts through the library index `@/lib/spec-tree`; internal spec-tree modules stay behind the library boundary.";
const SPEC_TREE_INTERNAL_ALIAS_PATTERN = {
  group: ["@/lib/spec-tree/*", "**/lib/spec-tree/*"],
  message: SPEC_TREE_BOUNDARY_MESSAGE,
};

/**
 * The relative specifiers that reach an internal spec-tree module from a sibling under `src/lib`: `./spec-tree/<module>`
 * from a file directly in `src/lib`, and `../spec-tree/<module>` from a file one directory below it. A deeper climb is
 * the deep-relative-import rule's to reject.
 */
const SPEC_TREE_RELATIVE_SIBLING_SCOPES = [
  { files: ["src/lib/*.ts", "src/lib/*.tsx"], regex: "^\\./spec-tree/" },
  { files: ["src/lib/*/*.ts", "src/lib/*/*.tsx"], regex: "^\\.\\./spec-tree/" },
] as const;

export interface BuildEslintConfigOptions {
  readonly typescriptConfigFile?: string;
}

function readManifest(file: string, key: string): string[] {
  return parseLintPolicyManifest(
    readFileSync(file, "utf-8"),
    file,
    key,
  );
}

function toTestLintDebtNodeTestGlob(path: string): string {
  // Legacy lint debt predates alternate test suffix support and tracks only
  // canonical `.test.ts` files under each listed node.
  return `${path}/**/*.test.ts`;
}

function toTestOwnedConstantDebtNodeTestGlobs(path: string): readonly string[] {
  return [
    `${path}/**/*.test.ts`,
    `${path}/**/*.spec.ts`,
    `${path}/**/tests/**/*.ts`,
    `${path}/**/__tests__/**/*.ts`,
  ];
}

function isLegacyLintNoiseRule(
  rule: (typeof testRestrictedSyntax)[number],
): boolean {
  return (
    rule === TEST_ASSERTION_STRING_LITERAL_RULE
    || rule === TEST_READ_FILE_SYNC_IMPORT_RULE
  );
}

const testLintDebtNodePaths = readManifest(
  TEST_LINT_DEBT_NODE_MANIFEST_FILE,
  TEST_LINT_DEBT_NODE_MANIFEST_KEY,
);
const testOwnedConstantDebtNodePaths = readManifest(
  TEST_OWNED_CONSTANT_DEBT_NODE_MANIFEST_FILE,
  TEST_OWNED_CONSTANT_DEBT_NODE_MANIFEST_KEY,
);
const testLintDebtNodeTestGlobs = testLintDebtNodePaths.map(toTestLintDebtNodeTestGlob);
const testOwnedConstantDebtNodeTestGlobs = testOwnedConstantDebtNodePaths.flatMap(
  toTestOwnedConstantDebtNodeTestGlobs,
);
const testLintDebtRestrictedSyntax = testRestrictedSyntax.filter(
  (rule) => !isLegacyLintNoiseRule(rule),
);

export function buildEslintConfig(options: BuildEslintConfigOptions = {}) {
  const typescriptConfigFile = options.typescriptConfigFile ?? ESLINT_TYPESCRIPT_CONFIG_FILES.FULL;
  const tsExclusionGlobs = readTypeScriptExcludeGlobs(typescriptConfigFile);

  return [
    // Ignore patterns - tsconfig.json exclusions + ESLint-specific patterns
    {
      ignores: [
        // Add ESLint-specific ignore rules below only if they cannot be
        // handled in tsconfig.json

        // From tsconfig.json (single source of truth)
        ...tsExclusionGlobs,
      ],
    },

    // Base configuration for all files
    {
      plugins: {
        import: importPlugin,
      },
      languageOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
        parser: tseslint.parser,
        globals: {
          ...globals.node,
          ...globals.es2021,
        },
      },
    },

    // JavaScript recommended rules
    js.configs.recommended,

    // TypeScript configuration
    {
      files: ["**/*.ts", "**/*.tsx"],
      plugins: {
        "@typescript-eslint": tseslint.plugin,
      },
      languageOptions: {
        parser: tseslint.parser,
      },
      rules: {
        ...tseslint.configs.recommended[2].rules,
        "@typescript-eslint/no-unused-vars": [
          "error",
          { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
        ],
        // Disable rules that conflict with TypeScript compiler
        "no-unreachable": "off",
        "no-redeclare": "off",
        "no-undef": "off", // TypeScript handles this better
        "no-dupe-class-members": "off",
        // Enable TypeScript-specific versions
        "@typescript-eslint/no-redeclare": "error",
        // Ban enums, "as any", "<any>" assertions
        "no-restricted-syntax": ["error", ...tsRestrictedSyntax],
      },
    },

    // Type-aware lint mirror — the deterministic offline floor of code-quality
    // enforcement. Runs rules drawn from SonarJS, the type-aware
    // @typescript-eslint rules, ESLint core, eslint-plugin-import, the custom
    // spx plugin, and the unicorn-family modernization rules locally, at two
    // tiers: an error tier
    // for finding classes cleared from the tree and a warn tier for classes
    // whose backlog is uncleared. A backlog session flips a class to error as
    // its last occurrence clears.
    {
      // Scoped to the trees in tsconfig.json `include`, so the project service
      // resolves a project for every linted file. Root build-config files
      // (eslint.config.ts, vitest.config.ts, …) sit outside the project and are
      // left on syntax-only parsing.
      files: [
        "src/**/*.{ts,tsx}",
        "bin/**/*.{ts,tsx}",
        "scripts/**/*.{ts,tsx}",
        "testing/**/*.{ts,tsx}",
        "spx/**/*.{ts,tsx}",
      ],
      plugins: {
        "@typescript-eslint": tseslint.plugin,
        spx: customRules,
        sonarjs,
        unicorn,
        import: importPlugin,
      },
      languageOptions: {
        parser: tseslint.parser,
        parserOptions: TYPE_AWARE_PARSER_OPTIONS,
      },
      rules: MIRROR_RULES,
    },

    // ESLint config files and other script files
    {
      files: [".eslintrc.{js,cjs}", "eslint.config.js", "tailwind.config.ts"],
      languageOptions: {
        sourceType: "script",
        globals: {
          node: true,
        },
      },
      rules: {
        "@typescript-eslint/no-require-imports": "off",
      },
    },

    // TypeScript declaration files
    {
      files: ["**/*.d.ts"],
      rules: {
        "@typescript-eslint/no-unused-vars": "off",
      },
    },

    // Test files overrides
    {
      files: ["**/*.test.ts", "**/*.test.tsx"],
      languageOptions: {
        globals: {
          // Test environment globals
          describe: "readonly",
          it: "readonly",
          expect: "readonly",
          beforeEach: "readonly",
          afterEach: "readonly",
          beforeAll: "readonly",
          afterAll: "readonly",
          vi: "readonly",
          vitest: "readonly",
          test: "readonly",
        },
      },
      rules: {
        "@typescript-eslint/no-explicit-any": "error",
        "@typescript-eslint/no-non-null-assertion": "off",
        "@typescript-eslint/no-unnecessary-condition": "off",
        "@typescript-eslint/no-unsafe-assignment": "off",
        "@typescript-eslint/no-unsafe-call": "off",
        "@typescript-eslint/no-unsafe-member-access": "off",
        // Allow unimported test utilities and transformers
        "no-undef": "off",
        "@typescript-eslint/no-redeclare": "off",
        // Ban vi.mock(), vi.fn(), string literals in assertions, skipIf, readFileSync
        "no-restricted-syntax": [
          "error",
          ...tsRestrictedSyntax,
          ...testRestrictedSyntax,
        ],
      },
    },
    ...(testLintDebtNodeTestGlobs.length === 0
      ? []
      : [{
        files: testLintDebtNodeTestGlobs,
        rules: {
          "no-restricted-syntax": [
            "error",
            ...tsRestrictedSyntax,
            ...testLintDebtRestrictedSyntax,
          ],
        },
      }]),

    // Custom rules — all TypeScript files
    {
      files: ["**/*.ts", "**/*.tsx"],
      plugins: {
        spx: customRules,
      },
      rules: {
        [NO_ASYNC_SPAWN_OUTSIDE_LIFECYCLE_RULE_ID]: "error",
        [NO_BARE_STRING_UNIONS_RULE_ID]: "error",
        [NO_DEEP_RELATIVE_IMPORTS_RULE_ID]: "error",
        [NO_IMPORT_SOURCE_EXTENSIONS_RULE_ID]: "error",
        [NO_SPEC_REFERENCES_RULE_ID]: "error",
      },
    },

    // Spec-tree library boundary: every module outside the library reaches its
    // contracts through `src/lib/spec-tree/index.ts`, never an internal module.
    {
      files: ["**/*.ts", "**/*.tsx"],
      ignores: [`${SPEC_TREE_LIBRARY_ROOT}/**`],
      rules: {
        "no-restricted-imports": ["error", { patterns: [SPEC_TREE_INTERNAL_ALIAS_PATTERN] }],
      },
    },
    // A sibling module under `src/lib` can also reach an internal spec-tree
    // module by a relative specifier. Each scope restates the alias pattern,
    // because a later block's options replace an earlier block's for a rule.
    ...SPEC_TREE_RELATIVE_SIBLING_SCOPES.map(({ files, regex }) => ({
      files: [...files],
      ignores: [`${SPEC_TREE_LIBRARY_ROOT}/**`],
      rules: {
        "no-restricted-imports": ["error", {
          patterns: [SPEC_TREE_INTERNAL_ALIAS_PATTERN, { regex, message: SPEC_TREE_BOUNDARY_MESSAGE }],
        }],
      },
    })),

    // Root build-config files sit outside the TypeScript project's trees and are
    // loaded by their own tool's native module loader — Vite's native config
    // loader resolves a relative specifier as Node ESM does and requires its
    // extension — so the extensionless-source rule governs the project's trees
    // alone.
    {
      files: [...ROOT_BUILD_CONFIG_FILES],
      rules: {
        [NO_IMPORT_SOURCE_EXTENSIONS_RULE_ID]: "off",
      },
    },
    {
      files: [...TASK_MARKER_COMMENT_FALLBACK_FILES],
      plugins: {
        spx: customRules,
      },
      rules: {
        [NO_TASK_MARKER_COMMENTS_RULE_ID]: "error",
      },
    },
    {
      files: [
        "src/**/*.{ts,tsx}",
        "bin/**/*.{ts,tsx}",
        "scripts/**/*.{ts,tsx}",
        "testing/generators/**/*.{ts,tsx}",
      ],
      plugins: {
        spx: customRules,
      },
      rules: {
        [NO_PROCESS_CWD_FOR_PRODUCT_ROOTS_RULE_ID]: "error",
      },
    },
    {
      files: [
        "src/commands/session/**/*.ts",
        "src/domains/session/**/*.ts",
        "spx/36-session.enabler/**/*.ts",
        "testing/harnesses/session/**/*.ts",
      ],
      plugins: {
        spx: customRules,
      },
      rules: {
        [NO_HARDCODED_SESSION_FRONTMATTER_KEYS_RULE_ID]: "error",
      },
    },
    // Custom rules for test files
    {
      files: ["**/*.test.ts", "**/*.spec.ts", "**/tests/**/*.ts", "**/__tests__/**/*.ts"],
      plugins: {
        spx: customRules,
      },
      rules: {
        [NO_BDD_TRY_CATCH_ANTI_PATTERN_RULE_ID]: "error",
        [NO_HARDCODED_SPEC_TREE_NODE_KINDS_RULE_ID]: "error",
        [NO_HARDCODED_SPEC_TREE_NODE_STATES_RULE_ID]: "error",
        [NO_REGISTRY_POSITION_ACCESS_RULE_ID]: "error",
      },
    },
    // Level-1 test files stay in memory; warning level until every level-1 test reaches no boundary.
    {
      files: ["**/*.l1.test.ts", "**/*.l1.test.tsx"],
      plugins: {
        spx: customRules,
      },
      rules: {
        [LEVEL_1_IN_MEMORY_RULE_ID]: "warn",
      },
    },
    // Nodes whose level-1 tests run in memory: a reach outside memory is an error there.
    {
      files: LEVEL_1_IN_MEMORY_NODES.map((node) => `${node}/tests/**/*.l1.test.ts`),
      plugins: {
        spx: customRules,
      },
      rules: {
        [LEVEL_1_IN_MEMORY_RULE_ID]: "error",
      },
    },
    {
      files: ["spx/**/*.test.ts", "spx/**/*.spec.ts", "spx/**/tests/**/*.ts", "spx/**/__tests__/**/*.ts"],
      plugins: {
        spx: customRules,
      },
      rules: {
        [NO_TEST_OWNED_DOMAIN_CONSTANTS_RULE_ID]: "error",
      },
    },
    ...(testLintDebtNodeTestGlobs.length === 0
      ? []
      : [{
        files: testLintDebtNodeTestGlobs,
        rules: {
          "@typescript-eslint/no-explicit-any": "off",
          [NO_HARDCODED_SPEC_TREE_NODE_KINDS_RULE_ID]: "warn",
          [NO_HARDCODED_SPEC_TREE_NODE_STATES_RULE_ID]: "warn",
        },
      }]),
    ...(testOwnedConstantDebtNodeTestGlobs.length === 0
      ? []
      : [{
        files: testOwnedConstantDebtNodeTestGlobs,
        rules: {
          [NO_HARDCODED_SPEC_TREE_NODE_KINDS_RULE_ID]: "error",
          [NO_HARDCODED_SPEC_TREE_NODE_STATES_RULE_ID]: "error",
          [NO_TEST_OWNED_DOMAIN_CONSTANTS_RULE_ID]: "warn",
        },
      }]),
  ];
}

export default buildEslintConfig();
