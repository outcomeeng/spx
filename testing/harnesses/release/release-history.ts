/**
 * A product's release history held in memory: its commits and release tags, and a git runner that
 * answers the commands release data is computed with from them, so a level-1 test computes release
 * data without a repository.
 *
 * @module testing/harnesses/release/release-history
 */

import fc from "fast-check";

import {
  COMMIT_FIELD_SEPARATOR,
  COMMIT_LOG_FORMAT,
  EMPTY_LOG_FORMAT,
  GIT_RELEASE_FLAG,
  GIT_RELEASE_SUBCOMMAND,
  type GitCommit,
  LINE_SEPARATOR,
  RELEASE_TAG_GLOB,
} from "@/lib/git/release";
import { GIT_ROOT_COMMAND, type GitDependencies } from "@/lib/git/root";
import { compareAsciiStrings } from "@/lib/state-store";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { arbitraryCommitSha } from "@testing/generators/session/handoff-base";
import {
  createRecordingGitRunner,
  type ScriptedGitCommand,
} from "@testing/harnesses/test-environment/recording-git-runner";

/** The product directory of an in-memory history; it exists nowhere on disk. */
const PRODUCT_DIR = "/in-memory-release";
/** The most commits one history holds. */
const COMMIT_CAPACITY = 16;
const GIT_EXIT_CODE = { SUCCESS: 0, FAILURE: 128 } as const;

/** One commit of a history: its message, and the paths it touches against its first parent. */
export interface ReleaseHistoryCommit {
  readonly subject: string;
  readonly body?: string;
  readonly paths: readonly string[];
  /** The commit's identity, drawn from the generator when absent. */
  readonly sha?: string;
}

/** The text `git log` emits for the commits under the commit log format. */
export function serializeCommits(commits: readonly GitCommit[]): string {
  const fields = commits.flatMap((commit) => [commit.sha, commit.subject, commit.body]);
  return `${fields.join(COMMIT_FIELD_SEPARATOR)}${COMMIT_FIELD_SEPARATOR}`;
}

/** The in-memory history, oldest commit first, with HEAD at the newest. */
export interface ReleaseHistory {
  readonly productDir: string;
  /** Adds the commit at HEAD and returns its identity. */
  commit(commit: ReleaseHistoryCommit): string;
  /** Puts the release tag on HEAD. */
  tag(name: string): void;
  /** The git runner that answers for the history as it stands. */
  git(): GitDependencies;
}

interface RecordedCommit extends GitCommit {
  readonly paths: readonly string[];
  readonly tags: string[];
}

function answer(args: readonly string[], stdout: string): ScriptedGitCommand {
  return { args, exitCode: GIT_EXIT_CODE.SUCCESS, stdout, stderr: "" };
}

/** The answers for a release at the commit at `index`: its identity, its tags, the prior tag, and what lies between. */
function releaseAnswers(commits: readonly RecordedCommit[], index: number): readonly ScriptedGitCommand[] {
  const { sha, tags } = commits[index];
  const priorIndex = commits.slice(0, index).map((commit) => commit.tags.length > 0).lastIndexOf(true);
  const priorTag = commits.at(priorIndex)?.tags.at(0);
  const anchored = priorIndex >= 0 && priorTag !== undefined;
  const range = anchored ? `${priorTag}..${sha}` : sha;
  const released = commits.slice(priorIndex + 1, index + 1).reverse();
  const describe = [
    GIT_RELEASE_SUBCOMMAND.DESCRIBE,
    GIT_RELEASE_FLAG.TAGS,
    GIT_RELEASE_FLAG.ABBREV_ZERO,
    GIT_RELEASE_FLAG.MATCH,
    RELEASE_TAG_GLOB,
    ...tags.flatMap((tag) => [GIT_RELEASE_FLAG.EXCLUDE, tag]),
    sha,
  ];
  return [
    ...[sha, ...tags].map((ref) => answer([GIT_ROOT_COMMAND.REV_PARSE, ref], sha)),
    answer(
      [GIT_RELEASE_SUBCOMMAND.TAG, GIT_RELEASE_FLAG.POINTS_AT, sha, GIT_RELEASE_FLAG.LIST, RELEASE_TAG_GLOB],
      tags.join(LINE_SEPARATOR),
    ),
    anchored
      ? answer(describe, priorTag)
      : { args: describe, exitCode: GIT_EXIT_CODE.FAILURE, stdout: "", stderr: "" },
    answer(
      [GIT_RELEASE_SUBCOMMAND.LOG, GIT_RELEASE_FLAG.NULL_TERMINATED, COMMIT_LOG_FORMAT, range],
      serializeCommits(released),
    ),
    answer(
      [
        GIT_RELEASE_SUBCOMMAND.LOG,
        GIT_RELEASE_FLAG.DIFF_MERGES_FIRST_PARENT,
        EMPTY_LOG_FORMAT,
        GIT_RELEASE_FLAG.NAME_ONLY,
        range,
      ],
      released.flatMap(({ paths }) => [...paths].sort(compareAsciiStrings)).join(LINE_SEPARATOR),
    ),
  ];
}

/** An in-memory history with no commit yet. */
export function createReleaseHistory(): ReleaseHistory {
  const shas = sampleGeneratedValue(
    fc.uniqueArray(arbitraryCommitSha(), { minLength: COMMIT_CAPACITY, maxLength: COMMIT_CAPACITY }),
  );
  const commits: RecordedCommit[] = [];
  const head = (): RecordedCommit => {
    const commit = commits.at(-1);
    if (commit === undefined) throw new Error("The release history holds no commit");
    return commit;
  };
  return {
    productDir: PRODUCT_DIR,
    commit({ subject, body = "", paths, sha = shas.at(commits.length) }) {
      if (sha === undefined) throw new Error(`A release history holds at most ${String(COMMIT_CAPACITY)} commits`);
      commits.push({ sha, subject, body, paths, tags: [] });
      return sha;
    },
    tag(name) {
      head().tags.push(name);
    },
    git: () =>
      createRecordingGitRunner({
        commands: [
          answer([GIT_ROOT_COMMAND.REV_PARSE, GIT_ROOT_COMMAND.HEAD], head().sha),
          ...commits.flatMap((_, index) => releaseAnswers(commits, index)),
        ],
      }),
  };
}
