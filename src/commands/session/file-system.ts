/**
 * The file-system boundary of the session commands.
 *
 * @module commands/session/file-system
 */

import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";

/** The file-system operations the session commands make on the session store and the files a session lists. */
export interface SessionFileSystem {
  mkdir(path: string, options: { readonly recursive: true }): Promise<unknown>;
  /** The names of the entries directly below the directory. */
  readdir(path: string): Promise<string[]>;
  readFile(path: string, encoding: BufferEncoding): Promise<string>;
  rename(from: string, to: string): Promise<void>;
  stat(path: string): Promise<{ isDirectory(): boolean; isFile(): boolean }>;
  unlink(path: string): Promise<void>;
  writeFile(path: string, content: string, encoding: BufferEncoding): Promise<void>;
}

export const defaultSessionFileSystem: SessionFileSystem = {
  mkdir,
  readdir,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
};
