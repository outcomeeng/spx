import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  buildIgnoreSourceGitLsFilesArgs,
  createIgnoreSourceReader,
  GIT_DEFAULT_GLOBAL_IGNORE_PATH,
  GIT_GLOBAL_EXCLUDES_ENV_KEYS,
  GIT_LS_FILES_ARGS,
} from "@/lib/file-inclusion/ignore-source";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import {
  createScriptedWorktreeIgnoreSource,
  ignoredPattern,
  readerConfig,
} from "@testing/harnesses/file-inclusion/ignore-source";

const globalExcludesFileName = "global-excludes";

describe("ignore-source — mappings", () => {
  it("maps --no-ignore-vcs to bypass .gitignore while still honoring info/exclude and global excludes", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const globalExcludes = join(sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir()), globalExcludesFileName);
    const gitignoreOnly = ignoredPattern();
    const infoExcluded = ignoredPattern();
    const globalExcluded = ignoredPattern();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      gitignored: [gitignoreOnly],
      infoExcluded: [infoExcluded],
      globalExcluded: [globalExcluded],
      coreExcludesFile: globalExcludes,
    });

    const reader = createIgnoreSourceReader(productDir, readerConfig({ noIgnoreVcs: true }), deps);

    expect(reader.isInIncludedSet(gitignoreOnly)).toBe(true);
    expect(reader.isInIncludedSet(infoExcluded)).toBe(false);
    expect(reader.isInIncludedSet(globalExcluded)).toBe(false);
  });

  it("maps relative core.excludesFile paths from the product directory", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const excluded = ignoredPattern();
    const relativeExcludesFile = ignoredPattern();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      globalExcluded: [excluded],
      coreExcludesFile: relativeExcludesFile,
    });

    const args = buildIgnoreSourceGitLsFilesArgs(productDir, { noIgnoreVcs: true }, deps);
    const reader = createIgnoreSourceReader(productDir, readerConfig({ noIgnoreVcs: true }), deps);

    expect(args).toContain(join(productDir, relativeExcludesFile));
    expect(reader.isInIncludedSet(excluded)).toBe(false);
  });

  it("maps unset core.excludesFile to the default XDG global excludes path", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const fakeXdgConfigHome = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const expectedPath = join(
      fakeXdgConfigHome,
      GIT_DEFAULT_GLOBAL_IGNORE_PATH.GIT_DIRECTORY,
      GIT_DEFAULT_GLOBAL_IGNORE_PATH.IGNORE_FILE,
    );
    const excluded = ignoredPattern();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      globalExcluded: [excluded],
      globalExcludePath: expectedPath,
      hasGlobalExclude: true,
      env: {
        [GIT_GLOBAL_EXCLUDES_ENV_KEYS.XDG_CONFIG_HOME]: fakeXdgConfigHome,
      },
    });

    const args = buildIgnoreSourceGitLsFilesArgs(productDir, { noIgnoreVcs: true }, deps);
    const reader = createIgnoreSourceReader(productDir, readerConfig({ noIgnoreVcs: true }), deps);

    expect(args).toContain(expectedPath);
    expect(reader.isInIncludedSet(excluded)).toBe(false);
  });

  it("maps unset core.excludesFile to the default HOME global excludes path when XDG is absent", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const fakeHome = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const expectedPath = join(
      fakeHome,
      GIT_DEFAULT_GLOBAL_IGNORE_PATH.CONFIG_DIRECTORY,
      GIT_DEFAULT_GLOBAL_IGNORE_PATH.GIT_DIRECTORY,
      GIT_DEFAULT_GLOBAL_IGNORE_PATH.IGNORE_FILE,
    );
    const excluded = ignoredPattern();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      globalExcluded: [excluded],
      globalExcludePath: expectedPath,
      hasGlobalExclude: true,
      env: {
        [GIT_GLOBAL_EXCLUDES_ENV_KEYS.HOME]: fakeHome,
      },
    });

    const args = buildIgnoreSourceGitLsFilesArgs(productDir, { noIgnoreVcs: true }, deps);
    const reader = createIgnoreSourceReader(productDir, readerConfig({ noIgnoreVcs: true }), deps);

    expect(args).toContain(expectedPath);
    expect(reader.isInIncludedSet(excluded)).toBe(false);
  });

  it("maps empty core.excludesFile to no global excludes path", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const fakeHome = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const excluded = ignoredPattern();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      tracked: [excluded],
      coreExcludesFile: "",
      hasGlobalExclude: false,
      env: {
        [GIT_GLOBAL_EXCLUDES_ENV_KEYS.HOME]: fakeHome,
      },
    });

    const args = buildIgnoreSourceGitLsFilesArgs(productDir, { noIgnoreVcs: true }, deps);
    const reader = createIgnoreSourceReader(productDir, readerConfig({ noIgnoreVcs: true }), deps);

    expect(args).not.toContain(GIT_LS_FILES_ARGS.EXCLUDE_FROM);
    expect(reader.isInIncludedSet(excluded)).toBe(true);
  });

  it("maps --ignore-file to an additional exclude source", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const ignored = ignoredPattern();
    const ignoreFile = ignoredPattern();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      ignoreFilePath: ignoreFile,
      ignoreFileExcluded: [ignored],
    });
    const config = readerConfig({ ignoreFile });

    const args = buildIgnoreSourceGitLsFilesArgs(productDir, config.overrides, deps);
    const excludeFromIndex = args.indexOf(GIT_LS_FILES_ARGS.EXCLUDE_FROM);
    const reader = createIgnoreSourceReader(productDir, config, deps);

    expect(args[excludeFromIndex + 1]).toBe(join(productDir, ignoreFile));
    expect(reader.isInIncludedSet(ignored)).toBe(false);
  });

  it("maps a missing --ignore-file to git so git reports the invalid caller input", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const ignoreFile = ignoredPattern();
    const config = readerConfig({ ignoreFile });
    const { deps } = createScriptedWorktreeIgnoreSource({ productDir });

    const args = buildIgnoreSourceGitLsFilesArgs(productDir, config.overrides, deps);
    const excludeFromIndex = args.indexOf(GIT_LS_FILES_ARGS.EXCLUDE_FROM);

    expect(args[excludeFromIndex + 1]).toBe(join(productDir, ignoreFile));
  });

  it("maps tilde-prefixed core.excludesFile paths through git path semantics", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const fakeHome = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const expandedPath = join(fakeHome, globalExcludesFileName);
    const excluded = ignoredPattern();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      globalExcluded: [excluded],
      coreExcludesFile: expandedPath,
      env: {
        [GIT_GLOBAL_EXCLUDES_ENV_KEYS.HOME]: fakeHome,
      },
    });

    const args = buildIgnoreSourceGitLsFilesArgs(productDir, { noIgnoreVcs: true }, deps);
    const reader = createIgnoreSourceReader(productDir, readerConfig({ noIgnoreVcs: true }), deps);

    expect(args).toContain(expandedPath);
    expect(reader.isInIncludedSet(excluded)).toBe(false);
  });

  it("lets --no-ignore take precedence over --no-ignore-vcs", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const ignored = ignoredPattern();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      gitignored: [ignored],
    });

    const reader = createIgnoreSourceReader(
      productDir,
      readerConfig({
        noIgnore: true,
        noIgnoreVcs: true,
      }),
      deps,
    );

    expect(reader.isInIncludedSet(ignored)).toBe(true);
  });

  it("reports the structured overrides applied during construction", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const ignoreFile = ignoredPattern();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      ignoreFilePath: ignoreFile,
    });

    const reader = createIgnoreSourceReader(
      productDir,
      readerConfig({
        noIgnore: true,
        ignoreFile,
      }),
      deps,
    );

    expect(reader.appliedOverrides()).toEqual({
      noIgnore: true,
      noIgnoreVcs: false,
      ignoreFile,
    });
  });
});
