/**
 * The environment draft tests run in: a draft store over a repository with its main worktree and
 * one linked worktree. `withInMemoryChangeDraftEnv` holds the repository in memory, with scripted
 * git answers, for level 1. `withChangeDraftRepository` owns the lifecycle of a real temporary
 * repository for level 2 and reaches the file system and git only through the primitives its
 * caller passes, so a level-1 test imports this module without reaching either.
 *
 * @module testing/harnesses/change-drafts
 */

import { basename, dirname, join, normalize, resolve } from "node:path";

import { createChangeDraftStore } from "@/lib/change-drafts";
import {
  CHANGE_DRAFT,
  type ChangeDraftDependencies,
  type ChangeDraftDescriptor,
  type ChangeDraftFileSystem,
  type ChangeDraftStats,
  type ChangeDraftStore,
  generateUuidV7,
  RETIRED_CHANGE_DRAFT_DIRECTORY,
} from "@/lib/change-drafts/contract";
import { GIT_COMMON_DIR_ARGS, GIT_DIR_BASENAME, GIT_SHOW_TOPLEVEL_ARGS, type GitDependencies } from "@/lib/git/root";
import {
  branchScopesDir,
  changesScopeDir,
  ERROR_CODE_FILE_EXISTS,
  ERROR_CODE_NOT_FOUND,
  STATE_STORE_SCOPE_PATH,
} from "@/lib/state-store";
import { POSIX_PERMISSION } from "@testing/generators/change-drafts";
import { GIT_TEST_FLAGS, GIT_TEST_OUTPUT, GIT_TEST_SUBCOMMANDS } from "@testing/harnesses/git-test-vocabulary";
import { FILE_TREE_ERROR_CODE } from "@testing/harnesses/test-environment/in-memory-file-tree";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";

const DRAFT_TEMP_PREFIX = "spx-draft-";
/** The in-memory repository; it exists nowhere on disk, so a read that ignores the storage finds nothing. */
const IN_MEMORY_PRODUCT_DIR = "/in-memory-drafts";
const IN_MEMORY_AMBIENT_DIR = "/in-memory-drafts-ambient";
/**
 * The drafts location 21-draft-storage.pdr.md declares, written out here rather than composed
 * from the production scope constants, so a wrong constant moves the drafts away from this path.
 */
const DECLARED_DRAFTS_LAYOUT = ".spx/drafts";
const RETIRED_DRAFT_NAME = "retired.md";
const LINKED_WORKTREE_NAME = "linked";
const IGNORE_FILE = ".gitignore";
const FIXTURE_COMMIT_MESSAGE = "Create fixture";
const OUTSIDE_DIRECTORY = "outside";
const OUTSIDE_FILE = "outside.md";
/** A published Change record and a verification run record beside the drafts. */
const SHARED_RECORD_NAMES = { change: "published-change.json", branch: "main", run: "run-record.jsonl" } as const;
const GIT_EXIT_CODE = { SUCCESS: 0, NOT_IGNORED: 1 } as const;

/** The file operations a draft environment builds and reads a repository's state through. */
export interface DraftFiles {
  inspect(path: string): Promise<ChangeDraftStats>;
  readText(path: string): Promise<string>;
  /** Writes the file; a file that already stands there keeps its mode. */
  writeText(path: string, text: string, mode?: number): Promise<void>;
  list(path: string): Promise<string[]>;
  /** Creates the directory and each missing parent, each with the mode. */
  makeDirectories(path: string, mode: number): Promise<void>;
  setMode(path: string, mode: number): Promise<void>;
  link(target: string, path: string): Promise<void>;
}

