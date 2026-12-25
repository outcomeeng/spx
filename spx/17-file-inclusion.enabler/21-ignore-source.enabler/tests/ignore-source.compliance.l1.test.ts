import { describe, expect, it } from "vitest";

import {
  createIgnoreSourceReader,
  GIT_CORE_EXCLUDES_CONFIG_ARGS,
  GIT_LS_FILES_ARGS,
  GIT_MISSING_CONTEXT_MESSAGE,
  GIT_REV_PARSE_ARGS,
} from "@/lib/file-inclusion/ignore-source";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import {
  createScriptedIgnoreSourceDeps,
  createScriptedWorktreeIgnoreSource,
  readerConfig,
  submodulePath,
  trackedFilePath,
} from "@testing/harnesses/file-inclusion/ignore-source";

describe("ignore-source — compliance", () => {
  it("query methods remain stable after the worktree changes", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const tracked = trackedFilePath();
    const { deps, git } = createScriptedWorktreeIgnoreSource({
      productDir,
      tracked: [tracked],
    });
    const reader = createIgnoreSourceReader(productDir, readerConfig(), deps);
    const invocationsAtConstruction = git.received.length;

    expect(reader.isInIncludedSet(tracked)).toBe(true);
    expect(reader.isInIncludedSet(tracked)).toBe(true);
    expect(git.received.length).toBe(invocationsAtConstruction);
  });

  it("descendant membership is derived from indexed included-path parents", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const parent = submodulePath();
    const child = `${parent}/${trackedFilePath()}`;
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      tracked: [child],
    });

    const reader = createIgnoreSourceReader(productDir, readerConfig(), deps);

    expect(reader.hasIncludedDescendant(parent)).toBe(true);
    expect(reader.hasIncludedDescendant(child)).toBe(false);
  });

  it("root descendant membership follows the constructed included set", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const tracked = trackedFilePath();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      tracked: [tracked],
    });

    const reader = createIgnoreSourceReader(productDir, readerConfig(), deps);

    expect(reader.hasIncludedDescendant("")).toBe(true);
    expect(reader.hasIncludedDescendant(".")).toBe(true);
  });

  it("preserves git failures inside a worktree as non-context failures", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const { deps } = createScriptedIgnoreSourceDeps({
      productDir,
      existingPaths: [productDir],
      commands: [
        {
          args: [GIT_REV_PARSE_ARGS.REV_PARSE, GIT_REV_PARSE_ARGS.GIT_COMMON_DIR],
          exitCode: 0,
          stdout: ".git\n",
          stderr: "",
        },
        {
          args: [...GIT_CORE_EXCLUDES_CONFIG_ARGS],
          exitCode: 0,
          stdout: `${productDir}\n`,
          stderr: "",
        },
        {
          args: [
            GIT_LS_FILES_ARGS.LS_FILES,
            GIT_LS_FILES_ARGS.CACHED,
            GIT_LS_FILES_ARGS.OTHERS,
            GIT_LS_FILES_ARGS.FULL_NAME,
            GIT_LS_FILES_ARGS.NULL_TERMINATED,
            GIT_LS_FILES_ARGS.EXCLUDE_FROM,
            productDir,
          ],
          exitCode: 128,
          stdout: "",
          stderr: "fatal: cannot read excludes file",
        },
      ],
    });

    let thrown: unknown;
    try {
      createIgnoreSourceReader(productDir, readerConfig({ noIgnoreVcs: true }), deps);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    const error = thrown instanceof Error ? thrown : undefined;
    expect(error?.message).toContain(productDir);
    expect(error?.message).not.toContain(GIT_MISSING_CONTEXT_MESSAGE);
    expect(error?.cause).toBeDefined();
  });
});
