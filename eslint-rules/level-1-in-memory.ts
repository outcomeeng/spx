import type { Rule } from "eslint";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { SPX_RULE_PREFIX } from "./import-source";

export const LEVEL_1_IN_MEMORY_RULE_NAME = "level-1-in-memory";
export const LEVEL_1_IN_MEMORY_RULE_ID = `${SPX_RULE_PREFIX}${LEVEL_1_IN_MEMORY_RULE_NAME}` as const;
export const LEVEL_1_OUTSIDE_MEMORY_MESSAGE_ID = "level1OutsideMemory";

/** The boundary a level-1 test reaches outside memory through one import. */
export const LEVEL_1_BOUNDARY = {
  FILE_SYSTEM: "the file system",
  SUBPROCESS: "a subprocess",
  GIT_RUNNER: "a git runner that starts a process",
  BUILT_CLI: "the built CLI",
} as const;

export type Level1Boundary = (typeof LEVEL_1_BOUNDARY)[keyof typeof LEVEL_1_BOUNDARY];

/** The modules a level-1 test never imports for their values. */
export const LEVEL_1_FORBIDDEN_MODULE = {
  FS: "fs",
  FS_PROMISES: "fs/promises",
  NODE_FS: "node:fs",
  NODE_FS_PROMISES: "node:fs/promises",
  CHILD_PROCESS: "child_process",
  NODE_CHILD_PROCESS: "node:child_process",
  EXECA: "execa",
} as const;

/** The named exports a level-1 test never imports, whatever module exports them. */
export const LEVEL_1_FORBIDDEN_BINDING = {
  GIT_RUNNER: "defaultGitDependencies",
  BUILT_CLI_PATH: "CLI_PATH",
} as const;

/** Modules whose every value import reaches a boundary outside memory. */
export const LEVEL_1_FORBIDDEN_MODULES: ReadonlyMap<string, Level1Boundary> = new Map([
  [LEVEL_1_FORBIDDEN_MODULE.FS, LEVEL_1_BOUNDARY.FILE_SYSTEM],
  [LEVEL_1_FORBIDDEN_MODULE.FS_PROMISES, LEVEL_1_BOUNDARY.FILE_SYSTEM],
  [LEVEL_1_FORBIDDEN_MODULE.NODE_FS, LEVEL_1_BOUNDARY.FILE_SYSTEM],
  [LEVEL_1_FORBIDDEN_MODULE.NODE_FS_PROMISES, LEVEL_1_BOUNDARY.FILE_SYSTEM],
  [LEVEL_1_FORBIDDEN_MODULE.CHILD_PROCESS, LEVEL_1_BOUNDARY.SUBPROCESS],
  [LEVEL_1_FORBIDDEN_MODULE.NODE_CHILD_PROCESS, LEVEL_1_BOUNDARY.SUBPROCESS],
  [LEVEL_1_FORBIDDEN_MODULE.EXECA, LEVEL_1_BOUNDARY.SUBPROCESS],
]);

/** Named exports whose import reaches a boundary outside memory, whatever module exports them. */
export const LEVEL_1_FORBIDDEN_BINDINGS: ReadonlyMap<string, Level1Boundary> = new Map([
  [LEVEL_1_FORBIDDEN_BINDING.GIT_RUNNER, LEVEL_1_BOUNDARY.GIT_RUNNER],
  [LEVEL_1_FORBIDDEN_BINDING.BUILT_CLI_PATH, LEVEL_1_BOUNDARY.BUILT_CLI],
]);

/** The alias under which test files import modules under `testing/`. */
export const TESTING_IMPORT_ALIAS = "@testing/";
const TESTING_DIRECTORY = "testing";
const MODULE_EXTENSIONS = [".ts", ".tsx", "/index.ts"] as const;
const LEVEL_1_TEST_FILE = /\.l1\.test\.tsx?$/;
const RELATIVE_IMPORT_PREFIX = ".";

/** Reads the source text of one module by absolute path, or `undefined` when no such file exists. */
export type Level1ModuleReader = (absolutePath: string) => string | undefined;

/** One import statement of a module: its source and the value bindings it names. */
export type Level1Import = {
  readonly source: string;
  readonly bindings: readonly string[];
  /** True when the statement imports or re-exports the whole module for its values, or runs it for effect. */
  readonly wholeModule: boolean;
};

/** One reach outside memory, with the chain of `testing/` modules that leads to it. */
export type Level1Reach = {
  readonly boundary: Level1Boundary;
  readonly via: readonly string[];
  readonly source: string;
};

const IMPORT_STATEMENT =
  /(?:^|[\n;])\s*(import|export)\s+(type\s+)?([^;=()]*?)\s*from\s*["']([^"']+)["']|(?:^|[\n;])\s*import\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
const NAMED_CLAUSE = /\{([\s\S]*)\}/;
const TYPE_MODIFIER = /^type\s+/;
const ALIAS_SEPARATOR = /\s+as\s+/;

/** The value imports a module's source text declares, type-only imports left out. */
export function readLevel1Imports(sourceText: string): readonly Level1Import[] {
  const imports: Level1Import[] = [];
  for (const match of sourceText.matchAll(IMPORT_STATEMENT)) {
    const [, keyword, typeOnly, clause, fromSource, sideEffectSource, dynamicSource] = match;
    if (sideEffectSource !== undefined) {
      imports.push({ source: sideEffectSource, bindings: [], wholeModule: true });
      continue;
    }
    if (dynamicSource !== undefined) {
      imports.push({ source: dynamicSource, bindings: [], wholeModule: true });
      continue;
    }
    if (fromSource === undefined || typeOnly !== undefined || keyword === undefined) continue;
    imports.push(readClause(fromSource, clause ?? ""));
  }
  return imports;
}

