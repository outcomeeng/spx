/**
 * Session release CLI command handler.
 *
 * @module commands/session/release
 */

import { processBatch } from "@/domains/session/batch";
import { SessionNotClaimedError } from "@/domains/session/errors";
import { buildReleasePaths, findCurrentSession } from "@/domains/session/release";
import { SessionDirectoryConfig } from "@/domains/session/show";
import { SESSION_FILE_ERROR_CODE } from "@/domains/session/types";
import type { GitDependencies } from "@/lib/git/root";
import { defaultSessionFileSystem, type SessionFileSystem } from "./file-system";
import { resolveSessionConfigSurfacingWarning, type SessionWarningHandler } from "./resolve-config";

export const SESSION_RELEASE_OUTPUT = {
  RELEASED: "Released session",
  RETURNED_TO_TODO: "Session returned to todo directory.",
} as const;

/**
 * Options for the release command.
 */
export interface ReleaseOptions {
  /** Session IDs to release. Empty array defaults to most recent in doing. */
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
 * Loads session refs from the doing directory.
 */
async function loadDoingSessions(
  config: SessionDirectoryConfig,
  fs: SessionFileSystem,
): Promise<Array<{ id: string }>> {
  try {
    const files = await fs.readdir(config.doingDir);
    return files
      .filter((file) => file.endsWith(".md"))
      .map((file) => ({ id: file.replace(".md", "") }));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === SESSION_FILE_ERROR_CODE.NOT_FOUND) {
      return [];
    }
    throw error;
  }
}

/**
 * Releases a single claimed session by ID.
 */
async function releaseSingle(
  sessionId: string,
  config: SessionDirectoryConfig,
  fs: SessionFileSystem,
): Promise<string> {
  const paths = buildReleasePaths(sessionId, config);

  try {
    await fs.rename(paths.source, paths.target);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === SESSION_FILE_ERROR_CODE.NOT_FOUND) {
      throw new SessionNotClaimedError(sessionId);
    }
    throw error;
  }

  return `${SESSION_RELEASE_OUTPUT.RELEASED}: ${sessionId}\n${SESSION_RELEASE_OUTPUT.RETURNED_TO_TODO}`;
}

/**
 * Executes the release command for zero or more session IDs.
 *
 * When `sessionIds` is empty, the most recently claimed session in doing is released.
 * When one or more IDs are provided, all are processed in argument order.
 *
 * @param options - Command options
 * @returns Formatted output for display
 * @throws {BatchError} When one or more IDs fail
 * @throws {SessionNotClaimedError} When no session is claimed (empty IDs) or session not in doing (single ID)
 */
export async function releaseCommand(options: ReleaseOptions): Promise<string> {
  const config = await resolveSessionConfigSurfacingWarning(
    options.sessionsDir,
    options.onWarning,
    options.cwd,
    options.gitDeps,
  );

  const fs = options.fs ?? defaultSessionFileSystem;

  let ids = options.sessionIds;

  if (ids.length === 0) {
    const sessions = await loadDoingSessions(config, fs);
    const current = findCurrentSession(sessions);

    if (!current) {
      throw new SessionNotClaimedError("(none)");
    }

    ids = [current.id];
  }

  return processBatch(ids, (id) => releaseSingle(id, config, fs));
}
