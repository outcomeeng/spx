import fs from "node:fs";
import * as fsNamespace from "node:fs";
import * as fsPromisesNamespace from "node:fs/promises";
import { copyFile, mkdir, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import type { Reporter, TestModule } from "vitest/node";

import { compareCodeUnits } from "@/outcomeeng/spec-tree/graph/source/order";
import { findProductVitestEntry, productVitestNodeApiLoader, VITEST_RUN_MODE } from "@/test/languages/journal-reporter";
import {
  READ_RECORDER_META_KEY,
  READ_RECORDER_SETUP_FILE,
  READ_RECORDER_VITEST_ENTRY_ENV,
} from "@/test/languages/read-recorder";
import { installReadRecorder } from "@/test/languages/read-recorder-install";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { linkProductRunnerToolchain } from "@testing/harnesses/testing/journal-reporter";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";

const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "fixtures", "vitest");
/** The import form through which a fixture suite reads its data file, each served by its own fixture suite. */
export const READ_IMPORT_FORM = {
  NAMED: "named",
  DEFAULT: "default",
  NONE: "none",
} as const;
export type ReadImportForm = (typeof READ_IMPORT_FORM)[keyof typeof READ_IMPORT_FORM];
const READS_FIXTURE: Record<ReadImportForm, string> = {
  [READ_IMPORT_FORM.NAMED]: "reads-data.test.ts.fixture",
  [READ_IMPORT_FORM.DEFAULT]: "reads-data-default-import.test.ts.fixture",
  [READ_IMPORT_FORM.NONE]: "reads-nothing.test.ts.fixture",
};
const SUITE_FILE_NAME: Record<ReadImportForm, string> = {
  [READ_IMPORT_FORM.NAMED]: "named.test.ts",
  [READ_IMPORT_FORM.DEFAULT]: "default.test.ts",
  [READ_IMPORT_FORM.NONE]: "none.test.ts",
};
/** The data file the fixture suite opens; the fixture suite names it the same way. */
const DATA_FILE_NAME = "data.txt";
/** The test-meta key under which the fixture suite reports the content it read. */
const READ_CONTENT_META_KEY = "readContent";
/** The directory inside the product directory that serves as the run's temp directory. */
const RUN_TEMP_DIR = "run-tmp";
/** The environment variable through which the fixture suite learns the path of the data file it must open. */
const DATA_FILE_ENV = "READ_RECORDER_DATA_FILE";
const TEMP_PRODUCT_PREFIX = "spx-read-recorder-";
const NODE_MODULES = "node_modules";
const PRODUCT_SUBDIR = "product";
const DETACHED_BUILD_SUBDIR = "detached-build";
const BUILT_OUTPUT_DIR = join(FIXTURE_DIR, "..", "..", "..", "dist");
const BUILT_SCRIPT_EXTENSION = ".js";

/** Where the setup file registered in a run lives: beside the running source, or in a built copy no package hierarchy surrounds. */
export const SETUP_PLACEMENT = {
  SOURCE: "source",
  DETACHED_BUILD: "detached-build",
} as const;
export type SetupPlacement = (typeof SETUP_PLACEMENT)[keyof typeof SETUP_PLACEMENT];

/** What a real programmatic Vitest run over a data-reading module left. */
export interface RecordedReadRunObservation {
  readonly dataFilePath: string;
  readonly dataFileContent: string;
  readonly recordedPaths: unknown;
  readonly moduleMetaKeys: readonly string[];
  readonly moduleState: string;
  readonly readContent: unknown;
  readonly files: ReadonlyArray<readonly [string, string]>;
  readonly consoleOutput: readonly string[];
}

/** The same module run with and without the recorder registered in its worker. */
export interface RecorderEffectObservation {
  readonly recorded: RecordedReadRunObservation;
  readonly baseline: RecordedReadRunObservation;
}

/** One shared temporary workspace holding the linked toolchain, data file, all fixture suites, and detached built setup. */
export interface SharedReadRecorderWorkspace {
  readonly productDir: string;
  readonly runTempDir: string;
  readonly dataFilePath: string;
  readonly dataFileContent: string;
  readonly detachedSetupFile: string;
  readonly cleanup: () => Promise<void>;
}

async function snapshotFiles(root: string, dir: string = root): Promise<Array<readonly [string, string]>> {
  const entries = await readdir(dir, { withFileTypes: true });
  const collected: Array<readonly [string, string]> = [];
  for (const entry of entries) {
    if (entry.name === NODE_MODULES) continue;
    const absolute = join(dir, entry.name);
    if (entry.isDirectory()) {
      collected.push([`${relative(root, absolute)}/`, ""], ...await snapshotFiles(root, absolute));
    } else {
      collected.push([relative(root, absolute), await readFile(absolute, "utf8")]);
    }
  }
  return collected.sort((left, right) => compareCodeUnits(left[0], right[0]));
}

/**
 * Provisions one shared real-Vitest read-recorder workspace for a level-2 test file's `beforeAll`/`afterAll`
 * lifecycle, removing the temp root on setup failure or when `cleanup()` runs.
 */
