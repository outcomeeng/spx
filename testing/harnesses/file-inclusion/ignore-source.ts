import { isAbsolute, join } from "node:path";

import {
  DEFAULT_IGNORE_SOURCE_OVERRIDES,
  GIT_CORE_EXCLUDES_CONFIG_ARGS,
  GIT_LS_FILES_ARGS,
  GIT_REV_PARSE_ARGS,
  GIT_SCOPE_DEFAULT_NODE_MAX_BUFFER_BYTES,
  type IgnoreSourceDependencies,
  type IgnoreSourceReaderConfig,
  INFO_EXCLUDE_RELATIVE_PATH,
} from "@/lib/file-inclusion/ignore-source";
import { GIT_WORKTREE_TEST_GENERATOR, sampleGitWorktreeTestValue } from "@testing/generators/git-worktree/git-worktree";
import {
  createRecordingGitRunner,
  type RecordingGitRunner,
  type ScriptedGitCommand,
} from "@testing/harnesses/test-environment/recording-git-runner";

export { PROPERTY_NUM_RUNS } from "@testing/harnesses/spec-tree/generators";

const LARGE_SCOPE_DIRECTORY = "bulk-scope";
const LARGE_SCOPE_EXTENSION = ".txt";
const LARGE_SCOPE_FILENAME_STEM_CHARACTER = "x";
const LARGE_SCOPE_FILENAME_STEM_LENGTH = 220;
const LARGE_SCOPE_INDEX_WIDTH = 5;
const LARGE_SCOPE_OUTPUT_MARGIN_BYTES = 1;
const LARGE_SCOPE_SAMPLE_INDEX = 0;
const LARGE_SCOPE_FILENAME_STEM = LARGE_SCOPE_FILENAME_STEM_CHARACTER.repeat(LARGE_SCOPE_FILENAME_STEM_LENGTH);

const GIT_SUCCESS_EXIT_CODE = 0;
const GIT_NOT_FOUND_EXIT_CODE = 1;

export function readerConfig(
  overrides: IgnoreSourceReaderConfig["overrides"] = DEFAULT_IGNORE_SOURCE_OVERRIDES,
): IgnoreSourceReaderConfig {
  return { overrides };
}

export function trackedFilePath(): string {
  return sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.trackedFilePath());
}

export function untrackedFilePath(): string {
  return sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.untrackedFilePath());
}

export function ignoredPattern(): string {
  return sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.gitignorePattern());
}

export function fileContent(): string {
  return sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.fileContent());
}

export function submodulePath(): string {
  return sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.submodulePath());
}

export function bogusGitDir(): string {
  return sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.bogusGitDir());
}

export function buildLargeScopeStdout(): { readonly samplePath: string; readonly stdout: string } {
  const count = Math.ceil(
    (GIT_SCOPE_DEFAULT_NODE_MAX_BUFFER_BYTES + LARGE_SCOPE_OUTPUT_MARGIN_BYTES) / (largeScopePath(0).length + 1),
  );
  const paths = Array.from({ length: count }, (_unused, index) => largeScopePath(index));
  return {
    samplePath: paths[LARGE_SCOPE_SAMPLE_INDEX],
    stdout: `${paths.join("\0")}\0`,
  };
}

function largeScopePath(index: number): string {
  return [
    LARGE_SCOPE_DIRECTORY,
    `${String(index).padStart(LARGE_SCOPE_INDEX_WIDTH, "0")}-${LARGE_SCOPE_FILENAME_STEM}${LARGE_SCOPE_EXTENSION}`,
  ].join("/");
}

export type ScriptedIgnoreSourceOptions = {
  readonly productDir: string;
  readonly commands: readonly ScriptedGitCommand[];
  readonly existingPaths?: readonly string[];
  readonly productDirExists?: boolean;
  readonly env?: NodeJS.ProcessEnv;
};

export function createScriptedIgnoreSourceDeps(
  options: ScriptedIgnoreSourceOptions,
): { readonly deps: IgnoreSourceDependencies; readonly git: RecordingGitRunner } {
  const git = createRecordingGitRunner({ commands: options.commands });
  const existing = new Set<string>(options.existingPaths ?? []);
  if (options.productDirExists !== false) {
    existing.add(options.productDir);
  }
  const deps: IgnoreSourceDependencies = {
    git,
    pathExists: (path: string) => existing.has(path),
    ...(options.env === undefined ? {} : { env: options.env }),
  };
  return { deps, git };
}

export type ScriptedWorktreeIgnoreModel = {
  readonly productDir: string;
  readonly commonDir?: string;
  readonly tracked?: readonly string[];
  readonly untracked?: readonly string[];
  readonly gitignored?: readonly string[];
  readonly infoExcluded?: readonly string[];
  readonly globalExcluded?: readonly string[];
  readonly ignoreFilePath?: string;
  readonly ignoreFileExcluded?: readonly string[];
  readonly coreExcludesFile?: string;
  readonly hasInfoExclude?: boolean;
  readonly hasGlobalExclude?: boolean;
  readonly globalExcludePath?: string;
  readonly env?: NodeJS.ProcessEnv;
};

function nullDelimited(paths: readonly string[]): string {
  return paths.length === 0 ? "" : `${paths.join("\0")}\0`;
}

function resolvePath(productDir: string, path: string): string {
  return isAbsolute(path) ? path : join(productDir, path);
}

