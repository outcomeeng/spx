/**
 * Real-filesystem harness for verification-input evidence: a temporary Git worktree whose files,
 * directories, symbolic links, and permissions the caller arranges, with observations of the tree
 * before and after an inspection. It returns observations and handles, never verdicts.
 */
import { execa } from "execa";
import { appendFile, chmod, mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";

import { GIT_DIR_BASENAME } from "@/lib/git/root";
import { inspectVerificationInput } from "@/lib/verification-input";
import { referenceSha256 } from "@testing/generators/verification-input";
import { GIT_TEST_COMMAND, GIT_TEST_FLAGS, GIT_TEST_SUBCOMMANDS } from "@testing/harnesses/git-test-constants";
import { type VerificationInputEnv, WORKTREE_ENTRY } from "@testing/harnesses/verification-input/environment";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

const TEMP_PREFIX = "spx-verification-input-";
const GIT_INIT_ARGS = [GIT_TEST_SUBCOMMANDS.INIT, GIT_TEST_FLAGS.QUIET] as const;
const GIT_ADD_ARGS = [GIT_TEST_SUBCOMMANDS.ADD, GIT_TEST_FLAGS.PATHSPEC_SEPARATOR] as const;
const UNREADABLE_MODE = "000";
const GITIGNORE_FILE = ".gitignore";
const OUTSIDE_DIRECTORY_PREFIX = "spx-verification-input-outside-";

async function walk(root: string, relative: string, entries: Map<string, string>): Promise<void> {
  const directory = join(root, relative);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const child = relative === "" ? entry.name : `${relative}/${entry.name}`;
    if (child === GIT_DIR_BASENAME) continue;
    if (entry.isDirectory()) {
      entries.set(child, WORKTREE_ENTRY.DIRECTORY);
      await walk(root, child, entries);
    } else if (entry.isFile()) {
      entries.set(child, referenceSha256(await readFile(join(root, child))));
    } else {
      entries.set(child, WORKTREE_ENTRY.OTHER);
    }
  }
}

/** Builds the worktree and the directory outside it, and removes both when the callback settles. */
export async function withVerificationInputEnv<T>(
  callback: (env: VerificationInputEnv) => Promise<T>,
): Promise<T> {
  return withTempDir(TEMP_PREFIX, async (root) =>
    withTempDir(OUTSIDE_DIRECTORY_PREFIX, async (outsideDir) => {
      await execa(GIT_TEST_COMMAND, [...GIT_INIT_ARGS], { cwd: root });
      const env: VerificationInputEnv = {
        root,
        outsideDir,
        async writeFile(relativePath, bytes) {
          const absolute = join(root, relativePath);
          await mkdir(dirname(absolute), { recursive: true });
          await writeFile(absolute, bytes);
          return absolute;
        },
        async makeDirectory(relativePath) {
          const absolute = join(root, relativePath);
          await mkdir(absolute, { recursive: true });
          return absolute;
        },
        async symlink(target, relativeLinkPath) {
          const absolute = join(root, relativeLinkPath);
          await mkdir(dirname(absolute), { recursive: true });
          await symlink(target, absolute);
          return absolute;
        },
        async makeUnreadable(relativePath) {
          await chmod(join(root, relativePath), UNREADABLE_MODE);
        },
        async writeOutside(name, bytes) {
          const absolute = join(outsideDir, name);
          await writeFile(absolute, bytes);
          return absolute;
        },
        async ignore(relativePath) {
          await appendFile(join(root, GITIGNORE_FILE), `${relativePath}\n`);
        },
        async track(relativePath) {
          await execa(GIT_TEST_COMMAND, [...GIT_ADD_ARGS, relativePath], { cwd: root });
        },
        relativeFromRoot(absolutePath) {
          return relative(root, absolutePath);
        },
        async snapshot() {
          const entries = new Map<string, string>();
          await walk(root, "", entries);
          return entries;
        },
        async inspect(operand, invocationDir = root) {
          return inspectVerificationInput({ operand, invocationDir, worktreeRoot: root });
        },
      };
      return callback(env);
    }));
}
