/**
 * The file operations release commands stage, read and promote artifacts through. The default
 * operations run on the product's file system; a caller may inject others.
 *
 * @module commands/release/release-files
 */

import { constants } from "node:fs";
import { lstat, mkdir, mkdtemp, open, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { AtomicWriteFileSystem } from "@/lib/atomic-file-write";

export const RELEASE_FILE_TEXT_ENCODING = "utf8";

const READ_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const WRITE_FLAGS = constants.O_WRONLY | constants.O_NOFOLLOW;
const CREATE_FLAGS = WRITE_FLAGS | constants.O_CREAT | constants.O_EXCL;
const DIRECTORY_FLAGS = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;

/** The identity, type and change record of a file. */
export interface ReleaseFileStats {
  readonly dev: number;
  readonly ino: number;
  readonly size: number;
  readonly mtimeMs: number;
  readonly ctimeMs: number;
  isFile(): boolean;
  isSymbolicLink(): boolean;
}

/** An open file, which stays the file it was opened as whatever its path comes to name. */
export interface ReleaseFileHandle {
  stat(): Promise<ReleaseFileStats>;
  readText(): Promise<string>;
  /** Replaces the file's whole content. */
  replaceText(text: string): Promise<void>;
  close(): Promise<void>;
}

export interface ReleaseFiles {
  stat(path: string): Promise<ReleaseFileStats>;
  lstat(path: string): Promise<ReleaseFileStats>;
  realpath(path: string): Promise<string>;
  /** Opens the file for reading, without following a symbolic link at the path or waiting on a pipe. */
  openForReading(path: string): Promise<ReleaseFileHandle>;
  /** Opens the existing file for writing, without following a symbolic link at the path. */
  openForWriting(path: string): Promise<ReleaseFileHandle>;
  /** Creates the file, failing when anything stands at the path, and opens it for writing. */
  createForWriting(path: string): Promise<ReleaseFileHandle>;
  /** Opens the directory, without following a symbolic link at the path. */
  openDirectory(path: string): Promise<ReleaseFileHandle>;
  makeDirectory(path: string): Promise<void>;
  /** Creates the directory and each missing parent. */
  makeDirectories(path: string): Promise<void>;
  /** Creates a fresh directory outside the product, named from the prefix. */
  makeStageDirectory(prefix: string): Promise<string>;
  writeText(path: string, text: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  /** Removes the file; an absent path is not an error. */
  remove(path: string): Promise<void>;
  /** Removes the path and everything below it; an absent path is not an error. */
  removeTree(path: string): Promise<void>;
}

async function openFile(path: string, flags: number): Promise<ReleaseFileHandle> {
  const handle = await open(path, flags);
  return {
    stat: () => handle.stat(),
    readText: () => handle.readFile({ encoding: RELEASE_FILE_TEXT_ENCODING }),
    replaceText: async (text) => {
      await handle.truncate(0);
      await handle.writeFile(text, { encoding: RELEASE_FILE_TEXT_ENCODING });
    },
    close: () => handle.close(),
  };
}

/** The operations on the product's file system. */
export const PRODUCT_RELEASE_FILES: ReleaseFiles = {
  stat: (path) => stat(path),
  lstat: (path) => lstat(path),
  realpath: (path) => realpath(path),
  openForReading: (path) => openFile(path, READ_FLAGS),
  openForWriting: (path) => openFile(path, WRITE_FLAGS),
  createForWriting: (path) => openFile(path, CREATE_FLAGS),
  openDirectory: (path) => openFile(path, DIRECTORY_FLAGS),
  makeDirectory: (path) => mkdir(path),
  makeDirectories: async (path) => {
    await mkdir(path, { recursive: true });
  },
  makeStageDirectory: (prefix) => mkdtemp(join(tmpdir(), prefix)),
  writeText: (path, text) => writeFile(path, text, { encoding: RELEASE_FILE_TEXT_ENCODING }),
  rename,
  remove: (path) => rm(path, { force: true }),
  removeTree: (path) => rm(path, { force: true, recursive: true }),
};

/** The atomic-write boundary over the file operations. */
export function releaseAtomicWriteFileSystem(files: ReleaseFiles): AtomicWriteFileSystem {
  return {
    writeFile: (path, data) => files.writeText(path, data),
    rename: (from, to) => files.rename(from, to),
    rm: (path) => files.remove(path),
  };
}