export interface ChangeDraftEnv {
  readonly productDir: string;
  readonly draftsDir: string;
  readonly store: ChangeDraftStore;
  readonly dependencies: ChangeDraftDependencies;
  kindDir(kind: string): string;
  write(draft: ChangeDraftDescriptor, text: string): Promise<void>;
  read(draft: ChangeDraftDescriptor): Promise<string>;
  inspect(path: string): Promise<ChangeDraftStats>;
  readPath(path: string): Promise<string>;
  listPath(path: string): Promise<string[]>;
  setKindDirectoryMode(kind: string, mode: number): Promise<void>;
  makeVisibleToGit(): Promise<void>;
  obstructStorage(text: string): Promise<string>;
  addUnmanagedFile(kind: string, name: string, text: string): Promise<string>;
  addRetiredDraft(text: string): Promise<string>;
  addSharedRecords(text: string): Promise<string[]>;
  linkedWorktree(): Promise<{ productDir: string; store: ChangeDraftStore }>;
  symlinkStorage(): Promise<string>;
  symlinkDraft(kind: string, draftId: string, text: string): Promise<{ path: string; target: string }>;
  storeWith(dependencies: ChangeDraftDependencies): Promise<ChangeDraftStore>;
  placeDraft(kind: string, draftId: string): Promise<string>;
}

/** Where a draft environment's repository lives, and what changes it. */
interface DraftRepository {
  readonly productDir: string;
  readonly files: DraftFiles;
  readonly dependencies: ChangeDraftDependencies;
  /** Makes git publish the draft storage. */
  publishStorage(): Promise<void>;
  /** Adds the linked worktree at the directory. */
  addLinkedWorktree(linkedDir: string): Promise<void>;
}

async function createChangeDraftEnv(repository: DraftRepository): Promise<ChangeDraftEnv> {
  const { productDir, files, dependencies } = repository;
  const draftsDir = join(productDir, ...DECLARED_DRAFTS_LAYOUT.split("/"));
  const kindDir = (kind: string): string => join(draftsDir, kind);
  const draftPath = (kind: string, draftId: string): string =>
    join(kindDir(kind), `${draftId}${CHANGE_DRAFT.extension}`);
  const makeKindDirectory = (kind: string): Promise<void> =>
    files.makeDirectories(kindDir(kind), POSIX_PERMISSION.OWNER_ALL);
  const writeBelow = async (path: string, text: string): Promise<string> => {
    await files.makeDirectories(dirname(path), POSIX_PERMISSION.OWNER_ALL);
    await files.writeText(path, text);
    return path;
  };
  return {
    productDir,
    draftsDir,
    store: await createChangeDraftStore({ cwd: productDir, dependencies }),
    dependencies,
    kindDir,
    write: (draft, text) => files.writeText(draft.path, text),
    read: (draft) => files.readText(draft.path),
    inspect: (path) => files.inspect(path),
    readPath: (path) => files.readText(path),
    listPath: (path) => files.list(path),
    setKindDirectoryMode: async (kind, mode) => {
      await makeKindDirectory(kind);
      await files.setMode(kindDir(kind), mode);
    },
    makeVisibleToGit: () => repository.publishStorage(),
    obstructStorage: async (text) => {
      const path = join(productDir, STATE_STORE_SCOPE_PATH.SPX_DIR);
      await files.writeText(path, text);
      return path;
    },
    addUnmanagedFile: (kind, name, text) =>
      writeBelow(join(kindDir(kind), `notes-${name}${CHANGE_DRAFT.extension}`), text),
    addRetiredDraft: (text) =>
      writeBelow(
        join(
          productDir,
          STATE_STORE_SCOPE_PATH.SPX_DIR,
          STATE_STORE_SCOPE_PATH.WORKTREE_SCOPE,
          RETIRED_CHANGE_DRAFT_DIRECTORY,
          RETIRED_DRAFT_NAME,
        ),
        text,
      ),
    addSharedRecords: async (text) => [
      await writeBelow(join(changesScopeDir(productDir), SHARED_RECORD_NAMES.change), text),
      await writeBelow(join(branchScopesDir(productDir), SHARED_RECORD_NAMES.branch, SHARED_RECORD_NAMES.run), text),
    ],
    linkedWorktree: async () => {
      const linkedDir = join(productDir, LINKED_WORKTREE_NAME);
      await repository.addLinkedWorktree(linkedDir);
      return { productDir: linkedDir, store: await createChangeDraftStore({ cwd: linkedDir, dependencies }) };
    },
    symlinkStorage: async () => {
      const target = join(productDir, OUTSIDE_DIRECTORY);
      await files.makeDirectories(target, POSIX_PERMISSION.OWNER_ALL);
      await files.link(target, join(productDir, STATE_STORE_SCOPE_PATH.SPX_DIR));
      return target;
    },
    symlinkDraft: async (kind, draftId, text) => {
      const target = join(productDir, OUTSIDE_FILE);
      const path = draftPath(kind, draftId);
      await makeKindDirectory(kind);
      await files.writeText(target, text);
      await files.link(target, path);
      return { path, target };
    },
    storeWith: (storeDependencies) => createChangeDraftStore({ cwd: productDir, dependencies: storeDependencies }),
    placeDraft: async (kind, draftId) => {
      const path = draftPath(kind, draftId);
      await makeKindDirectory(kind);
      await files.writeText(path, "", CHANGE_DRAFT.fileMode);
      return path;
    },
  };
}

