/**
 * Markdown validation step.
 *
 * Validates markdown files using markdownlint-cli2's programmatic API.
 * Configuration is built in code and passed via optionsOverride --
 * no config files are written to validated directories.
 *
 * @module validation/steps/markdown
 */

import { existsSync, statSync } from "node:fs";
import { basename, dirname, join, relative as pathRelative } from "node:path";

import { resolveMethodologyConfig } from "@/config/methodology-resolution";
import { normalizePathPrefix } from "@/config/primitives/path-filter";
import { toMessage } from "@/lib/error-message";
import type { FileTree } from "@/lib/file-system/file-tree";
import { defaultGitDependencies } from "@/lib/git/root";
import { listTrackedPaths, TRACKED_PATH_DIRECTORY_SEPARATOR } from "@/lib/git/tracked-paths";
import { createNodeStatusExcludeReader } from "@/lib/node-status";
import {
  resolveSpecTreeGrammarSelection,
  selectsFourZeroGrammar,
  SPEC_TREE_CONFIG,
  type SpecTreeGrammarSelection,
} from "@/lib/spec-tree";

// @ts-expect-error markdownlint-cli2 has no TypeScript type declarations
import { main as markdownlintMain } from "markdownlint-cli2";
import relativeLinksRule from "markdownlint-rule-relative-links";

import { MARKDOWN_LEADING_SLUG_RULE_CONFIG, markdownLeadingSlugRule } from "./markdown-leading-slug-rule";
import {
  createMarkdownLinkShapeRule,
  MARKDOWN_LINK_SHAPE_RULE_CONFIG,
  MARKDOWN_LINK_SHAPE_RULE_NAME,
  markdownLinkShapeRule,
  type MarkdownlintCustomRule,
} from "./markdown-link-shape-rule";
import { readNodeSpecIdentities } from "./markdown-node-spec-index";
import {
  MARKDOWN_NODE_SPEC_RULE_CONFIG,
  markdownNodeSpecRule,
  type NodeSpecIdentity,
  restoreFrontMatterLine,
} from "./markdown-node-spec-rule";

// =============================================================================
// CONSTANTS
// =============================================================================

/** Default directories to validate when no path operands are specified. */
export const MARKDOWN_DEFAULT_DIRECTORY_NAMES = [SPEC_TREE_CONFIG.ROOT_DIRECTORY, "docs"] as const;
export const MARKDOWN_PRIMARY_FILE_EXTENSION = ".md";
/** The secondary markdown extension: a file operand admits it, while directory scope globs only the primary one. */
export const MARKDOWN_SECONDARY_FILE_EXTENSION = ".markdown";
/** Every extension that makes a file operand a markdown target. */
export const MARKDOWN_FILE_EXTENSIONS: ReadonlySet<string> = new Set([
  MARKDOWN_PRIMARY_FILE_EXTENSION,
  MARKDOWN_SECONDARY_FILE_EXTENSION,
]);
export const MARKDOWN_DIRECTORY_GLOB = "**/*.md";

/** Built-in markdownlint rules enabled for validation (MD024 excluded — configured per directory). */
export const MARKDOWN_ENABLED_BUILTIN_RULES = {
  MD001: true,
  MD003: true,
  MD009: true,
  MD010: true,
  MD025: true,
  MD047: true,
} as const;
export const MARKDOWN_CONFIG_CONTROL_KEYS = {
  DEFAULT: "default",
  DUPLICATE_HEADINGS: "MD024",
  CUSTOM_RULES: "customRules",
} as const;

/** Directories where MD024 is disabled entirely (generated/repetitive headings are normal). */
const MD024_DISABLED_DIRECTORIES = ["docs"] as const;

/** Product-root-relative directories whose first segment selects a directory-specific configuration. */
const DIRECTORY_SPECIFIC_CONFIG_NAMES: readonly string[] = MARKDOWN_DEFAULT_DIRECTORY_NAMES;
export const MARKDOWN_VALIDATION_TARGET_KIND = {
  DIRECTORY: "directory",
  FILE: "file",
} as const;

