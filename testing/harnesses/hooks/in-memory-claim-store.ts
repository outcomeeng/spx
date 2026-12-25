/**
 * An in-memory file system for level-1 hook tests, behind each port the `session-start` hook reads
 * and writes through: the claim store, the hook env file, native transcripts and the shipped
 * methodology tree. Files, directories and symbolic links behave as they do on the real file
 * system, so a test holds a product's state without touching it.
 *
 * @module testing/harnesses/hooks/in-memory-claim-store
 */

import { posix } from "node:path";

import type { OccupancyFileSystem } from "@/domains/worktree/occupancy-store";
import type { HookEnvFileSystem, HookTranscriptFileSystem } from "@/interfaces/hooks/session-start";
import type { FileTree, FileTreeEntry } from "@/lib/file-system/file-tree";
import { METHODOLOGY_RESOURCE_ENCODING, type MethodologyTreeFileSystem } from "@/lib/methodology";
import { compareAsciiStrings, ERROR_CODE_FILE_EXISTS, ERROR_CODE_NOT_FOUND } from "@/lib/state-store";

const ROOT_DIRECTORY = "/";
const TEXT_ENCODING = "utf8";
const NOT_A_LINK_ERROR_CODE = "EINVAL";
const NOT_A_DIRECTORY_ERROR_CODE = "ENOTDIR";
const IS_A_DIRECTORY_ERROR_CODE = "EISDIR";
const LINK_LOOP_ERROR_CODE = "ELOOP";
/** The number of links one path may traverse before the read reports a loop. */
const MAX_LINKS = 40;

/** The in-memory file system, seen through each port the hook injects. */
export interface InMemoryHookFileSystem {
  /** The port the claim store performs its reads and writes through. */
  readonly claims: OccupancyFileSystem;
  /** The port the hook appends its env file through. */
  readonly envFiles: HookEnvFileSystem;
  /** The port the hook reads native transcripts through. */
  readonly transcripts: HookTranscriptFileSystem;
  /** The port directive resolution reads the shipped methodology tree through. */
  readonly methodologyTree: MethodologyTreeFileSystem;
  /** The file-tree port config resolution reads product config files through. */
  readonly fileTree: FileTree;
  /** Writes the file, creating each missing parent directory. */
  writeFile(path: string, content: string | Uint8Array): Promise<void>;
  /** Writes a symbolic link to `target`, creating each missing parent directory of the link. */
  writeLink(target: string, path: string): Promise<void>;
  /** Creates the directory and each missing parent. */
  writeDirectory(path: string): Promise<void>;
  /** The text of the file at the path, following links. */
  readText(path: string): Promise<string>;
  /** The names directly below the directory. */
  list(directory: string): readonly string[];
}

