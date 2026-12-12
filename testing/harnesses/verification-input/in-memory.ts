/**
 * The verification-input worktree held in memory for level-1 tests: its files, directories, symbolic
 * links, and unreadable files, served to an inspection through the file access it injects, and the
 * file listing Git gives. It returns observations and handles, never verdicts.
 *
 * @module harnesses/verification-input/in-memory
 */

import { posix } from "node:path";

import {
  inspectVerificationInput,
  type ListProductFiles,
  type VerificationInputFileAccess,
} from "@/lib/verification-input";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { referenceSha256 } from "@testing/generators/verification-input";
import { type VerificationInputEnv, WORKTREE_ENTRY } from "@testing/harnesses/verification-input/environment";

const ROOT_DIRECTORY = "/";
const OUTSIDE_DIRECTORY_SUFFIX = "-outside";
const FILE_ACCESS_ERROR_CODE = {
  NOT_FOUND: "ENOENT",
  PERMISSION_DENIED: "EACCES",
} as const;

type FileAccessErrorCode = (typeof FILE_ACCESS_ERROR_CODE)[keyof typeof FILE_ACCESS_ERROR_CODE];

function fileAccessError(code: FileAccessErrorCode, path: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: '${path}'`), { code, path });
}

/** An in-memory verification-input worktree together with the file-access and listing ports it injects into CLI handlers. */
export interface InMemoryVerificationInputHarness {
  readonly env: VerificationInputEnv;
  readonly fileAccess: VerificationInputFileAccess;
  readonly listFiles: ListProductFiles;
}

/** A worktree held in memory with its injectable file-access and file-listing ports. */
export function createInMemoryVerificationInputHarness(): InMemoryVerificationInputHarness {
  const root = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const outsideDir = `${root}${OUTSIDE_DIRECTORY_SUFFIX}`;
  const files = new Map<string, Uint8Array>();
  const directories = new Set<string>([ROOT_DIRECTORY]);
  const links = new Map<string, string>();
  const unreadable = new Set<string>();
  const ignored = new Set<string>();

  const addDirectory = (path: string): void => {
    for (let directory = path; !directories.has(directory); directory = posix.dirname(directory)) {
      directories.add(directory);
    }
  };
  addDirectory(root);
  addDirectory(outsideDir);

  const addFile = (path: string, bytes: Uint8Array | string): string => {
    addDirectory(posix.dirname(path));
    files.set(path, typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes);
    return path;
  };

  /** The path with each component that is a link replaced by what the link names, whatever exists there. */
  const followLinks = (path: string): string =>
    posix.normalize(path).split(posix.sep).filter((component) => component !== "").reduce((parent, component) => {
      const child = posix.join(parent, component);
      const target = links.get(child);
      return target === undefined ? child : followLinks(posix.resolve(parent, target));
    }, ROOT_DIRECTORY);

  const existing = (path: string): string => {
    const resolved = followLinks(path);
    if (!files.has(resolved) && !directories.has(resolved)) {
      throw fileAccessError(FILE_ACCESS_ERROR_CODE.NOT_FOUND, path);
    }
    return resolved;
  };

  const fileAccess: VerificationInputFileAccess = {
    realpath: async (path) => existing(path),
    isRegularFile: async (path) => files.has(existing(path)),
    readFile: async (path) => {
      const resolved = existing(path);
      const bytes = files.get(resolved);
      if (bytes === undefined || unreadable.has(resolved)) {
        throw fileAccessError(FILE_ACCESS_ERROR_CODE.PERMISSION_DENIED, path);
      }
      return bytes;
    },
  };

  const inWorktree = (path: string): boolean => path.startsWith(`${root}${posix.sep}`);

  const listFiles: ListProductFiles = async (worktreeRoot) =>
    [...files.keys(), ...links.keys()]
      .filter(inWorktree)
      .map((path) => posix.relative(worktreeRoot, path))
      .filter((path) => !ignored.has(path));

  const env: VerificationInputEnv = {
    root,
    outsideDir,
    writeFile: async (relativePath, bytes) => addFile(posix.join(root, relativePath), bytes),
    async makeDirectory(relativePath) {
      const path = posix.join(root, relativePath);
      addDirectory(path);
      return path;
    },
    async symlink(target, relativeLinkPath) {
      const path = posix.join(root, relativeLinkPath);
      addDirectory(posix.dirname(path));
      links.set(path, target);
      return path;
    },
    async makeUnreadable(relativePath) {
      unreadable.add(posix.join(root, relativePath));
    },
    writeOutside: async (name, bytes) => addFile(posix.join(outsideDir, name), bytes),
    async ignore(relativePath) {
      ignored.add(relativePath);
    },
    // Git lists a tracked file and an untracked one alike, so tracking a file changes no listing.
    track: async () => {},
    relativeFromRoot: (absolutePath) => posix.relative(root, absolutePath),
    async snapshot() {
      const entries = new Map<string, string>();
      for (const directory of directories) entries.set(directory, WORKTREE_ENTRY.DIRECTORY);
      for (const [path, bytes] of files) entries.set(path, referenceSha256(bytes));
      for (const path of links.keys()) entries.set(path, WORKTREE_ENTRY.OTHER);
      return new Map(
        [...entries].filter(([path]) => inWorktree(path)).map(([path, entry]) => [posix.relative(root, path), entry]),
      );
    },
    inspect: async (operand, invocationDir = root) =>
      inspectVerificationInput({ operand, invocationDir, worktreeRoot: root }, listFiles, fileAccess),
  };

  return { env, fileAccess, listFiles };
}

/** A worktree held in memory, empty until a test arranges it. */
export function createInMemoryVerificationInputEnv(): VerificationInputEnv {
  return createInMemoryVerificationInputHarness().env;
}