export const MARKDOWN_VALIDATION_TARGET_DIAGNOSTICS = {
  MISSING_OR_UNRELATED_SCOPE: "not an existing directory or markdown file",
} as const;

// =============================================================================
// TYPES
// =============================================================================

/** A structured error from markdown validation. */
export interface MarkdownError {
  /** Absolute path to the file containing the error. */
  file: string;
  /** Line number where the error occurs (1-based). */
  line: number;
  /** Description of the error including rule name and detail. */
  detail: string;
}

/** Result of markdown validation. */
export interface MarkdownValidationResult {
  /** Whether all files passed validation. */
  success: boolean;
  /** Structured errors found during validation. */
  errors: MarkdownError[];
}

/** A markdownlint custom rule object. */
interface MarkdownlintRule {
  readonly names: MarkdownlintCustomRule["names"];
  readonly description: string;
  readonly tags: MarkdownlintCustomRule["tags"];
}

/** Options for the validateMarkdown function. */
export interface ValidateMarkdownOptions {
  /** Files or directories to validate. */
  targets: MarkdownValidationTarget[];
  /** Product directory for resolving product-absolute links. */
  productDir?: string;
  /** Whether spx/EXCLUDE node-status skips apply to direct spec-node markdown files. */
  applyNodeStatusExcludes?: boolean;
  /** Product-relative validation path excludes to pass to markdownlint. */
  validationPathExcludes?: readonly string[];
}

export interface MarkdownlintRunOptions {
  readonly directory: string;
  readonly argv: string[];
  readonly optionsOverride: Record<string, unknown>;
  readonly noImport: boolean;
  readonly logMessage: (message: string) => void;
  readonly logError: (message: string) => void;
}

export interface MarkdownValidationDeps {
  readonly runMarkdownlint: (options: MarkdownlintRunOptions) => Promise<void>;
  /** The product-relative paths git tracks under the product root, or `undefined` outside a git repository. */
  readonly listTrackedPaths: (productDir: string) => Promise<ReadonlySet<string> | undefined>;
  /** Optional in-memory file tree for config, node-spec, and exclude reads. */
  readonly files?: FileTree;
  /** Optional relative-links custom rule implementation replacing `markdownlint-rule-relative-links`. */
  readonly relativeLinksRule?: MarkdownlintCustomRule;
  /** Optional target stat boundary for validation-path exclude resolution. */
  readonly targetDeps?: MarkdownValidationTargetDeps;
}

export interface MarkdownDefaultDirectoriesDeps {
  readonly existsSync: (path: string) => boolean;
}

export interface MarkdownlintConfigDeps {
  readonly relativeLinksRule?: MarkdownlintCustomRule;
}

interface MarkdownTargetScope {
  readonly productDir: string | undefined;
  readonly ignoreGlobs: readonly string[];
  readonly trackedPaths: readonly string[] | undefined;
  /** The grammar selection of the product's methodology declaration, which the link-shape rule judges links by. */
  readonly grammarSelection: SpecTreeGrammarSelection | undefined;
  /** The identity of every node spec in the tree, which the node-spec rule judges `id` uniqueness by. */
  readonly nodeSpecs: readonly NodeSpecIdentity[] | undefined;
}

export interface MarkdownValidationTarget {
  readonly kind: MarkdownValidationTargetKind;
  readonly path: string;
}

export type MarkdownValidationTargetKind =
  (typeof MARKDOWN_VALIDATION_TARGET_KIND)[keyof typeof MARKDOWN_VALIDATION_TARGET_KIND];

export interface MarkdownSkippedValidationTarget {
  readonly path: string;
  readonly reason: string;
}

export interface MarkdownValidationTargetResolution {
  readonly skipped?: MarkdownSkippedValidationTarget;
  readonly target?: MarkdownValidationTarget;
}

export interface MarkdownValidationTargetDeps {
  readonly statSync: typeof statSync;
}

