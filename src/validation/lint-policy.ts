import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { resolveMethodologyConfig } from "@/config/methodology-resolution";
import type { FileTree } from "@/lib/file-system/file-tree";
import { withoutGitEnvironment } from "@/lib/git/environment";
import {
  NODE_SUFFIXES,
  OUTPUT_SUFFIXES,
  resolveSpecTreeGrammarSelection,
  selectedSupersededNodeSuffixes,
  SPEC_TREE_CONFIG,
  type SpecTreeGrammarSelection,
} from "@/lib/spec-tree";
import { LINT_POLICY_BASE_REFS, LINT_POLICY_MANIFESTS, parseLintPolicyManifest } from "./lint-policy-constants";

export interface LintPolicyDeps {
  readonly files?: FileTree;
  readonly existsSync?: (path: string) => boolean;
  readonly isDirectory?: (path: string) => boolean;
  readonly readdirSync?: (path: string) => ReadonlyArray<{ readonly name: string; isDirectory(): boolean }>;
  readonly readFileSync?: (path: string) => string;
  readonly execGitSync?: (
    args: readonly string[],
    options: { readonly cwd: string; readonly env: NodeJS.ProcessEnv },
  ) => string;
  readonly env?: NodeJS.ProcessEnv;
}

const defaultLintPolicyDeps: Required<Omit<LintPolicyDeps, "files">> = {
  existsSync: (path) => existsSync(path),
  isDirectory: (path) => existsSync(path) && statSync(path).isDirectory(),
  readdirSync: (path) => readdirSync(path, { withFileTypes: true }),
  readFileSync: (path) => readFileSync(path, "utf-8"),
  execGitSync: (args, options) =>
    execFileSync("git", [...args], {
      cwd: options.cwd,
      encoding: "utf-8",
      env: options.env,
      stdio: ["ignore", "pipe", "ignore"],
    }),
  env: process.env,
};

function resolveLintPolicyDeps(
  deps?: LintPolicyDeps,
): Required<Omit<LintPolicyDeps, "files">> & { readonly files?: FileTree } {
  return {
    existsSync: deps?.existsSync ?? defaultLintPolicyDeps.existsSync,
    isDirectory: deps?.isDirectory ?? defaultLintPolicyDeps.isDirectory,
    readdirSync: deps?.readdirSync ?? defaultLintPolicyDeps.readdirSync,
    readFileSync: deps?.readFileSync ?? defaultLintPolicyDeps.readFileSync,
    execGitSync: deps?.execGitSync ?? defaultLintPolicyDeps.execGitSync,
    env: deps?.env ?? defaultLintPolicyDeps.env,
    files: deps?.files,
  };
}

const TEST_LINT_DEBT_NODE_MANIFEST_FILE = LINT_POLICY_MANIFESTS.TEST_LINT_DEBT_NODES.file;
const TEST_LINT_DEBT_NODE_MANIFEST_KEY = LINT_POLICY_MANIFESTS.TEST_LINT_DEBT_NODES.key;
const TEST_OWNED_CONSTANT_DEBT_NODE_MANIFEST_FILE = LINT_POLICY_MANIFESTS.TEST_OWNED_CONSTANT_DEBT_NODES.file;
const TEST_OWNED_CONSTANT_DEBT_NODE_MANIFEST_KEY = LINT_POLICY_MANIFESTS.TEST_OWNED_CONSTANT_DEBT_NODES.key;
const SPEC_TREE_ROOT = SPEC_TREE_CONFIG.ROOT_DIRECTORY;
const BASE_BRANCH_REFS = [LINT_POLICY_BASE_REFS.REMOTE_MAIN, LINT_POLICY_BASE_REFS.LOCAL_MAIN] as const;

function isSpecTreeNodePath(entry: string): boolean {
  return [...NODE_SUFFIXES, ...OUTPUT_SUFFIXES].some((suffix) => entry.endsWith(suffix));
}

export type LintPolicyResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string };

function readManifest(
  productDir: string,
  file: string,
  key: string,
  deps: Required<Omit<LintPolicyDeps, "files">>,
): string[] {
  return parseLintPolicyManifest(
    deps.readFileSync(join(productDir, file)),
    file,
    key,
  );
}

function manifestExists(
  productDir: string,
  file: string,
  deps: Required<Omit<LintPolicyDeps, "files">>,
): boolean {
  return deps.existsSync(join(productDir, file));
}

