import { readFile, realpath, stat } from "node:fs/promises";

/** The file-system reads an inspection makes; each rejects for a path it cannot read. */
export interface VerificationInputFileAccess {
  /** The path with every symbolic link on it resolved. */
  realpath(path: string): Promise<string>;
  /** Whether the path, symbolic links followed, names a regular file. */
  isRegularFile(path: string): Promise<boolean>;
  readFile(path: string): Promise<Uint8Array>;
}

export const defaultVerificationInputFileAccess: VerificationInputFileAccess = {
  realpath: async (path) => realpath(path),
  isRegularFile: async (path) => (await stat(path)).isFile(),
  readFile: async (path) => readFile(path),
};
