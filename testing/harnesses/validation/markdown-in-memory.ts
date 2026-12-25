/**
 * Pure in-memory Level 1 harness for markdown validation: runs `markdownlint-cli2`
 * over `nonFileContents` with an in-memory `FileTree` and an injected in-memory
 * relative-links rule, without touching the real file system or spawning git.
 *
 * @module testing/harnesses/validation/markdown-in-memory
 */

import { dirname, join, posix, relative, resolve } from "node:path";

// @ts-expect-error markdownlint-cli2 has no TypeScript type declarations
import { main as markdownlintMain } from "markdownlint-cli2";

import type { MarkdownCommandDeps } from "@/commands/validation/markdown";
import { CONFIG_FILE_DEFINITIONS, CONFIG_FILE_FORMAT } from "@/config/index";
import { METHODOLOGY_CONFIG_FIELDS, METHODOLOGY_SECTION } from "@/config/methodology";
import { NODE_STATUS_EXCLUDE_LINE_GRAMMAR } from "@/lib/node-status/exclude";
import {
  SPEC_TREE_CONFIG,
  SPEC_TREE_GRAMMAR,
  SPEC_TREE_METHODOLOGY_LINE,
  type SpecTreeMethodologyLine,
} from "@/lib/spec-tree";
import { ERROR_CODE_NOT_FOUND } from "@/lib/state-store";
import {
  MARKDOWN_DEFAULT_DIRECTORY_NAMES,
  MARKDOWN_DIRECTORY_GLOB,
  MARKDOWN_PRIMARY_FILE_EXTENSION,
  type MarkdownDefaultDirectoriesDeps,
  type MarkdownlintRunOptions,
  type MarkdownValidationDeps,
  type MarkdownValidationTargetDeps,
} from "@/validation/steps/markdown";
import {
  MARKDOWN_LINK_SHAPE_RULE_CONFIG,
  type MarkdownlintCustomRule,
} from "@/validation/steps/markdown-link-shape-rule";
import type { MarkdownLinkShapeCase } from "@testing/generators/validation/markdown";
import { createInMemoryFileTree, type InMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

const IN_MEMORY_PRODUCT_DIR = "/in-memory-mdlint-project";
const UNRELATED_TRACKED_FILE_NAME = "tracked.txt";
const [, DOCS_DIRECTORY_NAME] = MARKDOWN_DEFAULT_DIRECTORY_NAMES;
const IN_MEMORY_RELATIVE_LINKS_RULE_NAME = "relative-links";
const EXTERNAL_URL_PATTERN = /^[a-z][a-z0-9+.-]*:/iu;
const ATX_HEADING_PATTERN = /^#{1,6}\s+(.+?)\s*#*$/u;
const NON_SLUG_CHARS_PATTERN = /[^\p{L}\p{N}\s-]/gu;

export interface InMemoryMarkdownProject {
  readonly productDir: string;
  readonly spxDir: string;
  readonly docsDir: string;
  readonly files: InMemoryFileTree;
  readonly validationDeps: MarkdownValidationDeps;
  readonly commandDeps: MarkdownCommandDeps;
  readonly defaultDirectoriesDeps: MarkdownDefaultDirectoriesDeps;
  readonly write: (relativePath: string, content: string | Uint8Array) => Promise<string>;
  readonly writeLinkCase: (linkCase: MarkdownLinkShapeCase) => Promise<string>;
  readonly writeNodeStatusExclude: (nodeDirectories: readonly string[]) => Promise<string>;
  readonly track: (relativePaths: readonly string[]) => Promise<void>;
  readonly trackUnrelatedFile: () => Promise<void>;
  readonly listEntries: (directory: string) => ReadonlySet<string>;
}

function headingSlugs(markdownText: string): ReadonlySet<string> {
  const slugs = new Set<string>();
  const counts = new Map<string, number>();
  let inFence = false;
  for (const rawLine of markdownText.split(/\r?\n/u)) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = ATX_HEADING_PATTERN.exec(trimmed);
    if (!match) continue;
    const base = match[1]
      .trim()
      .toLowerCase()
      .replace(NON_SLUG_CHARS_PATTERN, "")
      .replace(/\s+/gu, "-");
    const count = counts.get(base) ?? 0;
    counts.set(base, count + 1);
    slugs.add(count === 0 ? base : `${base}-${count}`);
  }
  return slugs;
}

interface MarkdownItLinkChild {
  readonly type: string;
  readonly lineNumber?: number;
  readonly attrs?: ReadonlyArray<readonly [string, string]> | null;
}