function findDeprecatedSpecNodePath(
  productDir: string,
  selection: SpecTreeGrammarSelection,
  deps: Required<Omit<LintPolicyDeps, "files">>,
): string | undefined {
  const supersededSuffixes = selectedSupersededNodeSuffixes(selection);
  function visit(relativeDirectory: string): string | undefined {
    const absoluteDirectory = join(productDir, relativeDirectory);
    for (const entry of deps.readdirSync(absoluteDirectory)) {
      if (!entry.isDirectory()) {
        continue;
      }

      const childPath = `${relativeDirectory}/${entry.name}`;

      if (supersededSuffixes.some((suffix) => entry.name.endsWith(suffix))) {
        return childPath;
      }

      const nestedDeprecatedPath = visit(childPath);
      if (nestedDeprecatedPath !== undefined) {
        return nestedDeprecatedPath;
      }
    }

    return undefined;
  }

  return visit(SPEC_TREE_ROOT);
}

function assertManifestEntries(
  productDir: string,
  file: string,
  entries: string[],
  suffixPredicate: (entry: string) => boolean,
  suffixDescription: string,
  deps: Required<Omit<LintPolicyDeps, "files">>,
): void {
  const duplicates = entries.filter((entry, index) => entries.indexOf(entry) !== index);

  if (duplicates.length > 0) {
    throw new Error(
      `${file} contains duplicate entries: ${duplicates.join(", ")}`,
    );
  }

  for (const entry of entries) {
    if (entry !== entry.trim()) {
      throw new Error(`${file} entry has surrounding whitespace: ${entry}`);
    }

    if (!entry.startsWith(`${SPEC_TREE_ROOT}/`)) {
      throw new Error(`${file} entry must be under ${SPEC_TREE_ROOT}/: ${entry}`);
    }

    if (entry.includes("..")) {
      throw new Error(`${file} entry must not contain '..': ${entry}`);
    }

    if (!suffixPredicate(entry)) {
      throw new Error(`${file} entry must ${suffixDescription}: ${entry}`);
    }

    const absoluteEntry = join(productDir, entry);
    if (!deps.isDirectory(absoluteEntry)) {
      throw new Error(`${file} entry does not exist as a directory: ${entry}`);
    }
  }
}

function readBaselineManifest(
  productDir: string,
  file: string,
  key: string,
  deps: Required<Omit<LintPolicyDeps, "files">>,
): string[] | undefined {
  const baselineRef = readBaselineRef(productDir, deps);
  if (baselineRef === undefined) {
    return undefined;
  }

  let content: string;
  try {
    content = deps.execGitSync(["show", `${baselineRef}:${file}`], {
      cwd: productDir,
      env: withoutGitEnvironment(deps.env),
    });
  } catch {
    return undefined;
  }

  return parseLintPolicyManifest(
    content,
    `${baselineRef}:${file}`,
    key,
  );
}

function readBaselineRef(
  productDir: string,
  deps: Required<Omit<LintPolicyDeps, "files">>,
): string | undefined {
  const mergeCommitFirstParent = readMergeCommitFirstParent(productDir, deps);
  if (mergeCommitFirstParent !== undefined) {
    return mergeCommitFirstParent;
  }

  for (const baseBranchRef of BASE_BRANCH_REFS) {
    const mergeBase = readMergeBase(productDir, baseBranchRef, deps);
    if (mergeBase !== undefined) {
      return mergeBase;
    }
  }

  return undefined;
}

function readMergeCommitFirstParent(
  productDir: string,
  deps: Required<Omit<LintPolicyDeps, "files">>,
): string | undefined {
  const secondParent = readGitRef(productDir, ["rev-parse", "--verify", "HEAD^2"], deps);
  if (secondParent === undefined) {
    return undefined;
  }
  return readGitRef(productDir, ["rev-parse", "--verify", "HEAD^1"], deps);
}

function readMergeBase(
  productDir: string,
  baseBranchRef: string,
  deps: Required<Omit<LintPolicyDeps, "files">>,
): string | undefined {
  return readGitRef(productDir, ["merge-base", "HEAD", baseBranchRef], deps);
}

function readGitRef(
  productDir: string,
  args: readonly string[],
  deps: Required<Omit<LintPolicyDeps, "files">>,
): string | undefined {
  try {
    const output = deps.execGitSync(args, {
      cwd: productDir,
      env: withoutGitEnvironment(deps.env),
    });
    return output.trim() || undefined;
  } catch {
    return undefined;
  }
}