export async function createSharedReadRecorderWorkspace(): Promise<SharedReadRecorderWorkspace> {
  const workspaceDir = await createTempDir(TEMP_PRODUCT_PREFIX);
  try {
    const productDir = join(workspaceDir, PRODUCT_SUBDIR);
    const runTempDir = join(productDir, RUN_TEMP_DIR);
    const detachedDir = join(workspaceDir, DETACHED_BUILD_SUBDIR);
    await mkdir(runTempDir, { recursive: true });
    await mkdir(detachedDir, { recursive: true });
    await linkProductRunnerToolchain(productDir);
    const dataFileContent = sampleGeneratedValue(arbitraryDomainLiteral());
    await writeFile(join(productDir, DATA_FILE_NAME), dataFileContent);
    const dataFilePath = await realpath(join(productDir, DATA_FILE_NAME));
    for (const form of Object.values(READ_IMPORT_FORM)) {
      await copyFile(join(FIXTURE_DIR, READS_FIXTURE[form]), join(productDir, SUITE_FILE_NAME[form]));
    }
    for (const name of await readdir(BUILT_OUTPUT_DIR)) {
      if (!name.endsWith(BUILT_SCRIPT_EXTENSION)) continue;
      await copyFile(join(BUILT_OUTPUT_DIR, name), join(detachedDir, name));
    }
    const detachedSetupFile = join(
      detachedDir,
      basename(READ_RECORDER_SETUP_FILE, extname(READ_RECORDER_SETUP_FILE)) + BUILT_SCRIPT_EXTENSION,
    );
    return {
      productDir,
      runTempDir,
      dataFilePath,
      dataFileContent,
      detachedSetupFile,
      cleanup: () => removeTempDir(workspaceDir).catch(() => {}),
    };
  } catch (error) {
    await removeTempDir(workspaceDir).catch(() => {});
    throw error;
  }
}

async function runReadModuleInWorkspace(
  workspace: SharedReadRecorderWorkspace,
  withRecorder: boolean,
  importForm: ReadImportForm,
  placement: SetupPlacement = SETUP_PLACEMENT.SOURCE,
): Promise<RecordedReadRunObservation> {
  const setupFile = placement === SETUP_PLACEMENT.DETACHED_BUILD
    ? workspace.detachedSetupFile
    : READ_RECORDER_SETUP_FILE;
  const consoleOutput: string[] = [];
  let recordedPaths: unknown;
  let moduleMetaKeys: readonly string[] = [];
  let moduleState = "";
  let readContent: unknown;
  const reporter: Reporter = {
    onUserConsoleLog(log) {
      consoleOutput.push(log.content);
    },
    onTestModuleEnd(testModule: TestModule) {
      recordedPaths = (testModule.meta() as Record<string, unknown>)[READ_RECORDER_META_KEY];
      moduleMetaKeys = Object.keys(testModule.meta());
      moduleState = testModule.state();
      for (const testCase of testModule.children.allTests()) {
        readContent = (testCase.meta() as Record<string, unknown>)[READ_CONTENT_META_KEY];
      }
    },
  };
  const loader = productVitestNodeApiLoader;
  const resolution = loader.resolve(workspace.productDir);
  if (!resolution.resolved) throw new Error(`No Vitest Node API resolves at ${workspace.productDir}`);
  const { startVitest } = await loader.load(resolution.specifier);
  const vitestEntry = findProductVitestEntry(workspace.productDir);
  const priorExitCode = process.exitCode;
  const priorDataFile = process.env[DATA_FILE_ENV];
  process.env[DATA_FILE_ENV] = workspace.dataFilePath;
  try {
    const vitest = await startVitest(VITEST_RUN_MODE, [SUITE_FILE_NAME[importForm]], {
      root: workspace.productDir,
      watch: false,
      reporters: [reporter],
      setupFiles: withRecorder ? [setupFile] : [],
      env: {
        TMPDIR: workspace.runTempDir,
        ...(vitestEntry === undefined ? {} : { [READ_RECORDER_VITEST_ENTRY_ENV]: vitestEntry }),
      },
    });
    await vitest.close();
  } finally {
    process.exitCode = priorExitCode;
    if (priorDataFile === undefined) delete process.env[DATA_FILE_ENV];
    else process.env[DATA_FILE_ENV] = priorDataFile;
  }
  const files = await snapshotFiles(workspace.productDir);
  return {
    dataFilePath: workspace.dataFilePath,
    dataFileContent: workspace.dataFileContent,
    recordedPaths,
    moduleMetaKeys,
    moduleState,
    readContent,
    files,
    consoleOutput,
  };
}

export function observeRecordedReadRun(
  workspace: SharedReadRecorderWorkspace,
  importForm: ReadImportForm,
  placement: SetupPlacement = SETUP_PLACEMENT.SOURCE,
): Promise<RecordedReadRunObservation> {
  return runReadModuleInWorkspace(workspace, true, importForm, placement);
}

export async function observeRecorderEffects(
  workspace: SharedReadRecorderWorkspace,
): Promise<RecorderEffectObservation> {
  const baseline = await runReadModuleInWorkspace(workspace, false, READ_IMPORT_FORM.NAMED);
  const recorded = await runReadModuleInWorkspace(workspace, true, READ_IMPORT_FORM.NAMED);
  return { recorded, baseline };
}

export type FsSnapshot = ReadonlyMap<string, unknown>;

const SNAPSHOT_KEY_SEPARATOR = ".";

function snapshotFs(): FsSnapshot {
  const surfaces: ReadonlyArray<readonly [string, object]> = [
    ["default", fs],
    ["promises", fs.promises],
    ["namespace", fsNamespace],
    ["promisesNamespace", fsPromisesNamespace],
  ];
  return new Map(
    surfaces.flatMap(([surface, table]) =>
      Object.entries(table).map(([name, value]) => [`${surface}${SNAPSHOT_KEY_SEPARATOR}${name}`, value] as const)
    ),
  );
}

export interface RestorationObservation {
  readonly before: FsSnapshot;
  readonly installed: FsSnapshot;
  readonly after: FsSnapshot;
}

export function observeFsRestoration(): RestorationObservation {
  const before = snapshotFs();
  const recorder = installReadRecorder();
  let installed: FsSnapshot;
  try {
    installed = snapshotFs();
  } finally {
    recorder.restore();
  }
  return { before, installed, after: snapshotFs() };
}