function readClause(source: string, clause: string): Level1Import {
  const named = NAMED_CLAUSE.exec(clause);
  const outside = named === null ? clause : clause.replace(named[0], "");
  const bindings = named === null
    ? []
    : named[1]!.split(",").map((part) => part.trim()).filter((part) => part !== "" && !TYPE_MODIFIER.test(part))
      .map((part) => part.split(ALIAS_SEPARATOR)[0]!.trim());
  const wholeModule = outside.replaceAll(",", "").trim() !== "";
  return { source, bindings, wholeModule: wholeModule || (named !== null && bindings.length > 0) };
}

/** The boundary one import reaches by itself, or `undefined` when it reaches none. */
export function level1ImportBoundary(entry: Level1Import): Level1Boundary | undefined {
  const moduleBoundary = LEVEL_1_FORBIDDEN_MODULES.get(entry.source);
  if (moduleBoundary !== undefined && entry.wholeModule) return moduleBoundary;
  for (const binding of entry.bindings) {
    const bindingBoundary = LEVEL_1_FORBIDDEN_BINDINGS.get(binding);
    if (bindingBoundary !== undefined) return bindingBoundary;
  }
  return undefined;
}

/** True when a file name carries level `l1`. */
export function isLevel1TestFile(filename: string): boolean {
  return LEVEL_1_TEST_FILE.test(filename);
}

/** The absolute path of the `testing/` module an import names from `importerPath`, or `undefined` when it names none. */
export function resolveTestingModule(
  source: string,
  importerPath: string,
  productDir: string,
  readModule: Level1ModuleReader,
): { readonly path: string; readonly text: string } | undefined {
  const testingRoot = join(productDir, TESTING_DIRECTORY);
  let base: string;
  if (source.startsWith(TESTING_IMPORT_ALIAS)) {
    base = join(testingRoot, source.slice(TESTING_IMPORT_ALIAS.length));
  } else if (source.startsWith(RELATIVE_IMPORT_PREFIX)) {
    base = resolve(dirname(importerPath), source);
    if (!base.startsWith(`${testingRoot}/`)) return undefined;
  } else {
    return undefined;
  }
  for (const extension of MODULE_EXTENSIONS) {
    const path = `${base}${extension}`;
    const text = readModule(path);
    if (text !== undefined) return { path, text };
  }
  return undefined;
}

/**
 * The first reach outside memory of one import of a level-1 test file: the import itself, or a
 * value import of a `testing/` module it imports transitively.
 */
export function findLevel1Reach(
  entry: Level1Import,
  importerPath: string,
  productDir: string,
  readModule: Level1ModuleReader,
): Level1Reach | undefined {
  const direct = level1ImportBoundary(entry);
  if (direct !== undefined) return { boundary: direct, via: [], source: entry.source };
  const visited = new Set<string>();
  const walk = (current: Level1Import, importer: string, via: readonly string[]): Level1Reach | undefined => {
    const resolved = resolveTestingModule(current.source, importer, productDir, readModule);
    if (resolved === undefined || visited.has(resolved.path)) return undefined;
    visited.add(resolved.path);
    const chain = [...via, resolved.path];
    for (const inner of readLevel1Imports(resolved.text)) {
      const boundary = level1ImportBoundary(inner);
      if (boundary !== undefined) return { boundary, via: chain, source: inner.source };
      const deeper = walk(inner, resolved.path, chain);
      if (deeper !== undefined) return deeper;
    }
    return undefined;
  };
  return walk(entry, importerPath, []);
}

/** Where the rule resolves `testing/` from; the lint run's working directory when absent. */
export type Level1InMemoryRuleOptions = {
  readonly productDir?: string;
};

/** The lint rule over a module reader, so a test can serve the `testing/` modules from memory. */
export function createLevel1InMemoryRule(
  readModule: Level1ModuleReader,
  options: Level1InMemoryRuleOptions = {},
): Rule.RuleModule {
  return {
    meta: {
      type: "problem",
      docs: {
        description:
          "Forbid a level-1 test file from reaching the file system, a subprocess, git or the built CLI, directly or through testing/",
      },
      messages: {
        [LEVEL_1_OUTSIDE_MEMORY_MESSAGE_ID]:
          "A level-1 test reaches {{boundary}} through `{{source}}`{{via}}. Run it against an injected in-memory collaborator, or move it to the Node's level-2 file.",
      },
    },
    create(context: Rule.RuleContext): Rule.RuleListener {
      const filename = context.filename;
      if (!isLevel1TestFile(filename)) return {};
      const productDir = options.productDir ?? context.cwd;
      return {
        Program() {
          for (const entry of readLevel1Imports(context.sourceCode.text)) {
            const reach = findLevel1Reach(entry, filename, productDir, readModule);
            if (reach === undefined) continue;
            context.report({
              loc: { line: 1, column: 0 },
              messageId: LEVEL_1_OUTSIDE_MEMORY_MESSAGE_ID,
              data: {
                boundary: reach.boundary,
                source: reach.source,
                via: level1ReachVia(reach.via),
              },
            });
          }
        },
      };
    },
  };
}

/** The `via` part of the report: each `testing/` module between the test file and the boundary. */
export function level1ReachVia(via: readonly string[]): string {
  return via.length === 0 ? "" : ` via ${via.join(" -> ")}`;
}

function readModuleFromDisk(absolutePath: string): string | undefined {
  try {
    return readFileSync(absolutePath, "utf8");
  } catch {
    return undefined;
  }
}

const rule: Rule.RuleModule = createLevel1InMemoryRule(readModuleFromDisk);

export default rule;