function assertManifestDoesNotGrow(
  productDir: string,
  file: string,
  key: string,
  entries: string[],
  deps: Required<Omit<LintPolicyDeps, "files">>,
): void {
  const baselineEntries = readBaselineManifest(productDir, file, key, deps);

  if (baselineEntries === undefined) {
    return;
  }

  const baselineEntrySet = new Set(baselineEntries);
  const additions = entries.filter((entry) => !baselineEntrySet.has(entry));

  if (additions.length > 0) {
    throw new Error(
      `${file} is shrink-only. Remove the listed debt instead of adding entries: ${additions.join(", ")}`,
    );
  }
}

async function rejectDeprecatedSpecNodeSuffixes(
  productDir: string,
  deps: Required<Omit<LintPolicyDeps, "files">> & { readonly files?: FileTree },
): Promise<void> {
  if (!deps.existsSync(join(productDir, SPEC_TREE_ROOT))) {
    return;
  }
  const selection = await resolveSpecTreeGrammarSelection(
    productDir,
    deps.files === undefined ? undefined : (dir) => resolveMethodologyConfig(dir, deps.files),
  );
  const deprecatedSpecNodePath = findDeprecatedSpecNodePath(productDir, selection, deps);
  if (deprecatedSpecNodePath !== undefined) {
    throw new Error(
      `Spec Tree nodes must use current suffixes only: ${deprecatedSpecNodePath}`,
    );
  }
}

function validateTestLintDebtNodeManifest(
  productDir: string,
  entries: string[],
  deps: Required<Omit<LintPolicyDeps, "files">>,
): void {
  assertManifestEntries(
    productDir,
    TEST_LINT_DEBT_NODE_MANIFEST_FILE,
    entries,
    isSpecTreeNodePath,
    "be a Spec Tree node path",
    deps,
  );
  assertManifestDoesNotGrow(
    productDir,
    TEST_LINT_DEBT_NODE_MANIFEST_FILE,
    TEST_LINT_DEBT_NODE_MANIFEST_KEY,
    entries,
    deps,
  );
}

function validateTestOwnedConstantDebtNodeManifest(
  productDir: string,
  entries: string[],
  deps: Required<Omit<LintPolicyDeps, "files">>,
): void {
  assertManifestEntries(
    productDir,
    TEST_OWNED_CONSTANT_DEBT_NODE_MANIFEST_FILE,
    entries,
    isSpecTreeNodePath,
    "be a Spec Tree node path",
    deps,
  );
  assertManifestDoesNotGrow(
    productDir,
    TEST_OWNED_CONSTANT_DEBT_NODE_MANIFEST_FILE,
    TEST_OWNED_CONSTANT_DEBT_NODE_MANIFEST_KEY,
    entries,
    deps,
  );
}

/**
 * Validates the lint policy of the product at `productDir`. A product with a spec tree resolves its
 * grammar selection, and a node directory suffix is deprecated when that selection leaves it to a
 * version ordered before the declared target. A product without a spec tree needs no selection.
 */
export async function validateLintPolicy(
  productDir: string,
  deps?: LintPolicyDeps,
): Promise<LintPolicyResult> {
  const resolvedDeps = resolveLintPolicyDeps(deps);
  try {
    await rejectDeprecatedSpecNodeSuffixes(productDir, resolvedDeps);

    const manifestExistence = [
      manifestExists(productDir, TEST_LINT_DEBT_NODE_MANIFEST_FILE, resolvedDeps),
      manifestExists(productDir, TEST_OWNED_CONSTANT_DEBT_NODE_MANIFEST_FILE, resolvedDeps),
    ];
    if (manifestExistence.every((exists) => !exists)) {
      return { ok: true };
    }
    if (!manifestExistence.every(Boolean)) {
      return {
        ok: false,
        error: "lint policy manifests must be present together",
      };
    }

    validateTestLintDebtNodeManifest(
      productDir,
      readManifest(productDir, TEST_LINT_DEBT_NODE_MANIFEST_FILE, TEST_LINT_DEBT_NODE_MANIFEST_KEY, resolvedDeps),
      resolvedDeps,
    );
    validateTestOwnedConstantDebtNodeManifest(
      productDir,
      readManifest(
        productDir,
        TEST_OWNED_CONSTANT_DEBT_NODE_MANIFEST_FILE,
        TEST_OWNED_CONSTANT_DEBT_NODE_MANIFEST_KEY,
        resolvedDeps,
      ),
      resolvedDeps,
    );
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