/** What the lifecycle of a real temporary repository needs from the file system and git. */
export interface DraftRepositoryPrimitives {
  /** Runs the callback with a fresh directory and removes the directory afterwards. */
  withDirectory<T>(prefix: string, callback: (directory: string) => Promise<T>): Promise<T>;
  readonly files: DraftFiles;
  readonly dependencies: ChangeDraftDependencies;
  /** Runs one git command in the directory, and fails when git does. */
  git(directory: string, args: readonly string[]): Promise<void>;
}

/** Creates a real temporary repository, runs the callback over it and removes it. */
export function withChangeDraftRepository<T>(
  primitives: DraftRepositoryPrimitives,
  callback: (env: ChangeDraftEnv) => Promise<T>,
): Promise<T> {
  const { files, dependencies, git } = primitives;
  return primitives.withDirectory(DRAFT_TEMP_PREFIX, async (productDir) => {
    const ignorePath = join(productDir, IGNORE_FILE);
    await git(productDir, [GIT_TEST_SUBCOMMANDS.INIT, GIT_TEST_FLAGS.QUIET]);
    await files.writeText(ignorePath, `${STATE_STORE_SCOPE_PATH.SPX_DIR}/\n/${LINKED_WORKTREE_NAME}/\n`);
    const env = await createChangeDraftEnv({
      productDir,
      files,
      dependencies,
      publishStorage: () =>
        files.writeText(ignorePath, `!${STATE_STORE_SCOPE_PATH.SPX_DIR}/\n!${STATE_STORE_SCOPE_PATH.SPX_DIR}/**\n`),
      addLinkedWorktree: async (linkedDir) => {
        await git(productDir, [GIT_TEST_SUBCOMMANDS.ADD, IGNORE_FILE]);
        await git(productDir, [
          GIT_TEST_SUBCOMMANDS.COMMIT,
          GIT_TEST_FLAGS.QUIET,
          GIT_TEST_FLAGS.COMMIT_MESSAGE,
          FIXTURE_COMMIT_MESSAGE,
        ]);
        await git(productDir, [
          GIT_TEST_SUBCOMMANDS.WORKTREE,
          GIT_TEST_SUBCOMMANDS.ADD,
          GIT_TEST_FLAGS.QUIET,
          GIT_TEST_FLAGS.DETACH,
          linkedDir,
        ]);
      },
    });
    return callback(env);
  });
}

