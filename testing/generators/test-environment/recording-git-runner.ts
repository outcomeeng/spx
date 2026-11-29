/**
 * Generator of scripted repository states and of the git commands a caller runs against them.
 *
 * @module generators/test-environment/recording-git-runner
 */

import * as fc from "fast-check";

import { compareCodeUnits } from "@testing/generators/test-environment/in-memory-file-tree";

import type { GitRepositoryState, ScriptedGitCommand } from "@testing/harnesses/test-environment/recording-git-runner";

const MAX_COMMANDS = 6;
const MAX_ARGS = 4;
const MAX_CALLS = 10;
const MAX_EXIT_CODE = 128;
const TOKEN = fc.stringMatching(/^-{0,2}[a-z][a-z0-9-]{0,11}$/);
const PATH_ROOT = "/tmp";

const arbitraryScriptedCommand: fc.Arbitrary<ScriptedGitCommand> = fc.record({
  args: fc.array(TOKEN, { minLength: 1, maxLength: MAX_ARGS }),
  exitCode: fc.integer({ min: 0, max: MAX_EXIT_CODE }),
  stdout: fc.string(),
  stderr: fc.string(),
});

/** Repository states whose scripted commands differ in their arguments. */
export function arbitraryGitRepositoryState(): fc.Arbitrary<GitRepositoryState> {
  return fc
    .uniqueArray(arbitraryScriptedCommand, {
      minLength: 1,
      maxLength: MAX_COMMANDS,
      selector: ({ args }) => JSON.stringify(args),
    })
    .map((commands) => ({ commands }));
}

/** A repository state and a sequence of its scripted commands, each run from a working directory. */
export function arbitraryScriptedGitCalls(): fc.Arbitrary<{
  readonly state: GitRepositoryState;
  readonly calls: readonly { readonly command: ScriptedGitCommand; readonly cwd: string }[];
}> {
  return arbitraryGitRepositoryState().chain((state) =>
    fc
      .array(
        fc.record({
          command: fc.constantFrom(...state.commands),
          cwd: fc.array(TOKEN.filter((token) => !token.startsWith("-")), { minLength: 1, maxLength: MAX_ARGS })
            .map((segments) => [PATH_ROOT, ...segments].join("/")),
        }),
        { maxLength: MAX_CALLS },
      )
      .map((calls) => ({ state, calls }))
  );
}

/** One commit of a generated repository: its subject and the files it writes. */
export type RepositoryCommit = {
  readonly subject: string;
  readonly files: Readonly<Record<string, string>>;
};

/** A generated repository: its branch and its commits, oldest first. */
export type RepositoryHistory = {
  readonly branch: string;
  readonly commits: readonly RepositoryCommit[];
};

const MAX_COMMITS = 4;
const MAX_FILES_PER_COMMIT = 3;
const REPOSITORY_PATHS = ["README.md", "docs/guide.md", "src/main.ts", "src/util.ts"] as const;
const SUBJECT = fc.stringMatching(/^[A-Za-z][A-Za-z0-9 ]{0,30}[A-Za-z0-9]$/);
const LINE = fc.stringMatching(/^[ -~]{0,30}$/);
const BRANCH = fc.stringMatching(/^[a-z][a-z0-9-]{1,11}$/);
const LINE_BREAK = "\n";
const HEAD = "HEAD";

/** Repository histories of one branch whose commits each write at least one file. */
export function arbitraryRepositoryHistory(): fc.Arbitrary<RepositoryHistory> {
  return fc.record({
    branch: BRANCH,
    commits: fc.array(
      fc.record({
        subject: SUBJECT,
        files: fc.dictionary(fc.constantFrom(...REPOSITORY_PATHS), fc.array(LINE, { minLength: 1, maxLength: 3 }), {
          minKeys: 1,
          maxKeys: MAX_FILES_PER_COMMIT,
        }).map((files) =>
          Object.fromEntries(
            Object.entries(files).map(([path, lines]) => [path, `${lines.join(LINE_BREAK)}${LINE_BREAK}`]),
          )
        ),
      }),
      { minLength: 1, maxLength: MAX_COMMITS },
    ),
  });
}

/** The files the last commit of the history leaves, by path. */
export function repositoryTree(history: RepositoryHistory): Readonly<Record<string, string>> {
  return Object.assign({}, ...history.commits.map(({ files }) => files)) as Record<string, string>;
}

function answer(args: readonly string[], stdout: string): ScriptedGitCommand {
  return { args, exitCode: 0, stdout, stderr: "" };
}

function withoutFinalLineBreak(text: string): string {
  return text.endsWith(LINE_BREAK) ? text.slice(0, -LINE_BREAK.length) : text;
}

/**
 * The repository state that answers the read commands of a history as git answers them on a clone
 * whose branch holds that history: its subjects, commit count, files, each file's text and its branch.
 */
export function repositoryStateOfHistory(history: RepositoryHistory): GitRepositoryState {
  const tree = repositoryTree(history);
  const paths = Object.keys(tree).sort(compareCodeUnits);
  return {
    commands: [
      answer(["log", "--format=%s"], history.commits.map(({ subject }) => subject).reverse().join(LINE_BREAK)),
      answer(["rev-list", "--count", HEAD], String(history.commits.length)),
      answer(["ls-tree", "-r", "--name-only", HEAD], paths.join(LINE_BREAK)),
      answer(["rev-parse", "--abbrev-ref", HEAD], history.branch),
      ...paths.map((path) => answer(["show", `${HEAD}:${path}`], withoutFinalLineBreak(tree[path]))),
    ],
  };
}

/** A repository state and git arguments it does not script. */
export function arbitraryUnscriptedGitCommand(): fc.Arbitrary<{
  readonly state: GitRepositoryState;
  readonly args: readonly string[];
}> {
  return fc
    .record({ state: arbitraryGitRepositoryState(), args: fc.array(TOKEN, { minLength: 1, maxLength: MAX_ARGS }) })
    .filter(({ state, args }) =>
      !state.commands.some((command) => JSON.stringify(command.args) === JSON.stringify(args))
    );
}