const defaultMarkdownValidationTargetDeps: MarkdownValidationTargetDeps = {
  statSync,
};

const defaultMarkdownValidationDeps: MarkdownValidationDeps = {
  runMarkdownlint: async (options) => {
    await markdownlintMain(options);
  },
  listTrackedPaths: (productDir) => listTrackedPaths(productDir, defaultGitDependencies),
};

// =============================================================================
// CONFIGURATION
// =============================================================================

/**
 * Build the markdownlint configuration object.
 *
 * MD024 (no duplicate headings) is configured per directory:
 * - `spx/` and other spec directories: `siblings_only` — allows same heading
 *   under different parents, flags true sibling duplicates
 * - `docs/`: disabled — generated/repetitive docs commonly reuse headings
 *
 * Link checking is the spec-tree link-shape rule for `spx/` and
 * `markdownlint-rule-relative-links` for every other directory.
 *
 * @param directoryName - Basename of the directory being validated (e.g. "spx", "docs")
 * @returns Configuration object for markdownlint-cli2's optionsOverride
 */
export function buildMarkdownlintConfig(
  directoryName: string,
  deps?: MarkdownlintConfigDeps,
): {
  default: boolean;
  MD001: boolean;
  MD003: boolean;
  MD009: boolean;
  MD010: boolean;
  MD024: boolean | { siblings_only: boolean };
  MD025: boolean;
  MD047: boolean;
  customRules: MarkdownlintRule[];
} {
  const md024Disabled = MD024_DISABLED_DIRECTORIES.includes(
    directoryName as (typeof MD024_DISABLED_DIRECTORIES)[number],
  );
  const linkShapeRule = deps?.relativeLinksRule === undefined
    ? markdownLinkShapeRule
    : createMarkdownLinkShapeRule(deps.relativeLinksRule);
  const docsRelativeLinksRule = deps?.relativeLinksRule ?? (relativeLinksRule as unknown as MarkdownlintRule);

  return {
    [MARKDOWN_CONFIG_CONTROL_KEYS.DEFAULT]: false,
    ...MARKDOWN_ENABLED_BUILTIN_RULES,
    [MARKDOWN_CONFIG_CONTROL_KEYS.DUPLICATE_HEADINGS]: md024Disabled ? false : { siblings_only: true },
    [MARKDOWN_CONFIG_CONTROL_KEYS.CUSTOM_RULES]: [
      ...(directoryName === SPEC_TREE_CONFIG.ROOT_DIRECTORY
        ? [linkShapeRule, markdownNodeSpecRule, markdownLeadingSlugRule]
        : [docsRelativeLinksRule]),
    ],
  };
}

// =============================================================================
// DEFAULT DIRECTORIES
// =============================================================================

/**
 * Get the default directories to validate.
 *
 * Returns absolute paths for spx/ and docs/ directories that exist
 * within the given product directory.
 *
 * @param productDir - Absolute path to the product directory
 * @param deps - Optional existence-check dependency defaulting to `node:fs` `existsSync`
 * @returns Array of absolute paths to existing default directories
 */
export function getDefaultDirectories(
  productDir: string,
  deps?: MarkdownDefaultDirectoriesDeps,
): string[] {
  const pathExists = deps?.existsSync ?? existsSync;
  return MARKDOWN_DEFAULT_DIRECTORY_NAMES
    .map((name) => join(productDir, name))
    .filter((dir) => pathExists(dir));
}

export function classifyMarkdownValidationTarget(
  path: string,
  deps: MarkdownValidationTargetDeps = defaultMarkdownValidationTargetDeps,
): MarkdownValidationTarget | undefined {
  return resolveMarkdownValidationTarget(path, deps).target;
}