/** Runs the callback over a repository held in memory, whose git answers are scripted. */
export async function withInMemoryChangeDraftEnv<T>(callback: (env: ChangeDraftEnv) => Promise<T>): Promise<T> {
  const productDir = IN_MEMORY_PRODUCT_DIR;
  const storage = createInMemoryDraftStorage(productDir);
  let published = false;
  const env = await createChangeDraftEnv({
    productDir,
    files: storage.files,
    dependencies: {
      fs: storage.fileSystem,
      git: scriptDraftRepository(productDir, () => published),
      generateId: () => generateUuidV7(),
    },
    publishStorage: async () => {
      published = true;
    },
    addLinkedWorktree: (linkedDir) => storage.files.makeDirectories(linkedDir, POSIX_PERMISSION.OWNER_ALL),
  });
  return callback(env);
}

/** Runs the callback over two distinct repositories sharing one in-memory file tree and scripted git runner. */
export async function withInMemoryChangeDraftEnvPair<T>(
  callback: (primary: ChangeDraftEnv, ambient: ChangeDraftEnv) => Promise<T>,
): Promise<T> {
  const storage = createInMemoryDraftStorage(IN_MEMORY_PRODUCT_DIR);
  await storage.files.makeDirectories(IN_MEMORY_AMBIENT_DIR, POSIX_PERMISSION.OWNER_ALL);
  let primaryPublished = false;
  let ambientPublished = false;
  const git = scriptDraftRepositories([
    { productDir: IN_MEMORY_PRODUCT_DIR, published: () => primaryPublished },
    { productDir: IN_MEMORY_AMBIENT_DIR, published: () => ambientPublished },
  ]);
  const sharedDependencies: ChangeDraftDependencies = {
    fs: storage.fileSystem,
    git,
    generateId: () => generateUuidV7(),
  };
  const primary = await createChangeDraftEnv({
    productDir: IN_MEMORY_PRODUCT_DIR,
    files: storage.files,
    dependencies: sharedDependencies,
    publishStorage: async () => {
      primaryPublished = true;
    },
    addLinkedWorktree: (linkedDir) => storage.files.makeDirectories(linkedDir, POSIX_PERMISSION.OWNER_ALL),
  });
  const ambient = await createChangeDraftEnv({
    productDir: IN_MEMORY_AMBIENT_DIR,
    files: storage.files,
    dependencies: sharedDependencies,
    publishStorage: async () => {
      ambientPublished = true;
    },
    addLinkedWorktree: (linkedDir) => storage.files.makeDirectories(linkedDir, POSIX_PERMISSION.OWNER_ALL),
  });
  return callback(primary, ambient);
}

interface ScriptedDraftRepoSpec {
  readonly productDir: string;
  readonly published: () => boolean;
}

function scriptDraftRepositories(repos: readonly ScriptedDraftRepoSpec[]): GitDependencies {
  const succeed = (args: readonly string[], stdout: string) => ({
    args,
    exitCode: GIT_EXIT_CODE.SUCCESS,
    stdout,
    stderr: "",
  });
  const findRepo = (cwd?: string): ScriptedDraftRepoSpec => {
    if (cwd !== undefined) {
      for (const repo of repos) {
        if (cwd === repo.productDir || cwd.startsWith(`${repo.productDir}/`)) {
          return repo;
        }
      }
    }
    return repos[0];
  };
  return {
    execa: (command, args, options) => {
      const repo = findRepo(options?.cwd);
      const linkedDir = join(repo.productDir, LINKED_WORKTREE_NAME);
      return createRecordingGitRunner({
        commands: [
          succeed(GIT_SHOW_TOPLEVEL_ARGS, options?.cwd === linkedDir ? linkedDir : repo.productDir),
          succeed(GIT_COMMON_DIR_ARGS, join(repo.productDir, GIT_DIR_BASENAME)),
          succeed(
            [GIT_TEST_SUBCOMMANDS.REV_PARSE, GIT_TEST_FLAGS.IS_INSIDE_WORK_TREE],
            GIT_TEST_OUTPUT.IS_INSIDE_WORK_TREE_TRUE,
          ),
          {
            args: [
              GIT_TEST_SUBCOMMANDS.CHECK_IGNORE,
              GIT_TEST_FLAGS.QUIET,
              GIT_TEST_FLAGS.PATHSPEC_SEPARATOR,
              ...args.slice(-1),
            ],
            exitCode: repo.published() ? GIT_EXIT_CODE.NOT_IGNORED : GIT_EXIT_CODE.SUCCESS,
            stdout: "",
            stderr: "",
          },
        ],
      }).execa(command, args, options);
    },
  };
}

