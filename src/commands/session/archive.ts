/**
 * Session archive CLI command handler.
 *
 * @module commands/session/archive
 */

import { dirname, join } from "node:path";

import {
  buildArchivePaths,
  ExistingPathsMap,
  findSessionForArchive,
  SESSION_FILE_EXTENSION,
} from "@/domains/session/archive";
import { processBatch } from "@/domains/session/batch";
import { SessionNotFoundError } from "@/domains/session/errors";
import { SessionDirectoryConfig } from "@/domains/session/show";
import type { GitDependencies } from "@/lib/git/root";
import { defaultSessionFileSystem, type SessionFileSystem } from "./file-system";
import { resolveSessionConfigSurfacingWarning, type SessionWarningHandler } from "./resolve-config";

export const SESSION_ARCHIVE_OUTPUT = {
  ARCHIVED: "Archived session",
  ARCHIVE_LOCATION: "Archive location",
} as const;

/**
 * Options for the archive command.
 */
export interface ArchiveOptions {
  /** Session ID(s) to archive */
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
 * Error thrown when a session is already archived.
 */
export class SessionAlreadyArchivedError extends Error {
  /** The session ID that is already archived */
  readonly sessionId: string;

  constructor(sessionId: string) {
    super(`Session already archived: ${sessionId}.`);
    this.name = "SessionAlreadyArchivedError";
    this.sessionId = sessionId;
  }
}

/**
 * Checks whether a path exists as a file.
 */
async function fileExists(path: string, fs: SessionFileSystem): Promise<boolean> {
  try {
    const stats = await fs.stat(path);
    return stats.isFile();
  } catch {
    return false;
  }
}

/**
 * Builds an ExistingPathsMap by probing the filesystem for a session ID
 * across all status directories.
 *
 * @param sessionId - Session ID to locate
 * @param config - Directory configuration
 * @param fs - File system to probe
 * @returns Map of existing paths (null for directories where file is absent)
 */
async function probeSessionPaths(
  sessionId: string,
  config: SessionDirectoryConfig,
  fs: SessionFileSystem,
): Promise<ExistingPathsMap> {
  const filename = `${sessionId}${SESSION_FILE_EXTENSION}`;
  const todoPath = join(config.todoDir, filename);
  const doingPath = join(config.doingDir, filename);
  const archivePath = join(config.archiveDir, filename);

  return {
    todo: await fileExists(todoPath, fs) ? todoPath : null,
    doing: await fileExists(doingPath, fs) ? doingPath : null,
    archive: await fileExists(archivePath, fs) ? archivePath : null,
  };
}

/**
 * Resolves source and target paths for archiving a session.
 *
 * @param sessionId - Session ID to archive
 * @param config - Directory configuration
 * @param fs - File system to probe
 * @returns Source and target paths for the archive rename
 * @throws {SessionNotFoundError} When session is not found in todo or doing
 * @throws {SessionAlreadyArchivedError} When session is already in archive
 */
export async function resolveArchivePaths(
  sessionId: string,
  config: SessionDirectoryConfig,
  fs: SessionFileSystem = defaultSessionFileSystem,
): Promise<{ source: string; target: string }> {
  const existingPaths = await probeSessionPaths(sessionId, config, fs);

  if (existingPaths.archive !== null) {
    throw new SessionAlreadyArchivedError(sessionId);
  }

  const location = findSessionForArchive(existingPaths);

  if (!location) {
    throw new SessionNotFoundError(sessionId);
  }

  const paths = buildArchivePaths(sessionId, location.status, config);
  return paths;
}

/**
 * Archives a single session by ID. Any session in todo or doing is moved to
 * archive regardless of its frontmatter shape.
 */
async function archiveSingle(
  sessionId: string,
  config: SessionDirectoryConfig,
  fs: SessionFileSystem,
): Promise<string> {
  const { source, target } = await resolveArchivePaths(sessionId, config, fs);

  await fs.mkdir(dirname(target), { recursive: true });
  await fs.rename(source, target);
  return `${SESSION_ARCHIVE_OUTPUT.ARCHIVED}: ${sessionId}\n${SESSION_ARCHIVE_OUTPUT.ARCHIVE_LOCATION}: ${target}`;
}

/**
 * Executes the archive command for one or more session IDs.
 *
 * @param options - Command options with one or more session IDs
 * @returns Formatted output for display
 * @throws {BatchError} When one or more IDs fail
 * @throws {SessionNotFoundError} When session not found (single ID)
 * @throws {SessionAlreadyArchivedError} When session already archived (single ID)
 */
export async function archiveCommand(options: ArchiveOptions): Promise<string> {
  const config = await resolveSessionConfigSurfacingWarning(
    options.sessionsDir,
    options.onWarning,
    options.cwd,
    options.gitDeps,
  );
  const fs = options.fs ?? defaultSessionFileSystem;

  return processBatch(options.sessionIds, (id) => archiveSingle(id, config, fs));
}