/** A file system held in memory, empty until a test or the code under test writes to it. */
export function createInMemoryHookFileSystem(): InMemoryHookFileSystem {
  const files = new Map<string, Buffer>();
  const links = new Map<string, string>();
  const directories = new Set<string>([ROOT_DIRECTORY]);

  const fail = (code: string, operation: string, path: string): never => {
    throw Object.assign(new Error(`${code}: ${operation} '${path}'`), { code, path, syscall: operation });
  };

  /** The path with every link it traverses resolved, the last component included. */
  const follow = (path: string, traversed = 0): string => {
    let current = ROOT_DIRECTORY;
    for (const name of posix.normalize(path).split(posix.sep).filter((part) => part !== "")) {
      const next = posix.join(current, name);
      const target = links.get(next);
      if (target === undefined) {
        current = next;
        continue;
      }
      if (traversed >= MAX_LINKS) return fail(LINK_LOOP_ERROR_CODE, "realpath", path);
      traversed += 1;
      current = follow(posix.resolve(current, target), traversed);
    }
    return current;
  };

  /** The path with the links of its parent resolved, naming the entry itself. */
  const entryAt = (path: string): string => {
    const normalized = posix.normalize(path);
    return posix.join(follow(posix.dirname(normalized)), posix.basename(normalized));
  };

  const exists = (entry: string): boolean => files.has(entry) || links.has(entry) || directories.has(entry);

  const requireParent = (entry: string, operation: string): void => {
    if (!directories.has(posix.dirname(entry))) fail(ERROR_CODE_NOT_FOUND, operation, entry);
  };

  const addDirectory = (path: string): void => {
    for (let directory = follow(path); !directories.has(directory); directory = posix.dirname(directory)) {
      directories.add(directory);
    }
  };

  const realPath = (path: string): string => {
    const resolved = follow(path);
    return exists(resolved) ? resolved : fail(ERROR_CODE_NOT_FOUND, "realpath", path);
  };

  const readBytes = (path: string): Buffer => {
    const resolved = realPath(path);
    return files.get(resolved) ?? fail(IS_A_DIRECTORY_ERROR_CODE, "read", path);
  };

  const writeBytes = (path: string, content: Buffer): void => {
    const resolved = follow(path);
    requireParent(resolved, "open");
    if (directories.has(resolved)) fail(IS_A_DIRECTORY_ERROR_CODE, "open", path);
    files.set(resolved, content);
  };

  const addLink = (target: string, path: string): void => {
    const entry = entryAt(path);
    requireParent(entry, "symlink");
    if (exists(entry)) fail(ERROR_CODE_FILE_EXISTS, "symlink", path);
    links.set(entry, target);
  };

  const removeBelow = (directory: string): void => {
    const prefix = `${directory}${posix.sep}`;
    for (const path of [...files.keys()]) if (path.startsWith(prefix)) files.delete(path);
    for (const path of [...links.keys()]) if (path.startsWith(prefix)) links.delete(path);
    for (const path of [...directories]) if (path === directory || path.startsWith(prefix)) directories.delete(path);
  };

  const list = (directory: string): readonly string[] =>
    [...files.keys(), ...links.keys(), ...directories]
      .filter((path) => path !== ROOT_DIRECTORY && posix.dirname(path) === directory)
      .map((path) => posix.basename(path))
      .sort(compareAsciiStrings);

  return {
    claims: {
      async mkdir(path, options) {
        if (options?.recursive === true) {
          addDirectory(path);
          return;
        }
        const entry = entryAt(path);
        requireParent(entry, "mkdir");
        if (exists(entry)) fail(ERROR_CODE_FILE_EXISTS, "mkdir", path);
        directories.add(entry);
      },
      async writeFile(path, data) {
        writeBytes(path, Buffer.from(data, TEXT_ENCODING));
      },
      async rename(from, to) {
        const source = entryAt(from);
        const destination = entryAt(to);
        const content = files.get(source);
        const target = links.get(source);
        if (content === undefined && target === undefined) fail(ERROR_CODE_NOT_FOUND, "rename", from);
        requireParent(destination, "rename");
        if (directories.has(destination)) fail(IS_A_DIRECTORY_ERROR_CODE, "rename", to);
        files.delete(source);
        links.delete(source);
        files.delete(destination);
        links.delete(destination);
        if (content !== undefined) files.set(destination, content);
        if (target !== undefined) links.set(destination, target);
      },
      async symlink(target, path) {
        addLink(target, path);
      },
      async readlink(path) {
        const entry = entryAt(path);
        const target = links.get(entry);
        if (target !== undefined) return target;
        return fail(exists(entry) ? NOT_A_LINK_ERROR_CODE : ERROR_CODE_NOT_FOUND, "readlink", path);
      },
      readFile: async (path, encoding) => readBytes(path).toString(encoding),
      async rm(path, options) {
        const entry = entryAt(path);
        if (files.delete(entry) || links.delete(entry)) return;
        if (!directories.has(entry)) {
          if (options?.force !== true) fail(ERROR_CODE_NOT_FOUND, "rm", path);
          return;
        }
        if (options?.recursive !== true) fail(IS_A_DIRECTORY_ERROR_CODE, "rm", path);
        removeBelow(entry);
      },
    },
    envFiles: {
      async appendFile(path, data, encoding) {
        const previous = files.get(follow(path)) ?? Buffer.alloc(0);
        writeBytes(path, Buffer.concat([previous, Buffer.from(data, encoding)]));
      },
    },
    transcripts: {
      realPath: async (path) => realPath(path),
      readHead: async (path, maxBytes) => readBytes(path).subarray(0, maxBytes).toString(TEXT_ENCODING),
    },
    methodologyTree: {
      realPath: async (path) => realPath(path),
      readFile: async (path) =>
        new TextDecoder(METHODOLOGY_RESOURCE_ENCODING, { fatal: true, ignoreBOM: true }).decode(readBytes(path)),
      async readDirectoryNames(path) {
        const directory = follow(path);
        return list(directory).filter((name) => directories.has(posix.join(directory, name)));
      },
    },
    fileTree: {
      async readDirectory(path): Promise<readonly FileTreeEntry[]> {
        const directory = follow(path);
        if (files.has(directory)) fail(NOT_A_DIRECTORY_ERROR_CODE, "scandir", path);
        if (!directories.has(directory)) fail(ERROR_CODE_NOT_FOUND, "scandir", path);
        return list(directory).map((name) => {
          const entry = follow(posix.join(directory, name));
          return { name, isDirectory: directories.has(entry), isFile: files.has(entry) };
        });
      },
      readText: async (path) => readBytes(path).toString(TEXT_ENCODING),
      readTextSync: (path) => readBytes(path).toString(TEXT_ENCODING),
      async writeText(path, text) {
        addDirectory(posix.dirname(path));
        writeBytes(path, Buffer.from(text, TEXT_ENCODING));
      },
      async removeFile(path) {
        const entry = entryAt(path);
        if (files.delete(entry) || links.delete(entry)) return;
        if (directories.has(entry)) fail(IS_A_DIRECTORY_ERROR_CODE, "unlink", path);
        fail(ERROR_CODE_NOT_FOUND, "unlink", path);
      },
    },
    async writeFile(path, content) {
      addDirectory(posix.dirname(path));
      writeBytes(path, Buffer.from(content));
    },
    async writeLink(target, path) {
      addDirectory(posix.dirname(path));
      addLink(target, path);
    },
    async writeDirectory(path) {
      addDirectory(path);
    },
    readText: async (path) => readBytes(path).toString(TEXT_ENCODING),
    list: (directory) => list(follow(directory)),
  };
}
