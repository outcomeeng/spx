import fs from "node:fs";
import * as fsNamespace from "node:fs";
import * as fsPromisesNamespace from "node:fs/promises";
import { copyFile, mkdir, readdir, readFile, realpath, symlink, writeFile } from "node:fs/promises";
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
/**
 * How a fixture suite reads its data file, each served by its own fixture suite: through the named or the
 * default import by its absolute path, or by a path relative to the working directory that names a symbolic link.
 */
export const READ_IMPORT_FORM = {
  NAMED: "named",
  DEFAULT: "default",
  RELATIVE_LINK: "relative-link",
} as const;
export type ReadImportForm = (typeof READ_IMPORT_FORM)[keyof typeof READ_IMPORT_FORM];
const READS_FIXTURE: Record<ReadImportForm, string> = {
  [READ_IMPORT_FORM.NAMED]: "reads-data.test.ts.fixture",
  [READ_IMPORT_FORM.DEFAULT]: "reads-data-default-import.test.ts.fixture",
  [READ_IMPORT_FORM.RELATIVE_LINK]: "reads-data-relative-link.test.ts.fixture",
};
const SUITE_FILE_NAME: Record<ReadImportForm, string> = {
  [READ_IMPORT_FORM.NAMED]: "named.test.ts",
  [READ_IMPORT_FORM.DEFAULT]: "default.test.ts",
  [READ_IMPORT_FORM.RELATIVE_LINK]: "relative-link.test.ts",
};
const SUITE_FORM_BY_FILENAME = new Map<string, ReadImportForm>(
  Object.values(READ_IMPORT_FORM).map((form) => [SUITE_FILE_NAME[form], form]),
);
/** The data file the fixture suite opens; the fixture suite names it the same way. */
const DATA_FILE_NAME = "data.txt";
/** The symbolic link to the data file. */
const DATA_LINK_NAME = "data-link.txt";
/** The test-meta key under which the fixture suite reports the content it read. */
const READ_CONTENT_META_KEY = "readContent";
/** The directory inside the product directory that serves as the run's temp directory. */
const RUN_TEMP_DIR = "run-tmp";
/** The environment variable through which the fixture suite learns the path of the data file it must open. */
const DATA_FILE_ENV = "READ_RECORDER_DATA_FILE";
/** The environment variable through which the fixture suite learns the path of the link it must read through. */
const DATA_LINK_ENV = "READ_RECORDER_DATA_LINK";
const TEMP_PRODUCT_PREFIX = "spx-read-recorder-";
const NODE_MODULES = "node_modules";
const PRODUCT_SUBDIR = "product";
const DETACHED_BUILD_SUBDIR = "detached-build";
const BUILT_OUTPUT_DIR = join(FIXTURE_DIR, "..", "..", "..", "dist");
const BUILT_SCRIPT_EXTENSION = ".js";

/** What one module in a real programmatic Vitest run left. */
export interface RecordedReadModuleObservation {
  readonly recordedPaths: unknown;
  readonly moduleMetaKeys: readonly string[];
  readonly moduleState: string;
  readonly readContent: unknown;
}

/** What a real programmatic Vitest run over the default and named data-reading modules left. */
export interface RecordedReadRunObservation {
  readonly dataFilePath: string;
  readonly dataFileContent: string;
  readonly modules: Readonly<Record<ReadImportForm, RecordedReadModuleObservation>>;
  readonly files: ReadonlyArray<readonly [string, string]>;
  readonly consoleOutput: readonly string[];
}

/** The same modules run with and without the detached built recorder registered in their workers. */
export interface RecorderEffectObservation {
  readonly recorded: RecordedReadRunObservation;
  readonly baseline: RecordedReadRunObservation;
}

/** One shared temporary workspace holding the linked toolchain, data file, fixture suites, and detached built setup. */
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
    await symlink(dataFilePath, join(productDir, DATA_LINK_NAME));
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

async function runReadModulesInWorkspace(
  workspace: SharedReadRecorderWorkspace,
  withRecorder: boolean,
): Promise<RecordedReadRunObservation> {
  const consoleOutput: string[] = [];
  const observedModules = new Map<ReadImportForm, RecordedReadModuleObservation>();
  const reporter: Reporter = {
    onUserConsoleLog(log) {
      consoleOutput.push(log.content);
    },
    onTestModuleEnd(testModule: TestModule) {
      const form = SUITE_FORM_BY_FILENAME.get(basename(testModule.moduleId));
      if (form === undefined) return;
      let readContent: unknown;
      for (const testCase of testModule.children.allTests()) {
        readContent = (testCase.meta() as Record<string, unknown>)[READ_CONTENT_META_KEY];
      }
      observedModules.set(form, {
        recordedPaths: (testModule.meta() as Record<string, unknown>)[READ_RECORDER_META_KEY],
        moduleMetaKeys: Object.keys(testModule.meta()),
        moduleState: testModule.state(),
        readContent,
      });
    },
  };
  const loader = productVitestNodeApiLoader;
  const resolution = loader.resolve(workspace.productDir);
  if (!resolution.resolved) throw new Error(`No Vitest Node API resolves at ${workspace.productDir}`);
  const { startVitest } = await loader.load(resolution.specifier);
  const vitestEntry = findProductVitestEntry(workspace.productDir);
  const priorExitCode = process.exitCode;
  const priorDataFile = process.env[DATA_FILE_ENV];
  const priorDataLink = process.env[DATA_LINK_ENV];
  process.env[DATA_FILE_ENV] = workspace.dataFilePath;
  process.env[DATA_LINK_ENV] = join(workspace.productDir, DATA_LINK_NAME);
  try {
    const vitest = await startVitest(
      VITEST_RUN_MODE,
      Object.values(SUITE_FILE_NAME),
      {
        root: workspace.productDir,
        watch: false,
        reporters: [reporter],
        setupFiles: withRecorder ? [workspace.detachedSetupFile] : [],
        env: {
          TMPDIR: workspace.runTempDir,
          ...(vitestEntry === undefined ? {} : { [READ_RECORDER_VITEST_ENTRY_ENV]: vitestEntry }),
        },
      },
    );
    await vitest.close();
  } finally {
    process.exitCode = priorExitCode;
    if (priorDataFile === undefined) delete process.env[DATA_FILE_ENV];
    else process.env[DATA_FILE_ENV] = priorDataFile;
    if (priorDataLink === undefined) delete process.env[DATA_LINK_ENV];
    else process.env[DATA_LINK_ENV] = priorDataLink;
  }
  const observed = (form: ReadImportForm): RecordedReadModuleObservation => {
    const module = observedModules.get(form);
    if (module === undefined) throw new Error(`Expected the ${form} read-recorder fixture module to run`);
    return module;
  };
  const files = await snapshotFiles(workspace.productDir);
  return {
    dataFilePath: workspace.dataFilePath,
    dataFileContent: workspace.dataFileContent,
    modules: {
      [READ_IMPORT_FORM.DEFAULT]: observed(READ_IMPORT_FORM.DEFAULT),
      [READ_IMPORT_FORM.NAMED]: observed(READ_IMPORT_FORM.NAMED),
      [READ_IMPORT_FORM.RELATIVE_LINK]: observed(READ_IMPORT_FORM.RELATIVE_LINK),
    },
    files,
    consoleOutput: [...consoleOutput].sort(compareCodeUnits),
  };
}

export async function observeRecorderEffects(
  workspace: SharedReadRecorderWorkspace,
): Promise<RecorderEffectObservation> {
  const baseline = await runReadModulesInWorkspace(workspace, false);
  const recorded = await runReadModulesInWorkspace(workspace, true);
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
