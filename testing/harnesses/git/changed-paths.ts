import { describe, expect, it } from "vitest";

import {
  changedPathsForCommittedRange,
  changedPathsForDirtyWorktree,
  changedPathsForStagedComparison,
  changedPathsForWorktreeComparison,
  untrackedProductPaths,
} from "@/lib/git/changed-paths";
import { GIT_MODIFY_STATUS_EXAMPLE, pathsFromNameStatus } from "@/lib/git/name-status";
import {
  arbitraryRenameCopyRecords,
  arbitraryWhitespaceNameStatusRecord,
} from "@testing/generators/git-changed-paths/changed-paths";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";

const PRODUCT_DIR = "/product";
const PATH_SEPARATOR = "/";
const SOURCE_ROOT = "src";
const SOURCE_EXTENSION = ".ts";
const COPY_PATH_SUFFIX = "-copy";
const RENAMED_PATH_SUFFIX = "-renamed";
const TRACKED_ERROR = "tracked failure";
const UNTRACKED_ERROR = "untracked failure";
const BASE_REF = "base-sha";
const HEAD_REF = "head-sha";
export const GIT_CHANGED_PATHS_ARGS = {
  DIFF: "diff",
  CACHED: "--cached",
  LS_FILES: "ls-files",
  OTHERS: "--others",
  EXCLUDE_STANDARD: "--exclude-standard",
  NAME_STATUS: "--name-status",
  NULL_DELIMITED: "-z",
} as const;
const GIT_DIFF_COMMAND = GIT_CHANGED_PATHS_ARGS.DIFF;
const GIT_CACHED_FLAG = GIT_CHANGED_PATHS_ARGS.CACHED;
const GIT_LS_FILES_COMMAND = GIT_CHANGED_PATHS_ARGS.LS_FILES;
const GIT_OTHERS_FLAG = GIT_CHANGED_PATHS_ARGS.OTHERS;
const GIT_EXCLUDE_STANDARD_FLAG = GIT_CHANGED_PATHS_ARGS.EXCLUDE_STANDARD;
const GIT_NAME_STATUS_FLAG = GIT_CHANGED_PATHS_ARGS.NAME_STATUS;
const GIT_NULL_DELIMITED_FLAG = GIT_CHANGED_PATHS_ARGS.NULL_DELIMITED;
const GIT_RANGE_SEPARATOR = "..";
const GIT_NULL_RECORD_SEPARATOR = "\0";
const GIT_RENAME_STATUS = "R100";
const GIT_ADDED_STATUS = "A";

function productPath(segment: string): string {
  return `${SOURCE_ROOT}${PATH_SEPARATOR}${segment}${SOURCE_EXTENSION}`;
}

function renamedPath(path: string): string {
  return `${path}${RENAMED_PATH_SUFFIX}`;
}

function copiedPath(path: string): string {
  return `${path}${COPY_PATH_SUFFIX}${SOURCE_EXTENSION}`;
}

export function nulRecord(fields: readonly string[]): string {
  return `${fields.join(GIT_NULL_RECORD_SEPARATOR)}${GIT_NULL_RECORD_SEPARATOR}`;
}

export function nameStatusRecord(status: string, paths: readonly string[]): string {
  return nulRecord([status, ...paths]);
}

