/**
 * Generators for TypeScript import graphs, with the changed files each test reaches.
 *
 * A graph is drawn as edges between indexed modules and rendered into files afterwards. The changed
 * files a test reaches follow from the drawn edges alone, by a closure over module indexes, never
 * from the rendered import statements.
 *
 * @module generators/testing/import-graph
 */

import { posix } from "node:path";

import * as fc from "fast-check";

import { TEST_RELEVANT_SOURCE_ROOT_PREFIX } from "@/config/source-roots";
import { SPEC_TREE_GRAMMAR } from "@/lib/spec-tree";
import { compareAsciiStrings } from "@/lib/state-store";
import type { RelatedTest } from "@/test/languages/types";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import { TYPESCRIPT_MARKER } from "@/validation/discovery/language-finder";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import {
  changedSetImportStatement,
  changedSetSourceFixture,
  fixtureContent,
} from "@testing/generators/testing/changed-set-planning";
import { TEST_DISPATCH_GENERATOR } from "@testing/generators/testing/dispatch";

/** A product whose tests import a graph of source modules, some of which changed. */
export interface ImportGraphScenario {
  readonly files: ReadonlyMap<string, string>;
  readonly testPaths: readonly string[];
  readonly changedPaths: readonly string[];
  /** Each test that reaches a changed file, in candidate order, with the changed files it reaches in path order. */
  readonly expected: readonly RelatedTest[];
}

type ModuleEdge = { readonly from: number; readonly to: number };

const SOURCE_DIRECTORY = TEST_RELEVANT_SOURCE_ROOT_PREFIX.SOURCE.replace(/\/$/u, "");
const SOURCE_EXTENSION = `.${SPEC_TREE_GRAMMAR.EVIDENCE.TAILS.TYPESCRIPT.at(-1)}`;
const LINE_BREAK = "\n";
const MODULE_COUNT = 7;
const TEST_COUNT = 4;
const MAX_DRAWN_EDGES = 12;

/** Modules 0 and 1 import each other, module 0 alone imports module 2, and one test imports each of the first two. */
const CYCLE_EDGES: readonly ModuleEdge[] = [{ from: 0, to: 1 }, { from: 0, to: 2 }, { from: 1, to: 0 }];
const CYCLE_CHANGED_MODULE = 2;
const CYCLE_TEST_IMPORTS: readonly ModuleEdge[] = [{ from: 0, to: 0 }, { from: 1, to: 1 }];

function arbitraryEdge(fromCount: number): fc.Arbitrary<ModuleEdge> {
  return fc.record({ from: fc.nat(fromCount - 1), to: fc.nat(MODULE_COUNT - 1) });
}

function targetsOf(edges: readonly ModuleEdge[], from: number): readonly number[] {
  return [...new Set(edges.filter((candidate) => candidate.from === from).map(({ to }) => to))];
}

/** Every module reached from the given ones: one extension per module covers the longest path. */
function closure(start: readonly number[], edges: readonly ModuleEdge[]): ReadonlySet<number> {
  const reached = new Set(start);
  for (let extension = 0; extension < MODULE_COUNT; extension += 1) {
    for (const { from, to } of edges) {
      if (reached.has(from)) reached.add(to);
    }
  }
  return reached;
}

function importStatements(importerPath: string, importedPaths: readonly string[]): string {
  return importedPaths
    .map((path) => {
      const relative = posix.relative(posix.dirname(importerPath), path.slice(0, -SOURCE_EXTENSION.length));
      return `${changedSetImportStatement(relative.startsWith(".") ? relative : `./${relative}`)}${LINE_BREAK}`;
    })
    .join("");
}

/** An import graph that always holds two modules importing each other, one of which reaches a changed file directly. */
export function arbitraryImportGraphScenario(): fc.Arbitrary<ImportGraphScenario> {
  return fc
    .record({
      slugs: fc.uniqueArray(arbitraryPathSegment(), { minLength: MODULE_COUNT, maxLength: MODULE_COUNT }),
      testPaths: TEST_DISPATCH_GENERATOR.nodePath().chain((nodePath) =>
        fc.uniqueArray(TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, nodePath), {
          minLength: TEST_COUNT,
          maxLength: TEST_COUNT,
        })
      ),
      moduleEdges: fc.array(arbitraryEdge(MODULE_COUNT), { maxLength: MAX_DRAWN_EDGES }),
      testImports: fc.array(arbitraryEdge(TEST_COUNT), { maxLength: TEST_COUNT }),
      changedModules: fc.uniqueArray(fc.nat(MODULE_COUNT - 1), { maxLength: MODULE_COUNT }),
    })
    .map(({ slugs, testPaths, moduleEdges, testImports, changedModules }) => {
      const edges = [...CYCLE_EDGES, ...moduleEdges];
      const imports = [...CYCLE_TEST_IMPORTS, ...testImports];
      const changed = [...new Set([CYCLE_CHANGED_MODULE, ...changedModules])];
      const modulePaths = slugs.map((slug) => posix.join(SOURCE_DIRECTORY, `${slug}${SOURCE_EXTENSION}`));
      const pathsOf = (modules: readonly number[]) => modules.map((index) => modulePaths[index]);
      return {
        files: new Map([
          [TYPESCRIPT_MARKER, fixtureContent().emptyTsconfig],
          ...modulePaths.map((path, index): [string, string] => [
            path,
            `${importStatements(path, pathsOf(targetsOf(edges, index)))}${changedSetSourceFixture(index)}`,
          ]),
          ...testPaths.map((path, index): [string, string] => [
            path,
            importStatements(path, pathsOf(targetsOf(imports, index))),
          ]),
        ]),
        testPaths,
        changedPaths: pathsOf(changed),
        expected: testPaths.flatMap((testPath, index) => {
          const reached = closure(targetsOf(imports, index), edges);
          const sourcePaths = [...pathsOf(changed.filter((module) => reached.has(module)))].sort(compareAsciiStrings);
          return sourcePaths.length === 0 ? [] : [{ testPath, sourcePaths }];
        }),
      };
    });
}

/** An import graph whose candidates also name a test file that does not exist and a module that is no test. */
export interface MixedCandidateScenario extends ImportGraphScenario {
  /** A module some candidate test imports. */
  readonly importedModulePath: string;
}

export function arbitraryMixedCandidateScenario(): fc.Arbitrary<MixedCandidateScenario> {
  return arbitraryImportGraphScenario().chain((scenario) => {
    const importedModulePath = scenario.changedPaths[0];
    const existing = new Set(scenario.testPaths);
    let missingTestPath = `${posix.dirname(scenario.testPaths[0])}/missing-${posix.basename(scenario.testPaths[0])}`;
    while (existing.has(missingTestPath)) {
      missingTestPath = `${posix.dirname(missingTestPath)}/missing-${posix.basename(missingTestPath)}`;
    }
    const candidates = [...scenario.testPaths, missingTestPath, importedModulePath];
    return fc
      .shuffledSubarray(candidates, { minLength: candidates.length, maxLength: candidates.length })
      .map((testPaths) => ({
        ...scenario,
        testPaths,
        expected: testPaths.flatMap((testPath) => scenario.expected.filter((related) => related.testPath === testPath)),
        importedModulePath,
      }));
  });
}
