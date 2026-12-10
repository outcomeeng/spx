/**
 * Symbolic links over an in-memory state-store file system: a table of links that a path resolver
 * follows, and a file system whose every operation acts on the resolved path.
 *
 * @module harnesses/verify/linked-paths
 */

import { posix } from "node:path";

import { compareAsciiStrings, ERROR_CODE_NOT_FOUND, type StateStoreFileSystem } from "@/lib/state-store";

/** The links of one in-memory file system, by the path of each link, and the resolvers that follow them. */
export interface LinkedPaths {
  readonly links: Map<string, string>;
  /** The path with every link on it replaced by its target, whether or not anything exists there. */
  resolve(path: string): string;
  /** The resolved path, failing as a missing path fails on the file system when nothing exists there. */
  realpath(path: string): Promise<string>;
}

/**
 * A resolver of symbolic links held in a table: a path resolves by replacing its longest linked prefix
 * with that link's target until no prefix is linked. `probe` rejects for a path nothing exists at.
 */
export function createLinkedPaths(probe: (path: string) => Promise<unknown>): LinkedPaths {
  const links = new Map<string, string>();
  const longestLinkOn = (path: string): string | undefined =>
    [...links.keys()]
      .filter((link) => path === link || path.startsWith(`${link}${posix.sep}`))
      .sort((left, right) => right.length - left.length || compareAsciiStrings(left, right))
      .at(0);
  const resolve = (path: string): string => {
    let resolved = posix.normalize(path);
    for (let followed = 0; followed <= links.size; followed += 1) {
      const linked = longestLinkOn(resolved);
      if (linked === undefined) return resolved;
      resolved = posix.join(links.get(linked) ?? linked, resolved.slice(linked.length));
    }
    return resolved;
  };
  return {
    links,
    resolve,
    realpath: async (path) => {
      const resolved = resolve(path);
      try {
        await probe(resolved);
      } catch {
        throw Object.assign(new Error(`${ERROR_CODE_NOT_FOUND}: ${path}`), { code: ERROR_CODE_NOT_FOUND });
      }
      return resolved;
    },
  };
}

/** `fs` with every path an operation names resolved through `resolve` first. */
export function createLinkedFileSystem(
  fs: StateStoreFileSystem,
  resolve: (path: string) => string,
): StateStoreFileSystem {
  return {
    mkdir: (path, options) => fs.mkdir(resolve(path), options),
    writeFile: (path, data, options) => fs.writeFile(resolve(path), data, options),
    appendFile: (path, data) => fs.appendFile(resolve(path), data),
    readFile: (path, encoding) => fs.readFile(resolve(path), encoding),
    readdir: (path, options) => fs.readdir(resolve(path), options),
    lstat: (path) => fs.lstat(resolve(path)),
    link: (existingPath, newPath) => fs.link(resolve(existingPath), resolve(newPath)),
    rename: (from, to) => fs.rename(resolve(from), resolve(to)),
    rm: (path, options) => fs.rm(resolve(path), options),
  };
}