export function resolveMarkdownValidationTarget(
  path: string,
  deps: MarkdownValidationTargetDeps = defaultMarkdownValidationTargetDeps,
): MarkdownValidationTargetResolution {
  if (isExistingDirectory(path, deps)) {
    return { target: { kind: MARKDOWN_VALIDATION_TARGET_KIND.DIRECTORY, path } };
  }
  if (hasMarkdownExtension(path) && isExistingFile(path, deps)) {
    return { target: { kind: MARKDOWN_VALIDATION_TARGET_KIND.FILE, path } };
  }
  return {
    skipped: {
      path,
      reason: MARKDOWN_VALIDATION_TARGET_DIAGNOSTICS.MISSING_OR_UNRELATED_SCOPE,
    },
  };
}

// =============================================================================
// EXCLUDE SUPPORT
// =============================================================================

function getExcludeGlobsForTarget(
  target: MarkdownValidationTarget,
  productDir: string | undefined,
  entries: readonly string[],
): string[] {
  if (productDir === undefined || entries.length === 0) return [];

  const directory = targetDirectory(target);
  const specTreeRoot = join(productDir, SPEC_TREE_CONFIG.ROOT_DIRECTORY);
  const targetPath = normalizePathPrefix(pathRelative(specTreeRoot, directory));
  return entries.flatMap((entry) => {
    const excludedPath = normalizePathPrefix(entry);
    if (targetPath === excludedPath) {
      return directMarkdownGlobs("");
    }
    if (!pathContainsValidationPath(targetPath, excludedPath)) {
      return [];
    }
    return directMarkdownGlobs(
      normalizePathPrefix(pathRelative(directory, join(specTreeRoot, excludedPath))),
    );
  });
}

function directMarkdownGlobs(directory: string): string[] {
  return [...MARKDOWN_FILE_EXTENSIONS].map((extension) =>
    directory.length === 0 ? `*${extension}` : `${directory}/*${extension}`
  );
}

// =============================================================================
// ERROR PARSING
// =============================================================================

/**
 * Pattern matching data URIs (data:image/..., data:text/..., etc.).
 * markdownlint-rule-relative-links does not handle data URIs natively
 * and reports them as broken relative links. Filter them out.
 */
const DATA_URI_PATTERN = /\bdata:/;

/**
 * Parse a line of markdownlint-cli2 default formatter output into a structured error.
 *
 * Filters out false positives from data URIs.
 *
 * @param line - A single line of error output
 * @returns Parsed MarkdownError, or null if the line is not a real error
 */
function parseErrorLine(line: string): MarkdownError | null {
  if (DATA_URI_PATTERN.test(line)) {
    return null;
  }
  const parsed = parseMarkdownlintErrorLine(line);
  if (parsed === null) return null;
  return {
    file: parsed.file,
    ...restoreFrontMatterLine({ line: Number.parseInt(parsed.line, 10), detail: parsed.detail }),
  };
}

function parseMarkdownlintErrorLine(line: string): {
  readonly file: string;
  readonly line: string;
  readonly detail: string;
} | null {
  for (
    let fileSeparator = line.indexOf(":");
    fileSeparator > 0;
    fileSeparator = line.indexOf(":", fileSeparator + 1)
  ) {
    const parsed = parseMarkdownlintErrorLineAtSeparator(line, fileSeparator);
    if (parsed !== null) return parsed;
  }
  return null;
}

function parseMarkdownlintErrorLineAtSeparator(
  line: string,
  fileSeparator: number,
): {
  readonly file: string;
  readonly line: string;
  readonly detail: string;
} | null {
  const lineStart = fileSeparator + 1;
  const lineEnd = scanDigits(line, lineStart);
  if (lineEnd === lineStart) return null;
  const detailStart = scanMarkdownlintColumnAndWhitespace(line, lineEnd);
  if (detailStart === null || detailStart >= line.length) return null;
  return {
    file: line.slice(0, fileSeparator),
    line: line.slice(lineStart, lineEnd),
    detail: line.slice(detailStart),
  };
}

function scanDigits(value: string, start: number): number {
  let index = start;
  while (index < value.length && isAsciiDigit(value[index] ?? "")) {
    index += 1;
  }
  return index;
}

