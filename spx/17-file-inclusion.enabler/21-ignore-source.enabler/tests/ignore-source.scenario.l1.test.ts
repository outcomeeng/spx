import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  createIgnoreSourceReader,
  GIT_LS_FILES_ARGS,
  GIT_MISSING_CONTEXT_MESSAGE,
} from "@/lib/file-inclusion/ignore-source";
import { GIT_DIR_BASENAME } from "@/lib/git/root";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import {
  bogusGitDir,
  buildLargeScopeStdout,
  createScriptedIgnoreSourceDeps,
  createScriptedWorktreeIgnoreSource,
  ignoredPattern,
  readerConfig,
  submodulePath,
  trackedFilePath,
  untrackedFilePath,
} from "@testing/harnesses/file-inclusion/ignore-source";

describe("ignore-source — scenarios", () => {
  it("reports tracked and untracked-not-ignored paths as included and gitignored paths as excluded", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const tracked = trackedFilePath();
    const untracked = untrackedFilePath();
    const ignored = ignoredPattern();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      tracked: [tracked],
      untracked: [untracked],
      gitignored: [ignored],
    });

    const reader = createIgnoreSourceReader(productDir, readerConfig(), deps);

    expect(reader.isInIncludedSet(tracked)).toBe(true);
    expect(reader.isInIncludedSet(untracked)).toBe(true);
    expect(reader.isInIncludedSet(ignored)).toBe(false);
  });

  it("preserves path spelling for filenames ending with a space", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const spacedPath = `${trackedFilePath()} `;
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      tracked: [spacedPath],
    });

    const reader = createIgnoreSourceReader(productDir, readerConfig(), deps);

    expect(reader.isInIncludedSet(spacedPath)).toBe(true);
  });

  it("reads git scope output larger than Node's default sync buffer", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const { samplePath, stdout } = buildLargeScopeStdout();
    const { deps } = createScriptedIgnoreSourceDeps({
      productDir,
      commands: [{
        args: [
          GIT_LS_FILES_ARGS.LS_FILES,
          GIT_LS_FILES_ARGS.CACHED,
          GIT_LS_FILES_ARGS.OTHERS,
          GIT_LS_FILES_ARGS.FULL_NAME,
          GIT_LS_FILES_ARGS.NULL_TERMINATED,
          GIT_LS_FILES_ARGS.EXCLUDE_STANDARD,
        ],
        exitCode: 0,
        stdout,
        stderr: "",
      }],
    });

    const reader = createIgnoreSourceReader(productDir, readerConfig(), deps);

    expect(reader.isInIncludedSet(samplePath)).toBe(true);
  });

  it("reports paths ignored by nested, info, and global git ignore sources as excluded", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const nestedDirectory = submodulePath();
    const nestedPattern = ignoredPattern();
    const nestedIgnored = `${nestedDirectory}/${nestedPattern}`;
    const infoIgnored = ignoredPattern();
    const globalIgnored = ignoredPattern();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      gitignored: [nestedIgnored],
      infoExcluded: [infoIgnored],
      globalExcluded: [globalIgnored],
    });

    const reader = createIgnoreSourceReader(productDir, readerConfig(), deps);

    expect(reader.isInIncludedSet(nestedIgnored)).toBe(false);
    expect(reader.isInIncludedSet(infoIgnored)).toBe(false);
    expect(reader.isInIncludedSet(globalIgnored)).toBe(false);
  });

  it("honors --no-ignore by including paths every git ignore source would otherwise exclude", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const ignored = ignoredPattern();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      gitignored: [ignored],
    });

    const reader = createIgnoreSourceReader(productDir, readerConfig({ noIgnore: true }), deps);

    expect(reader.isInIncludedSet(ignored)).toBe(true);
  });

  it("honors --ignore-file by excluding paths matching the supplied ignore file", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const ignored = ignoredPattern();
    const ignoreFile = ignoredPattern();
    const absoluteIgnoreFile = join(productDir, ignoreFile);
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      ignoreFilePath: absoluteIgnoreFile,
      ignoreFileExcluded: [ignored],
    });

    const reader = createIgnoreSourceReader(
      productDir,
      readerConfig({
        ignoreFile: absoluteIgnoreFile,
      }),
      deps,
    );

    expect(reader.isInIncludedSet(ignored)).toBe(false);
  });

  it("honors product-relative --ignore-file paths", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const ignored = ignoredPattern();
    const ignoreFile = ignoredPattern();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      ignoreFilePath: ignoreFile,
      ignoreFileExcluded: [ignored],
    });

    const reader = createIgnoreSourceReader(productDir, readerConfig({ ignoreFile }), deps);

    expect(reader.isInIncludedSet(ignored)).toBe(false);
  });

  it("lets --no-ignore take precedence over --ignore-file", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const ignored = ignoredPattern();
    const ignoreFile = ignoredPattern();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      ignoreFilePath: ignoreFile,
      ignoreFileExcluded: [ignored],
    });

    const reader = createIgnoreSourceReader(
      productDir,
      readerConfig({
        noIgnore: true,
        ignoreFile,
      }),
      deps,
    );

    expect(reader.isInIncludedSet(ignored)).toBe(true);
  });

  it("excludes submodule contents from the included set", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const submodule = submodulePath();
    const submoduleContent = trackedFilePath();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      tracked: [submodule],
    });

    const reader = createIgnoreSourceReader(productDir, readerConfig(), deps);

    expect(reader.isInIncludedSet(`${submodule}/${submoduleContent}`)).toBe(false);
  });

  it("honors --no-ignore-vcs repo-local excludes from a linked worktree", () => {
    const commonDir = join(sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir()), GIT_DIR_BASENAME);
    const linkedWorktreeDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const ignored = ignoredPattern();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir: linkedWorktreeDir,
      commonDir,
      infoExcluded: [ignored],
    });

    const reader = createIgnoreSourceReader(linkedWorktreeDir, readerConfig({ noIgnoreVcs: true }), deps);

    expect(reader.isInIncludedSet(ignored)).toBe(false);
  });

  it("fails with an actionable error outside a git working tree", () => {
    const productDir = bogusGitDir();
    const { deps } = createScriptedIgnoreSourceDeps({
      productDir,
      productDirExists: false,
      commands: [],
    });

    expect(() => createIgnoreSourceReader(productDir, readerConfig(), deps)).toThrow(productDir);
    expect(() => createIgnoreSourceReader(productDir, readerConfig(), deps)).toThrow(GIT_MISSING_CONTEXT_MESSAGE);
  });
});