function readLinkHref(child: MarkdownItLinkChild): string | undefined {
  const attrName = child.type === "link_open" ? "href" : child.type === "image" ? "src" : undefined;
  if (attrName === undefined || !child.attrs) return undefined;
  const rawHref = child.attrs.find(([name]) => name === attrName)?.[1];
  if (rawHref === undefined || rawHref.length === 0 || EXTERNAL_URL_PATTERN.test(rawHref)) return undefined;
  return rawHref;
}

function resolveInMemoryLinkTarget(filePath: string, rawPath: string, rootPath: string | undefined): string {
  if (rawPath.length === 0) return posix.normalize(filePath);
  if (rawPath.startsWith("/")) {
    return rootPath === undefined ? posix.normalize(rawPath) : posix.normalize(join(rootPath, rawPath.slice(1)));
  }
  return posix.normalize(resolve(dirname(filePath), rawPath));
}

function checkInMemoryRelativeLink(
  filePath: string,
  rawHref: string,
  rootPath: string | undefined,
  storedFiles: ReadonlyMap<string, string>,
): string | undefined {
  const hashIndex = rawHref.indexOf("#");
  const rawPath = hashIndex >= 0 ? rawHref.slice(0, hashIndex) : rawHref;
  const rawFragment = hashIndex >= 0 ? rawHref.slice(hashIndex + 1) : undefined;
  const targetPath = resolveInMemoryLinkTarget(filePath, rawPath, rootPath);
  const targetContent = storedFiles.get(targetPath);
  if (targetContent === undefined) return `${rawHref} does not exist`;
  if (
    rawFragment !== undefined && rawFragment.length > 0 && !headingSlugs(targetContent).has(rawFragment.toLowerCase())
  ) {
    return `${rawHref} heading #${rawFragment} does not exist`;
  }
  return undefined;
}

function createInMemoryRelativeLinksRule(
  storedFiles: ReadonlyMap<string, string>,
): MarkdownlintCustomRule {
  return {
    names: [IN_MEMORY_RELATIVE_LINKS_RULE_NAME],
    description: "Relative links should resolve in the in-memory file tree",
    tags: ["links"],
    parser: "markdownit",
    function: (params, onError) => {
      const configuredRoot = params.config[MARKDOWN_LINK_SHAPE_RULE_CONFIG.ROOT_PATH];
      const rootPath = typeof configuredRoot === "string" ? configuredRoot : undefined;
      for (const token of params.parsers.markdownit.tokens) {
        if (token.type !== "inline" || !token.children) continue;
        for (const child of token.children) {
          const rawHref = readLinkHref(child);
          if (rawHref === undefined) continue;
          const detail = checkInMemoryRelativeLink(params.name, rawHref, rootPath, storedFiles);
          if (detail !== undefined) onError({ lineNumber: child.lineNumber, detail });
        }
      }
    },
  };
}

function matchesIgnoreGlob(relPath: string, glob: string): boolean {
  if (glob === relPath) return true;
  if (glob.endsWith("/**")) {
    const prefix = glob.slice(0, -3);
    return relPath === prefix || relPath.startsWith(`${prefix}/`);
  }
  if (glob.startsWith("*")) {
    const ext = glob.slice(1);
    return !relPath.includes("/") && relPath.endsWith(ext);
  }
  const starIndex = glob.lastIndexOf("/*");
  if (starIndex >= 0) {
    const dirPrefix = glob.slice(0, starIndex);
    const ext = glob.slice(starIndex + 2);
    if (!relPath.startsWith(`${dirPrefix}/`)) return false;
    const remainder = relPath.slice(dirPrefix.length + 1);
    return !remainder.includes("/") && remainder.endsWith(ext);
  }
  return false;
}

function collectNonFileContents(
  storedFiles: ReadonlyMap<string, string>,
  directory: string,
  argv: readonly string[],
  ignores: readonly string[],
): Record<string, string> {
  const prefix = directory.endsWith("/") ? directory : `${directory}/`;
  const nonFileContents: Record<string, string> = {};
  const isIgnored = (filePath: string): boolean => {
    const relPath = filePath.slice(prefix.length);
    return ignores.some((glob) => matchesIgnoreGlob(relPath, glob));
  };

  if (argv.includes(MARKDOWN_DIRECTORY_GLOB)) {
    for (const [filePath, content] of storedFiles) {
      if (filePath.startsWith(prefix) && filePath.endsWith(MARKDOWN_PRIMARY_FILE_EXTENSION) && !isIgnored(filePath)) {
        nonFileContents[filePath] = content;
      }
    }
    return nonFileContents;
  }

  for (const arg of argv) {
    const candidate = posix.normalize(join(directory, arg));
    const content = storedFiles.get(candidate);
    if (content !== undefined && !isIgnored(candidate)) {
      nonFileContents[candidate] = content;
    }
  }
  return nonFileContents;
}

