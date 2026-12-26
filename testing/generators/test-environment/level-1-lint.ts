/**
 * Generator of level-1 lint scenarios: a product directory, test files at level 1 and level 2,
 * and the `testing/` modules they import, each kept in memory as source text.
 *
 * @module generators/test-environment/level-1-lint
 */

import * as fc from "fast-check";

import { KIND_REGISTRY, SPEC_TREE_CONFIG, SPEC_TREE_EVIDENCE_FILE } from "@/lib/spec-tree";
import {
  type Level1Boundary,
  LEVEL_1_BOUNDARY,
  LEVEL_1_FORBIDDEN_BINDING,
  LEVEL_1_FORBIDDEN_MODULE,
  TESTING_IMPORT_ALIAS,
} from "@eslint-rules/level-1-in-memory";

const TMP_ROOT = "/tmp";
const TESTING_DIRECTORY = "testing";
const HARNESS_DIRECTORY = "harnesses";
const TS_EXTENSION = ".ts";
const MIN_INDEX = 10;
const MAX_INDEX = 99;
const PATH_MODULE = "node:path";
const GIT_RUNNER_MODULE = "@/lib/git/root";
const SLUG_WORD = fc.stringMatching(/^[a-z]{3,10}$/);

/** One lint case: the file it lints, its source text, and the boundary it reaches, if any. */
export type Level1LintCase = {
  readonly name: string;
  readonly filename: string;
  readonly code: string;
  /** For a case the rule rejects: the boundary, the import that reaches it, and the `testing/` modules on the way. */
  readonly reach?: {
    readonly boundary: Level1Boundary;
    readonly source: string;
    readonly via: readonly string[];
  };
};

/** A product directory, the `testing/` modules it holds, and one case per lint outcome. */
export type Level1LintScenario = {
  readonly productDir: string;
  readonly modules: ReadonlyMap<string, string>;
  readonly valid: readonly Level1LintCase[];
  readonly invalid: readonly Level1LintCase[];
};

/** The tail of a TypeScript test file name at a level, behind its slug. */
function testFileTail(level: (typeof SPEC_TREE_EVIDENCE_FILE.LEVELS)[number]): string {
  const mode: (typeof SPEC_TREE_EVIDENCE_FILE.MODES)[number] = "compliance";
  return ["", mode, level, ...SPEC_TREE_EVIDENCE_FILE.TAILS.TYPESCRIPT].join(SPEC_TREE_EVIDENCE_FILE.SEGMENT_SEPARATOR);
}

function namedImport(binding: string, source: string): string {
  return `import { ${binding} } from "${source}";\n`;
}

/** Scenarios whose names, paths and bindings vary while each case keeps its lint outcome. */
export function arbitraryLevel1LintScenario(): fc.Arbitrary<Level1LintScenario> {
  return fc
    .record({
      product: SLUG_WORD,
      node: SLUG_WORD,
      index: fc.integer({ min: MIN_INDEX, max: MAX_INDEX }),
      subject: SLUG_WORD,
      collaborator: SLUG_WORD,
      reacher: SLUG_WORD,
      binding: SLUG_WORD.map((word) => `${word}Value`),
    })
    .filter(({ collaborator, reacher }) => collaborator !== reacher)
    .map(({ product, node, index, subject, collaborator, reacher, binding }) => {
      const productDir = `${TMP_ROOT}/${product}`;
      const testsDir =
        `${productDir}/${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/${index}-${node}${KIND_REGISTRY.enabler.suffix}/${SPEC_TREE_EVIDENCE_FILE.DIRECTORY_NAME}`;
      const level1File = `${testsDir}/${subject}${testFileTail("l1")}`;
      const level2File = `${testsDir}/${subject}${testFileTail("l2")}`;
      const harnessDir = `${productDir}/${TESTING_DIRECTORY}/${HARNESS_DIRECTORY}`;
      const collaboratorSource = `${TESTING_IMPORT_ALIAS}${HARNESS_DIRECTORY}/${collaborator}`;
      const reacherSource = `${TESTING_IMPORT_ALIAS}${HARNESS_DIRECTORY}/${reacher}`;
      const reacherPath = `${harnessDir}/${reacher}${TS_EXTENSION}`;
      const fileSystemModule = LEVEL_1_FORBIDDEN_MODULE.NODE_FS_PROMISES;
      const modules = new Map([
        [
          `${harnessDir}/${collaborator}${TS_EXTENSION}`,
          `import type { Dirent } from "${fileSystemModule}";\nimport { join } from "${PATH_MODULE}";\nexport const ${binding} = join;\n`,
        ],
        [
          reacherPath,
          `import { ${binding} } from "./${collaborator}";\nimport { readFile } from "${fileSystemModule}";\nexport const ${binding}Reader = readFile;\n`,
        ],
      ]);
      const valid: Level1LintCase[] = [
        {
          name: "a level-1 file importing only an in-memory collaborator",
          filename: level1File,
          code: namedImport(binding, collaboratorSource),
        },
        {
          name: "a level-2 file importing the file system",
          filename: level2File,
          code: namedImport("readFile", fileSystemModule),
        },
      ];
      const invalid: Level1LintCase[] = [
        {
          name: "a level-1 file importing the file system",
          filename: level1File,
          code: namedImport("readFile", fileSystemModule),
          reach: { boundary: LEVEL_1_BOUNDARY.FILE_SYSTEM, source: fileSystemModule, via: [] },
        },
        {
          name: "a level-1 file importing child_process",
          filename: level1File,
          code: namedImport("spawn", LEVEL_1_FORBIDDEN_MODULE.NODE_CHILD_PROCESS),
          reach: {
            boundary: LEVEL_1_BOUNDARY.SUBPROCESS,
            source: LEVEL_1_FORBIDDEN_MODULE.NODE_CHILD_PROCESS,
            via: [],
          },
        },
        {
          name: "a level-1 file importing execa",
          filename: level1File,
          code: namedImport("execa", LEVEL_1_FORBIDDEN_MODULE.EXECA),
          reach: { boundary: LEVEL_1_BOUNDARY.SUBPROCESS, source: LEVEL_1_FORBIDDEN_MODULE.EXECA, via: [] },
        },
        {
          name: "a level-1 file importing a git runner that starts a process",
          filename: level1File,
          code: namedImport(LEVEL_1_FORBIDDEN_BINDING.GIT_RUNNER, GIT_RUNNER_MODULE),
          reach: { boundary: LEVEL_1_BOUNDARY.GIT_RUNNER, source: GIT_RUNNER_MODULE, via: [] },
        },
        {
          name: "a level-1 file importing the built CLI",
          filename: level1File,
          code: namedImport(LEVEL_1_FORBIDDEN_BINDING.BUILT_CLI_PATH, collaboratorSource),
          reach: { boundary: LEVEL_1_BOUNDARY.BUILT_CLI, source: collaboratorSource, via: [] },
        },
        {
          name: "a level-1 file reaching the file system through a testing module",
          filename: level1File,
          code: namedImport(`${binding}Reader`, reacherSource),
          reach: { boundary: LEVEL_1_BOUNDARY.FILE_SYSTEM, source: fileSystemModule, via: [reacherPath] },
        },
      ];
      return { productDir, modules, valid, invalid };
    });
}