function comparePaths(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function uniqueSorted(paths: readonly string[]): readonly string[] {
  return [...new Set(paths)].sort(comparePaths);
}

export function registerGitUtilityConformanceTests(): void {
  describe("git utility changed-path conformance", () => {
    const trackedPath = productPath(SOURCE_ROOT);
    const secondaryPath = copiedPath(trackedPath);
    const movedPath = renamedPath(trackedPath);

    it("matches git for a committed range", async () => {
      const git = createRecordingGitRunner({
        commands: [{
          args: [
            GIT_DIFF_COMMAND,
            GIT_NAME_STATUS_FLAG,
            GIT_NULL_DELIMITED_FLAG,
            `${BASE_REF}${GIT_RANGE_SEPARATOR}${HEAD_REF}`,
          ],
          exitCode: 0,
          stdout: nameStatusRecord(GIT_RENAME_STATUS, [trackedPath, movedPath]),
          stderr: "",
        }],
      });

      await expect(changedPathsForCommittedRange({
        productDir: PRODUCT_DIR,
        base: BASE_REF,
        head: HEAD_REF,
        git,
      })).resolves.toEqual(uniqueSorted([trackedPath, movedPath]));
    });

    it("matches git for a staged comparison", async () => {
      const git = createRecordingGitRunner({
        commands: [{
          args: [
            GIT_DIFF_COMMAND,
            GIT_CACHED_FLAG,
            GIT_NAME_STATUS_FLAG,
            GIT_NULL_DELIMITED_FLAG,
            BASE_REF,
          ],
          exitCode: 0,
          stdout: [
            nameStatusRecord(GIT_MODIFY_STATUS_EXAMPLE, [trackedPath]),
            nameStatusRecord(GIT_ADDED_STATUS, [secondaryPath]),
          ].join(""),
          stderr: "",
        }],
      });

      await expect(changedPathsForStagedComparison({
        productDir: PRODUCT_DIR,
        base: BASE_REF,
        git,
      })).resolves.toEqual(uniqueSorted([trackedPath, secondaryPath]));
    });

    it("matches git for a worktree comparison", async () => {
      const git = createRecordingGitRunner({
        commands: [
          {
            args: [GIT_DIFF_COMMAND, GIT_NAME_STATUS_FLAG, GIT_NULL_DELIMITED_FLAG, BASE_REF],
            exitCode: 0,
            stdout: nameStatusRecord(GIT_MODIFY_STATUS_EXAMPLE, [trackedPath]),
            stderr: "",
          },
          {
            args: [GIT_LS_FILES_COMMAND, GIT_OTHERS_FLAG, GIT_EXCLUDE_STANDARD_FLAG, GIT_NULL_DELIMITED_FLAG],
            exitCode: 0,
            stdout: nulRecord([secondaryPath]),
            stderr: "",
          },
        ],
      });

      await expect(changedPathsForWorktreeComparison({
        productDir: PRODUCT_DIR,
        base: BASE_REF,
        git,
      })).resolves.toEqual(uniqueSorted([trackedPath, secondaryPath]));
    });

    it("matches git for a dirty worktree", async () => {
      const git = createRecordingGitRunner({
        commands: [
          {
            args: [GIT_DIFF_COMMAND, GIT_NAME_STATUS_FLAG, GIT_NULL_DELIMITED_FLAG],
            exitCode: 0,
            stdout: nameStatusRecord(GIT_MODIFY_STATUS_EXAMPLE, [trackedPath]),
            stderr: "",
          },
          {
            args: [GIT_LS_FILES_COMMAND, GIT_OTHERS_FLAG, GIT_EXCLUDE_STANDARD_FLAG, GIT_NULL_DELIMITED_FLAG],
            exitCode: 0,
            stdout: nulRecord([movedPath]),
            stderr: "",
          },
        ],
      });

      await expect(changedPathsForDirtyWorktree({
        productDir: PRODUCT_DIR,
        git,
      })).resolves.toEqual(uniqueSorted([trackedPath, movedPath]));
    });

    it("matches git for untracked paths", async () => {
      const git = createRecordingGitRunner({
        commands: [{
          args: [GIT_LS_FILES_COMMAND, GIT_OTHERS_FLAG, GIT_EXCLUDE_STANDARD_FLAG, GIT_NULL_DELIMITED_FLAG],
          exitCode: 0,
          stdout: nulRecord([secondaryPath]),
          stderr: "",
        }],
      });

      await expect(untrackedProductPaths({
        productDir: PRODUCT_DIR,
        git,
      })).resolves.toEqual([secondaryPath]);
    });

    it("reports tracked dirty-worktree failures with git stderr", async () => {
      const git = createRecordingGitRunner({
        commands: [{
          args: [GIT_DIFF_COMMAND, GIT_NAME_STATUS_FLAG, GIT_NULL_DELIMITED_FLAG],
          exitCode: 1,
          stdout: "",
          stderr: TRACKED_ERROR,
        }],
      });

      await expect(changedPathsForDirtyWorktree({
        productDir: PRODUCT_DIR,
        git,
      })).rejects.toThrow(TRACKED_ERROR);
    });

    it("reports untracked dirty-worktree failures with git stderr", async () => {
      const git = createRecordingGitRunner({
        commands: [
          {
            args: [GIT_DIFF_COMMAND, GIT_NAME_STATUS_FLAG, GIT_NULL_DELIMITED_FLAG],
            exitCode: 0,
            stdout: nameStatusRecord(GIT_MODIFY_STATUS_EXAMPLE, [trackedPath]),
            stderr: "",
          },
          {
            args: [GIT_LS_FILES_COMMAND, GIT_OTHERS_FLAG, GIT_EXCLUDE_STANDARD_FLAG, GIT_NULL_DELIMITED_FLAG],
            exitCode: 1,
            stdout: "",
            stderr: UNTRACKED_ERROR,
          },
        ],
      });

      await expect(changedPathsForDirtyWorktree({
        productDir: PRODUCT_DIR,
        git,
      })).rejects.toThrow(UNTRACKED_ERROR);
    });
  });
}

export function registerGitUtilityPropertyTests(): void {
  describe("git utility name-status properties", () => {
    it("preserves whitespace in NUL-delimited path fields", () => {
      assertProperty(
        arbitraryWhitespaceNameStatusRecord(),
        ({ status, pathSegments }) => {
          const paths = pathSegments.map(productPath);
          expect(pathsFromNameStatus(nameStatusRecord(status, paths))).toEqual(uniqueSorted(paths));
        },
        { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
      );
    });

    it("includes every path named by rename and copy records", async () => {
      await assertProperty(
        arbitraryRenameCopyRecords(),
        ({ renameStatus, copyStatus, sourceSegment, renamedSegment, copiedSegment }) => {
          const source = productPath(sourceSegment);
          const renamed = productPath(renamedSegment);
          const copied = productPath(copiedSegment);

          expect(pathsFromNameStatus([
            nameStatusRecord(renameStatus, [source, renamed]),
            nameStatusRecord(copyStatus, [source, copied]),
          ].join(""))).toEqual(uniqueSorted([source, copied, renamed]));
        },
        { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
      );
    });
  });
}