/**
 * The git answers of a repository with one linked worktree: each worktree answers its own root, both
 * answer the main worktree's common directory, and git ignores a path until the storage is published.
 */
function scriptDraftRepository(productDir: string, published: () => boolean): GitDependencies {
  return scriptDraftRepositories([{ productDir, published }]);
}

const STORAGE_ENTRY = { FILE: "file", DIRECTORY: "directory", LINK: "link" } as const;

type StorageEntry =
  | { readonly type: typeof STORAGE_ENTRY.FILE; readonly mode: number; readonly text: string }
  | { readonly type: typeof STORAGE_ENTRY.DIRECTORY; readonly mode: number }
  | { readonly type: typeof STORAGE_ENTRY.LINK; readonly mode: number; readonly target: string };

/** Draft storage held in memory: the port the capability stores drafts through, and the one a test builds state through. */
interface InMemoryDraftStorage {
  readonly fileSystem: ChangeDraftFileSystem;
  readonly files: DraftFiles;
}

/** Storage that holds the root directory alone; files, directories and links behave as on the real file system. */
function createInMemoryDraftStorage(root: string): InMemoryDraftStorage {
  const entries = new Map<string, StorageEntry>();

  function fail(code: string, operation: string, path: string): never {
    throw Object.assign(new Error(`${code}: ${operation} '${path}'`), { code, path, syscall: operation });
  }

  /** The path of the entry itself, with every link above it followed. */
  function entryPath(path: string): string {
    const normalized = normalize(path);
    const parent = dirname(normalized);
    return parent === normalized ? normalized : join(followed(parent), basename(normalized));
  }

  /** The path with every link it traverses followed, the last component included. */
  function followed(path: string): string {
    const at = entryPath(path);
    const entry = entries.get(at);
    return entry?.type === STORAGE_ENTRY.LINK ? followed(resolve(dirname(at), entry.target)) : at;
  }

  function requireDirectory(at: string, operation: string): void {
    const entry = entries.get(at);
    if (entry === undefined) fail(ERROR_CODE_NOT_FOUND, operation, at);
    if (entry.type !== STORAGE_ENTRY.DIRECTORY) fail(FILE_TREE_ERROR_CODE.NOT_A_DIRECTORY, operation, at);
  }

  function requireEntry(at: string, operation: string): StorageEntry {
    return entries.get(at) ?? fail(ERROR_CODE_NOT_FOUND, operation, at);
  }

  function add(path: string, operation: string, entry: StorageEntry): void {
    const at = entryPath(path);
    requireDirectory(dirname(at), operation);
    if (entries.has(at)) fail(ERROR_CODE_FILE_EXISTS, operation, path);
    entries.set(at, entry);
  }

  function makeDirectories(path: string, mode: number): void {
    const at = followed(path);
    if (entries.has(at)) {
      requireDirectory(at, "mkdir");
      return;
    }
    if (dirname(at) !== at) makeDirectories(dirname(at), mode);
    entries.set(at, { type: STORAGE_ENTRY.DIRECTORY, mode });
  }

  async function inspect(path: string): Promise<ChangeDraftStats> {
    const { type, mode } = requireEntry(entryPath(path), "lstat");
    return {
      mode,
      isFile: () => type === STORAGE_ENTRY.FILE,
      isDirectory: () => type === STORAGE_ENTRY.DIRECTORY,
      isSymbolicLink: () => type === STORAGE_ENTRY.LINK,
    };
  }

  async function list(path: string): Promise<string[]> {
    const at = followed(path);
    requireDirectory(at, "scandir");
    return [...entries.keys()].filter((entry) => entry !== at && dirname(entry) === at).map((entry) => basename(entry));
  }

  makeDirectories(root, POSIX_PERMISSION.OWNER_ALL);

  return {
    fileSystem: {
      inspect,
      list,
      makeDirectory: async (path, mode) => add(path, "mkdir", { type: STORAGE_ENTRY.DIRECTORY, mode }),
      openExclusive: async (path, mode) => {
        add(path, "open", { type: STORAGE_ENTRY.FILE, mode, text: "" });
        return { close: async () => {} };
      },
      remove: async (path) => {
        const at = entryPath(path);
        if (requireEntry(at, "unlink").type === STORAGE_ENTRY.DIRECTORY) {
          fail(FILE_TREE_ERROR_CODE.IS_A_DIRECTORY, "unlink", path);
        }
        entries.delete(at);
      },
    },
    files: {
      inspect,
      list,
      readText: async (path) => {
        const entry = requireEntry(followed(path), "open");
        return entry.type === STORAGE_ENTRY.FILE
          ? entry.text
          : fail(FILE_TREE_ERROR_CODE.IS_A_DIRECTORY, "read", path);
      },
      writeText: async (path, text, mode = POSIX_PERMISSION.OWNER_READ_WRITE) => {
        const at = followed(path);
        requireDirectory(dirname(at), "open");
        entries.set(at, { type: STORAGE_ENTRY.FILE, mode: entries.get(at)?.mode ?? mode, text });
      },
      makeDirectories: async (path, mode) => makeDirectories(path, mode),
      setMode: async (path, mode) => {
        const at = followed(path);
        entries.set(at, { ...requireEntry(at, "chmod"), mode });
      },
      link: async (target, path) =>
        add(path, "symlink", { type: STORAGE_ENTRY.LINK, mode: POSIX_PERMISSION.OWNER_ALL, target }),
    },
  };
}