function createInMemoryMarkdownlintRunner(
  storedFiles: ReadonlyMap<string, string>,
): (options: MarkdownlintRunOptions) => Promise<void> {
  const notFound = (path: string) =>
    Object.assign(new Error(`${ERROR_CODE_NOT_FOUND}: ${path}`), { code: ERROR_CODE_NOT_FOUND });
  const inMemoryFs = {
    promises: {
      access: (path: string) => Promise.reject(notFound(path)),
      readFile: async (path: string) => {
        const content = storedFiles.get(posix.normalize(path));
        if (content === undefined) throw notFound(path);
        return content;
      },
      writeFile: async () => {},
    },
  };

  return async (options) => {
    const directory = posix.normalize(options.directory);
    const ignores = Array.isArray(options.optionsOverride.ignores)
      ? (options.optionsOverride.ignores as string[])
      : [];
    const nonFileContents = collectNonFileContents(storedFiles, directory, options.argv, ignores);

    await markdownlintMain({
      directory,
      argv: [],
      noGlobs: true,
      noImport: options.noImport,
      optionsOverride: options.optionsOverride,
      nonFileContents,
      fs: inMemoryFs,
      logMessage: options.logMessage,
      logError: options.logError,
    });
  };
}

/**
 * Builds `MarkdownCommandDeps` backed by an existing in-memory file tree and path index.
 */
export function createInMemoryMarkdownCommandDeps(
  files: InMemoryFileTree,
  storedFiles: ReadonlyMap<string, string>,
  storedDirs: ReadonlySet<string>,
): MarkdownCommandDeps {
  const defaultDirectoriesDeps: MarkdownDefaultDirectoriesDeps = {
    existsSync: (path) => storedDirs.has(posix.normalize(path)) || storedFiles.has(posix.normalize(path)),
  };
  const targetDeps: MarkdownValidationTargetDeps = {
    statSync: ((path: string) => {
      const normalized = posix.normalize(path);
      if (storedDirs.has(normalized)) {
        return { isDirectory: () => true, isFile: () => false };
      }
      if (storedFiles.has(normalized)) {
        return { isDirectory: () => false, isFile: () => true };
      }
      throw Object.assign(new Error(`${ERROR_CODE_NOT_FOUND}: ${path}`), { code: ERROR_CODE_NOT_FOUND });
    }) as MarkdownValidationTargetDeps["statSync"],
  };
  const validationDeps: MarkdownValidationDeps = {
    runMarkdownlint: createInMemoryMarkdownlintRunner(storedFiles),
    listTrackedPaths: async () => undefined,
    files,
    relativeLinksRule: createInMemoryRelativeLinksRule(storedFiles),
    targetDeps,
  };
  return {
    files,
    validationDeps,
    targetDeps,
    defaultDirectoriesDeps,
  };
}

/**
 * Runs the callback against an in-memory product directory with no pre-created `spx/` or `docs/`
 * directory. Writing inside `spx/` declares the requested methodology line in memory, matching
 * `withMarkdownTempProject` without touching the real filesystem or spawning git.
 */