function scanMarkdownlintColumnAndWhitespace(value: string, start: number): number | null {
  let index = start;
  if (value[index] === ":") {
    const columnStart = index + 1;
    index = scanDigits(value, columnStart);
    if (index === columnStart) return null;
  }
  if (!isAsciiWhitespace(value[index] ?? "")) return null;
  while (index < value.length && isAsciiWhitespace(value[index] ?? "")) {
    index += 1;
  }
  return index;
}

function isAsciiDigit(value: string): boolean {
  return value >= "0" && value <= "9";
}

function isAsciiWhitespace(value: string): boolean {
  return value === " " || value === "\t";
}

// =============================================================================
// VALIDATION FUNCTION
// =============================================================================

/**
 * Validate markdown files in the specified targets.
 *
 * Uses markdownlint-cli2's programmatic API with in-code configuration.
 * No config files are written to validated directories.
 *
 * @param options - Validation options including targets and product directory
 * @returns Validation result with success status and structured errors
 *
 * @example
 * ```typescript
 * const result = await validateMarkdown({
 *   targets: [{ kind: MARKDOWN_VALIDATION_TARGET_KIND.DIRECTORY, path: "/path/to/spx" }],
 *   productDir: "/path/to/product",
 * });
 * if (!result.success) {
 *   for (const error of result.errors) {
 *     console.error(`${error.file}:${error.line} ${error.detail}`);
 *   }
 * }
 * ```
 */
export async function validateMarkdown(
  options: ValidateMarkdownOptions,
  deps: MarkdownValidationDeps = defaultMarkdownValidationDeps,
): Promise<MarkdownValidationResult> {
  const {
    targets,
    productDir,
    applyNodeStatusExcludes = true,
    validationPathExcludes = [],
  } = options;
  const errors: MarkdownError[] = [];
  const specTreeExcludeEntries = applyNodeStatusExcludes ? getExcludeEntries(productDir, deps.files) : [];
  const specTreeCache: SpecTreeTargetCache = {};

  for (const target of targets) {
    const targetErrors = await validateMarkdownTarget(
      target,
      productDir,
      specTreeExcludeEntries,
      validationPathExcludes,
      deps,
      specTreeCache,
    );
    errors.push(...targetErrors);
  }

  return {
    success: errors.length === 0,
    errors,
  };
}

interface SpecTreeTargetCache {
  trackedPaths?: Promise<readonly string[] | undefined>;
  selection?: Promise<SpecTreeGrammarSelection | Error>;
  nodeSpecs?: Promise<readonly NodeSpecIdentity[] | Error>;
}

async function validateMarkdownTarget(
  target: MarkdownValidationTarget,
  productDir: string | undefined,
  specTreeExcludeEntries: readonly string[],
  validationPathExcludes: readonly string[],
  deps: MarkdownValidationDeps,
  cache: SpecTreeTargetCache,
): Promise<MarkdownError[]> {
  const directory = targetDirectory(target);
  const dirName = markdownlintConfigDirectoryName(directory, productDir);
  const config = buildMarkdownlintConfig(
    dirName,
    deps.relativeLinksRule === undefined ? undefined : { relativeLinksRule: deps.relativeLinksRule },
  );
  const ignoreGlobs = [
    ...getExcludeGlobsForTarget(target, productDir, specTreeExcludeEntries),
    ...validationPathExcludeGlobsForTarget(target, productDir, validationPathExcludes, deps.targetDeps),
  ];
  const isSpecTree = dirName === SPEC_TREE_CONFIG.ROOT_DIRECTORY && productDir !== undefined;
  const trackedPaths = isSpecTree
    ? await (cache.trackedPaths ??= readSpecTreeTrackedPaths(productDir, deps))
    : undefined;
  const grammarSelection = isSpecTree
    ? await (cache.selection ??= readSpecTreeGrammarSelection(productDir, deps.files))
    : undefined;
  if (grammarSelection instanceof Error) {
    return [{ file: directory, line: 1, detail: grammarSelection.message }];
  }
  const nodeSpecs = grammarSelection !== undefined && productDir !== undefined
    ? await (cache.nodeSpecs ??= readNodeSpecs(productDir, grammarSelection, deps.files))
    : undefined;
  if (nodeSpecs instanceof Error) {
    return [{ file: directory, line: 1, detail: nodeSpecs.message }];
  }
  return validateTarget(target, config, deps, {
    productDir,
    ignoreGlobs,
    trackedPaths,
    grammarSelection,
    nodeSpecs,
  });
}