/**
 * Builds a recording git runner and `IgnoreSourceDependencies` that answer `git ls-files`,
 * `git rev-parse --git-common-dir`, and `git config --type=path --get core.excludesFile`
 * consistently across every override combination for a scripted worktree model.
 */
export function createScriptedWorktreeIgnoreSource(
  model: ScriptedWorktreeIgnoreModel,
): { readonly deps: IgnoreSourceDependencies; readonly git: RecordingGitRunner } {
  const tracked = model.tracked ?? [];
  const untracked = model.untracked ?? [];
  const gitignored = model.gitignored ?? [];
  const infoExcluded = model.infoExcluded ?? [];
  const globalExcluded = model.globalExcluded ?? [];
  const ignoreFileExcluded = model.ignoreFileExcluded ?? [];
  const commonDir = model.commonDir ?? join(model.productDir, ".git");
  const infoExcludePath = join(resolvePath(model.productDir, commonDir), INFO_EXCLUDE_RELATIVE_PATH);
  const globalExcludePath = model.globalExcludePath
    ?? (model.coreExcludesFile !== undefined && model.coreExcludesFile.length > 0
      ? resolvePath(model.productDir, model.coreExcludesFile)
      : undefined);

  const existingPaths: string[] = [model.productDir];
  const hasInfo = model.hasInfoExclude ?? infoExcluded.length > 0;
  const hasGlobal = model.hasGlobalExclude ?? (globalExcludePath !== undefined && globalExcluded.length > 0);
  if (hasInfo) existingPaths.push(infoExcludePath);
  if (hasGlobal && globalExcludePath !== undefined) existingPaths.push(globalExcludePath);

  const baseArgs = [
    GIT_LS_FILES_ARGS.LS_FILES,
    GIT_LS_FILES_ARGS.CACHED,
    GIT_LS_FILES_ARGS.OTHERS,
    GIT_LS_FILES_ARGS.FULL_NAME,
    GIT_LS_FILES_ARGS.NULL_TERMINATED,
  ] as const;

  const defaultIncluded = [...tracked, ...untracked, ...ignoreFileExcluded];
  const noIgnoreIncluded = [
    ...tracked,
    ...untracked,
    ...gitignored,
    ...infoExcluded,
    ...globalExcluded,
    ...ignoreFileExcluded,
  ];
  const noIgnoreVcsIncluded = [...tracked, ...untracked, ...gitignored, ...ignoreFileExcluded];

  const commands: ScriptedGitCommand[] = [
    {
      args: [GIT_REV_PARSE_ARGS.REV_PARSE, GIT_REV_PARSE_ARGS.GIT_COMMON_DIR],
      exitCode: GIT_SUCCESS_EXIT_CODE,
      stdout: `${commonDir}\n`,
      stderr: "",
    },
    model.coreExcludesFile !== undefined
      ? {
        args: [...GIT_CORE_EXCLUDES_CONFIG_ARGS],
        exitCode: GIT_SUCCESS_EXIT_CODE,
        stdout: `${model.coreExcludesFile}\n`,
        stderr: "",
      }
      : {
        args: [...GIT_CORE_EXCLUDES_CONFIG_ARGS],
        exitCode: GIT_NOT_FOUND_EXIT_CODE,
        stdout: "",
        stderr: "",
      },
    // Default (no overrides)
    {
      args: [...baseArgs, GIT_LS_FILES_ARGS.EXCLUDE_STANDARD],
      exitCode: GIT_SUCCESS_EXIT_CODE,
      stdout: nullDelimited(defaultIncluded),
      stderr: "",
    },
    // --no-ignore
    {
      args: [...baseArgs],
      exitCode: GIT_SUCCESS_EXIT_CODE,
      stdout: nullDelimited(noIgnoreIncluded),
      stderr: "",
    },
  ];

  // --no-ignore-vcs
  const noIgnoreVcsArgs: string[] = [...baseArgs];
  if (hasInfo) {
    noIgnoreVcsArgs.push(GIT_LS_FILES_ARGS.EXCLUDE_FROM, infoExcludePath);
  }
  if (hasGlobal && globalExcludePath !== undefined) {
    noIgnoreVcsArgs.push(GIT_LS_FILES_ARGS.EXCLUDE_FROM, globalExcludePath);
  }
  if (noIgnoreVcsArgs.length !== baseArgs.length) {
    commands.push({
      args: noIgnoreVcsArgs,
      exitCode: GIT_SUCCESS_EXIT_CODE,
      stdout: nullDelimited(noIgnoreVcsIncluded),
      stderr: "",
    });
  }

  // --ignore-file
  if (model.ignoreFilePath !== undefined) {
    const resolvedIgnoreFile = resolvePath(model.productDir, model.ignoreFilePath);
    const ignoreFileIncluded = [...tracked, ...untracked];
    commands.push({
      args: [...baseArgs, GIT_LS_FILES_ARGS.EXCLUDE_STANDARD, GIT_LS_FILES_ARGS.EXCLUDE_FROM, resolvedIgnoreFile],
      exitCode: GIT_SUCCESS_EXIT_CODE,
      stdout: nullDelimited(ignoreFileIncluded),
      stderr: "",
    });
  }

  return createScriptedIgnoreSourceDeps({
    productDir: model.productDir,
    commands,
    existingPaths,
    env: model.env,
  });
}
