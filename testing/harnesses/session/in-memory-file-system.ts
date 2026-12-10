/**
 * The session commands' file system held in memory, so a level-1 test keeps its session store there.
 *
 * @module harnesses/session/in-memory-file-system
 */

import type { SessionFileSystem } from "@/commands/session/file-system";
import { STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";

/** The code a file system reports for a read of a directory. */
const IS_A_DIRECTORY_ERROR_CODE = "EISDIR";

/** An empty session file system held in memory. */
export function createInMemorySessionFileSystem(): SessionFileSystem {
  const store = createInMemoryStateStoreFileSystem();
  return {
    mkdir: async (path, options) => store.mkdir(path, options),
    readdir: async (path) => (await store.readdir(path, { withFileTypes: true })).map((entry) => entry.name),
    readFile: async (path) => {
      if ((await store.lstat(path)).isDirectory()) {
        throw Object.assign(new Error(`${IS_A_DIRECTORY_ERROR_CODE}: ${path}`), { code: IS_A_DIRECTORY_ERROR_CODE });
      }
      return store.readFile(path, STATE_STORE_TEXT_ENCODING);
    },
    rename: async (from, to) => store.rename(from, to),
    stat: async (path) => store.lstat(path),
    unlink: async (path) => store.rm(path),
    writeFile: async (path, content) => store.writeFile(path, content),
  };
}
