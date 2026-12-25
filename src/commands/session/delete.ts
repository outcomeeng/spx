/**
 * Session delete CLI command handler.
 *
 * @module commands/session/delete
 */

import { processBatch } from "@/domains/session/batch";
import { resolveDeletePath } from "@/domains/session/delete";
import { resolveSessionPaths, SessionDirectoryConfig } from "@/domains/session/show";
import type { GitDependencies } from "@/lib/git/root";
import { defaultSessionFileSystem, type SessionFileSystem } from "./file-system";
import { resolveSessionConfigSurfacingWarning, type SessionWarningHandler } from "./resolve-config";

export const SESSION_DELETE_OUTPUT = {
  DELETED: "Deleted session",
} as const;

/**
 * Options for the delete command.
 */
export interface DeleteOptions {
  /** Session ID(s) to delete */
  sessionIds: string[];
  /** Custom sessions directory */
  sessionsDir?: string;
  /** Current working directory for default session-store resolution. */
  cwd?: string;
  /** Receives the non-git-repo diagnostic for the descriptor to surface. */
  onWarning?: SessionWarningHandler;
  /** The file system the sessions live in; the real one when absent. */
  fs?: SessionFileSystem;
  /** Injectable Git command dependencies for session-store resolution. */
  gitDeps?: GitDependencies;
}

/**
 * Checks which paths exist.
 */
async function findExistingPaths(paths: string[], fs: SessionFileSystem): Promise<string[]> {
  const existing: string[] = [];

  for (const path of paths) {
    try {
      const stats = await fs.stat(path);
      if (stats.isFile()) {
        existing.push(path);
      }
    } catch {
      // File doesn't exist, skip
    }
  }

  return existing;
}

/**
 * Executes the delete command.
 *
 * @param options - Command options
 * @returns Formatted output for display
 * @throws {SessionNotFoundError} When session not found
 */
/**
 * Deletes a single session by ID.
 */
async function deleteSingle(
  sessionId: string,
  config: SessionDirectoryConfig,
  fs: SessionFileSystem,
): Promise<string> {
  const paths = resolveSessionPaths(sessionId, config);
  const existingPaths = await findExistingPaths(paths, fs);
  const pathToDelete = resolveDeletePath(sessionId, existingPaths);
  await fs.unlink(pathToDelete);
  return `${SESSION_DELETE_OUTPUT.DELETED}: ${sessionId}`;
}

/**
 * Executes the delete command for one or more session IDs.
 *
 * @param options - Command options with one or more session IDs
 * @returns Formatted output for display
 * @throws {BatchError} When one or more IDs fail
 * @throws {SessionNotFoundError} When session not found (single ID)
 */
export async function deleteCommand(options: DeleteOptions): Promise<string> {
  const config = await resolveSessionConfigSurfacingWarning(
    options.sessionsDir,
    options.onWarning,
    options.cwd,
    options.gitDeps,
  );

  const fs = options.fs ?? defaultSessionFileSystem;

  return processBatch(options.sessionIds, (id) => deleteSingle(id, config, fs));
}