/** The grammar selection of the product's methodology declaration, or the error that keeps the declaration from selecting one. */
async function readSpecTreeGrammarSelection(
  productDir: string,
  files?: FileTree,
): Promise<SpecTreeGrammarSelection | Error> {
  try {
    return await resolveSpecTreeGrammarSelection(
      productDir,
      files === undefined ? undefined : (dir) => resolveMethodologyConfig(dir, files),
    );
  } catch (error) {
    return new Error(toMessage(error));
  }
}

/**
 * The tracked product-relative paths under the spec-tree root, or `undefined`
 * when the product root is not a git repository.
 */
async function readSpecTreeTrackedPaths(
  productDir: string,
  deps: MarkdownValidationDeps,
): Promise<readonly string[] | undefined> {
  const trackedPaths = await deps.listTrackedPaths(productDir);
  if (trackedPaths === undefined) return undefined;
  const specTreePrefix = `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}${TRACKED_PATH_DIRECTORY_SEPARATOR}`;
  return [...trackedPaths].filter((path) => path.startsWith(specTreePrefix));
}

/** The node-spec identities of the tree, or the error that keeps the tree from being read. */
async function readNodeSpecs(
  productDir: string,
  selection: SpecTreeGrammarSelection,
  files?: FileTree,
): Promise<readonly NodeSpecIdentity[] | Error> {
  try {
    return await readNodeSpecIdentities(productDir, selection, files);
  } catch (error) {
    return new Error(toMessage(error));
  }
}

function getExcludeEntries(productDir: string | undefined, files?: FileTree): readonly string[] {
  if (productDir === undefined) return [];
  return createNodeStatusExcludeReader(productDir, files).entries();
}

/**
 * Validate a single target using markdownlint-cli2's programmatic API.
 *
 * @param target - Absolute path target to validate
 * @param config - Markdownlint configuration object
 * @param scope - Product directory for resolving product-absolute links, ignore globs, and the
 *   tracked spec-tree paths the link-shape rule requires link targets to resolve to
 * @returns Array of structured errors found in the directory
 */
async function validateTarget(
  target: MarkdownValidationTarget,
  config: ReturnType<typeof buildMarkdownlintConfig>,
  deps: MarkdownValidationDeps,
  scope: MarkdownTargetScope,
): Promise<MarkdownError[]> {
  const { productDir, ignoreGlobs, trackedPaths, grammarSelection, nodeSpecs } = scope;
  const errors: MarkdownError[] = [];
  const directory = targetDirectory(target);
  const argv = target.kind === MARKDOWN_VALIDATION_TARGET_KIND.FILE
    ? [basename(target.path)]
    : [MARKDOWN_DIRECTORY_GLOB];

  const { customRules, ...markdownlintConfig } = config;

  const linkRuleConfig = (rule: MarkdownlintRule): true | Record<string, unknown> => {
    if (!productDir) return true;
    const rootConfig = { [MARKDOWN_LINK_SHAPE_RULE_CONFIG.ROOT_PATH]: productDir };
    if (rule === markdownNodeSpecRule) {
      return {
        ...rootConfig,
        ...(nodeSpecs === undefined ? {} : { [MARKDOWN_NODE_SPEC_RULE_CONFIG.NODE_SPECS]: nodeSpecs }),
      };
    }
    if (rule === markdownLeadingSlugRule) {
      return {
        ...rootConfig,
        ...(nodeSpecs === undefined ? {} : { [MARKDOWN_LEADING_SLUG_RULE_CONFIG.NODE_SPECS]: nodeSpecs }),
        [MARKDOWN_LEADING_SLUG_RULE_CONFIG.SELECTS_FOUR_ZERO]: grammarSelection !== undefined
          && selectsFourZeroGrammar(grammarSelection),
      };
    }
    if (!rule.names.includes(MARKDOWN_LINK_SHAPE_RULE_NAME)) return rootConfig;
    return {
      ...rootConfig,
      ...(trackedPaths === undefined ? {} : { [MARKDOWN_LINK_SHAPE_RULE_CONFIG.TRACKED_PATHS]: trackedPaths }),
      ...(grammarSelection === undefined
        ? {}
        : { [MARKDOWN_LINK_SHAPE_RULE_CONFIG.GRAMMAR_SELECTION]: grammarSelection }),
    };
  };
  const optionsOverride: Record<string, unknown> = {
    config: {
      ...markdownlintConfig,
      ...Object.fromEntries(customRules.flatMap((rule) => rule.names.map((name) => [name, linkRuleConfig(rule)]))),
    },
    customRules,
    noProgress: true,
    noBanner: true,
    ...(ignoreGlobs.length > 0 ? { ignores: [...ignoreGlobs] } : {}),
  };

  await deps.runMarkdownlint({
    directory,
    argv,
    optionsOverride,
    noImport: true,
    logMessage: () => {},
    logError: (message: string) => {
      const parsed = parseErrorLine(message);
      if (parsed) {
        errors.push({
          ...parsed,
          file: join(directory, parsed.file),
        });
      }
    },
  });

  return errors;
}