export function collidingDraftDependencies(env: ChangeDraftEnv, draftId: string): ChangeDraftDependencies {
  return { ...env.dependencies, generateId: () => draftId };
}

export function fixedIdDependencies(env: ChangeDraftEnv, ids: readonly string[]): ChangeDraftDependencies {
  let index = 0;
  return {
    ...env.dependencies,
    generateId: () => {
      const id = ids[index];
      index += 1;
      return id;
    },
  };
}

// Failure simulation: retain the storage's exclusive open and cleanup, fail when the new file closes.
export function failingDraftCloseDependencies(env: ChangeDraftEnv): ChangeDraftDependencies {
  return {
    ...env.dependencies,
    fs: {
      ...env.dependencies.fs,
      openExclusive: async (path, mode) => {
        const file = await env.dependencies.fs.openExclusive(path, mode);
        return {
          close: async () => {
            await file.close();
            throw new Error(`Injected close failure at ${path}`);
          },
        };
      },
    },
  };
}

/** The fields a UUID string carries, read by position; the executed test judges them. */
export interface UuidFields {
  readonly hex: string;
  readonly versionNibble: number;
  readonly variantBits: number;
  readonly timestampMs: number;
}

const UUID_LAYOUT = { timestampDigits: 12, versionDigit: 12, variantDigit: 16, variantShift: 2, radix: 16 } as const;

export function uuidFields(id: string): UuidFields {
  const hex = id.replaceAll("-", "");
  return {
    hex,
    versionNibble: Number.parseInt(hex.charAt(UUID_LAYOUT.versionDigit), UUID_LAYOUT.radix),
    variantBits: Number.parseInt(hex.charAt(UUID_LAYOUT.variantDigit), UUID_LAYOUT.radix) >> UUID_LAYOUT.variantShift,
    timestampMs: Number.parseInt(hex.slice(0, UUID_LAYOUT.timestampDigits), UUID_LAYOUT.radix),
  };
}

/** The code point of each character of a text, in order. */
export function codePoints(text: string): number[] {
  return [...text].map((character) => character.codePointAt(0) ?? 0);
}