export async function withInMemoryMarkdownProject<T>(
  callback: (project: InMemoryMarkdownProject) => Promise<T>,
  methodologyLine: SpecTreeMethodologyLine = SPEC_TREE_METHODOLOGY_LINE.THREE_TWO,
  migratingFrom?: SpecTreeMethodologyLine,
): Promise<T> {
  const productDir = IN_MEMORY_PRODUCT_DIR;
  const spxDir = join(productDir, SPEC_TREE_CONFIG.ROOT_DIRECTORY);
  const docsDir = join(productDir, DOCS_DIRECTORY_NAME);
  const files = createInMemoryFileTree();
  files.writeDirectory(productDir);

  const storedFiles = new Map<string, string>();
  const storedDirs = new Set<string>([productDir]);
  let trackedPaths: Set<string> | undefined;
  let declaredMethodology = false;

  const recordParents = (filePath: string): void => {
    for (
      let parent = posix.dirname(filePath);
      parent !== "/" && !storedDirs.has(parent);
      parent = posix.dirname(parent)
    ) {
      storedDirs.add(parent);
    }
  };

  const writeRaw = async (absolutePath: string, content: string): Promise<void> => {
    const normalized = posix.normalize(absolutePath);
    await files.writeText(normalized, content);
    storedFiles.set(normalized, content);
    recordParents(normalized);
  };

  const ensureMethodologyDeclared = async (): Promise<void> => {
    if (declaredMethodology || !storedDirs.has(spxDir)) return;
    declaredMethodology = true;
    const configPath = join(productDir, CONFIG_FILE_DEFINITIONS[CONFIG_FILE_FORMAT.JSON].filename);
    await writeRaw(
      configPath,
      JSON.stringify({
        [METHODOLOGY_SECTION]: {
          [METHODOLOGY_CONFIG_FIELDS.VERSION]: methodologyLine,
          ...(migratingFrom === undefined ? {} : { [METHODOLOGY_CONFIG_FIELDS.MIGRATING_FROM]: migratingFrom }),
        },
      }),
    );
  };

  const write = async (relativePath: string, content: string | Uint8Array): Promise<string> => {
    const absolutePath = posix.normalize(join(productDir, relativePath));
    const text = typeof content === "string" ? content : Buffer.from(content).toString("utf8");
    await writeRaw(absolutePath, text);
    await ensureMethodologyDeclared();
    return absolutePath;
  };

  const track = async (relativePaths: readonly string[]): Promise<void> => {
    trackedPaths ??= new Set();
    for (const rel of relativePaths) {
      trackedPaths.add(rel.replaceAll("\\", "/"));
    }
  };

  const trackUnrelatedFile = async (): Promise<void> => {
    const unrelatedFile = join(SPEC_TREE_CONFIG.ROOT_DIRECTORY, UNRELATED_TRACKED_FILE_NAME);
    await write(unrelatedFile, "");
    await track([unrelatedFile]);
  };

  const writeLinkCase = async (
    { link, supportingFiles, trackedPaths: caseTracked }: MarkdownLinkShapeCase,
  ): Promise<string> => {
    for (const supportingFile of supportingFiles) await write(supportingFile.path, supportingFile.content);
    const citingFile = await write(link.citingFile, link.content);
    if (caseTracked !== undefined) await track(caseTracked);
    return citingFile;
  };

  const writeNodeStatusExclude = (nodeDirectories: readonly string[]): Promise<string> =>
    write(
      join(SPEC_TREE_CONFIG.ROOT_DIRECTORY, SPEC_TREE_GRAMMAR.EXCLUSION_REGISTRY_FILENAME),
      nodeDirectories
        .map((nodeDirectory) => `${nodeDirectory}${NODE_STATUS_EXCLUDE_LINE_GRAMMAR.ENTRY_SEPARATOR}`)
        .join(""),
    );

  const defaultDirectoriesDeps: MarkdownDefaultDirectoriesDeps = {
    existsSync: (path) => storedDirs.has(posix.normalize(path)) || storedFiles.has(posix.normalize(path)),
  };

  const targetDeps: MarkdownValidationTargetDeps = {
    statSync: ((path: string) => {
      const normalized = posix.normalize(path);
      if (storedDirs.has(normalized)) {
        return { isDirectory: () => true, isFile: () => false };
      }
      if (storedFiles.has(normalized)) {
        return { isDirectory: () => false, isFile: () => true };
      }
      throw Object.assign(new Error(`${ERROR_CODE_NOT_FOUND}: ${path}`), { code: ERROR_CODE_NOT_FOUND });
    }) as MarkdownValidationTargetDeps["statSync"],
  };

  const validationDeps: MarkdownValidationDeps = {
    runMarkdownlint: createInMemoryMarkdownlintRunner(storedFiles),
    listTrackedPaths: async () => trackedPaths,
    files,
    relativeLinksRule: createInMemoryRelativeLinksRule(storedFiles),
    targetDeps,
  };

  const commandDeps: MarkdownCommandDeps = {
    files,
    validationDeps,
    targetDeps,
    defaultDirectoriesDeps,
  };

  const listEntries = (directory: string): ReadonlySet<string> => {
    const normalized = posix.normalize(directory);
    const prefix = normalized.endsWith("/") ? normalized : `${normalized}/`;
    const entries = new Set<string>();
    for (const dir of storedDirs) {
      if (dir.startsWith(prefix)) entries.add(relative(normalized, dir));
    }
    for (const file of storedFiles.keys()) {
      if (file.startsWith(prefix)) entries.add(relative(normalized, file));
    }
    return entries;
  };

  return callback({
    productDir,
    spxDir,
    docsDir,
    files,
    validationDeps,
    commandDeps,
    defaultDirectoriesDeps,
    write,
    writeLinkCase,
    writeNodeStatusExclude,
    track,
    trackUnrelatedFile,
    listEntries,
  });
}