function targetDirectory(target: MarkdownValidationTarget): string {
  return target.kind === MARKDOWN_VALIDATION_TARGET_KIND.FILE ? dirname(target.path) : target.path;
}

function validationPathExcludeGlobsForTarget(
  target: MarkdownValidationTarget,
  productDir: string | undefined,
  excludes: readonly string[],
  targetDeps: MarkdownValidationTargetDeps = defaultMarkdownValidationTargetDeps,
): string[] {
  if (
    productDir === undefined
    || excludes.length === 0
    || target.kind === MARKDOWN_VALIDATION_TARGET_KIND.FILE
  ) return [];

  const directory = targetDirectory(target);
  const targetPath = normalizePathPrefix(pathRelative(productDir, directory));
  return excludes.flatMap((exclude) => {
    const excludedPath = normalizePathPrefix(exclude);
    if (targetPath === excludedPath) {
      return [];
    }
    if (!pathContainsValidationPath(targetPath, excludedPath)) {
      return [];
    }
    const relativeExclude = normalizePathPrefix(pathRelative(directory, join(productDir, excludedPath)));
    if (relativeExclude.length === 0) {
      return [MARKDOWN_DIRECTORY_GLOB];
    }
    const absoluteExclude = join(productDir, excludedPath);
    return [
      isExistingFile(absoluteExclude, targetDeps) ? relativeExclude : `${relativeExclude}/**`,
    ];
  });
}

function pathContainsValidationPath(prefix: string, path: string): boolean {
  if (prefix.length === 0) return true;
  return path === prefix || path.startsWith(`${prefix}/`);
}

function hasMarkdownExtension(path: string): boolean {
  const lastDot = path.lastIndexOf(".");
  if (lastDot < 0) return false;
  return MARKDOWN_FILE_EXTENSIONS.has(path.slice(lastDot).toLowerCase());
}

function isExistingDirectory(path: string, deps: MarkdownValidationTargetDeps): boolean {
  try {
    return deps.statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isExistingFile(path: string, deps: MarkdownValidationTargetDeps): boolean {
  try {
    return deps.statSync(path).isFile();
  } catch {
    return false;
  }
}

function markdownlintConfigDirectoryName(directory: string, productDir: string | undefined): string {
  if (productDir !== undefined) {
    const [rootSegment] = pathRelative(productDir, directory).split(/[\\/]/);
    if (DIRECTORY_SPECIFIC_CONFIG_NAMES.includes(rootSegment)) {
      return rootSegment;
    }
  }
  return basename(directory);
}
