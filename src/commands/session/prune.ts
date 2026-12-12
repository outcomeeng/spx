/**
 * Session prune CLI command handler.
 *
 * @module commands/session/prune
 */

import { join } from "node:path";

import { parseSessionMetadata } from "@/domains/session/list";
import { DEFAULT_KEEP_COUNT as DOMAIN_DEFAULT_KEEP_COUNT, selectSessionsToDelete } from "@/domains/session/prune";
import { SessionDirectoryConfig } from "@/domains/session/show";
import {
  Session,
  SESSION_FILE_ENCODING,
  SESSION_FILE_ERROR_CODE,
  SESSION_STATUSES,
  SessionStatus,
} from "@/domains/session/types";
import type { GitDependencies } from "@/lib/git/root";
import { defaultSessionFileSystem, type SessionFileSystem } from "./file-system";
import { resolveSessionConfigSurfacingWarning, type SessionWarningHandler } from "./resolve-config";

export { DEFAULT_KEEP_COUNT } from "@/domains/session/prune";

/** Prune operates only on archived sessions. */
const PRUNE_STATUS: SessionStatus = SESSION_STATUSES[2]; // archive

export const SESSION_PRUNE_OUTPUT = {
  DELETED: "Deleted",
  WOULD_DELETE: "Would delete",
} as const;

/**
 * Options for the prune command.
 */
export interface PruneOptions {
  /** Number of sessions to keep (default: 5) */
  keep?: number;
  /** Show what would be deleted without actually deleting */
  dryRun?: boolean;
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
 * Error thrown when prune options are invalid.
 */
export class PruneValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PruneValidationError";
  }
}

/**
 * Validates prune options.
 *
 * @param options - Options to validate
 * @throws {PruneValidationError} When options are invalid
 */
export function validatePruneOptions(options: PruneOptions): void {
  if (options.keep !== undefined) {
    if (!Number.isInteger(options.keep) || options.keep < 1) {
      throw new PruneValidationError(
        `Invalid --keep value: ${options.keep}. Must be a positive integer.`,
      );
    }
  }
}

/**
 * Loads sessions from the archive directory.
 */
async function loadArchiveSessions(
  config: SessionDirectoryConfig,
  fs: SessionFileSystem,
): Promise<Session[]> {
  try {
    const files = await fs.readdir(config.archiveDir);
    const sessions: Session[] = [];

    for (const file of files) {
      if (!file.endsWith(".md")) continue;

      const id = file.replace(".md", "");
      const filePath = join(config.archiveDir, file);
      const content = await fs.readFile(filePath, SESSION_FILE_ENCODING);
      const metadata = parseSessionMetadata(content);

      sessions.push({
        id,
        status: PRUNE_STATUS,
        path: filePath,
        metadata,
      });
    }

    return sessions;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === SESSION_FILE_ERROR_CODE.NOT_FOUND) {
      return [];
    }
    throw error;
  }
}

/**
 * Executes the prune command.
 *
 * @param options - Command options
 * @returns Formatted output for display
 * @throws {PruneValidationError} When options are invalid
 */
export async function pruneCommand(options: PruneOptions): Promise<string> {
  // Validate options
  validatePruneOptions(options);

  const keep = options.keep ?? DOMAIN_DEFAULT_KEEP_COUNT;
  const dryRun = options.dryRun ?? false;
  const fs = options.fs ?? defaultSessionFileSystem;

  const config = await resolveSessionConfigSurfacingWarning(
    options.sessionsDir,
    options.onWarning,
    options.cwd,
    options.gitDeps,
  );

  // Load and sort sessions
  const sessions = await loadArchiveSessions(config, fs);
  const toPrune = selectSessionsToDelete(sessions, { keep });

  if (toPrune.length === 0) {
    return `No sessions to prune. ${sessions.length} sessions kept.`;
  }

  // Dry run mode
  if (dryRun) {
    const lines = [
      `${SESSION_PRUNE_OUTPUT.WOULD_DELETE} ${toPrune.length} sessions:`,
      ...toPrune.map((s) => `  - ${s.id}`),
      "",
      `${sessions.length - toPrune.length} sessions would be kept.`,
    ];
    return lines.join("\n");
  }

  // Delete sessions
  for (const session of toPrune) {
    await fs.unlink(session.path);
  }

  const lines = [
    `${SESSION_PRUNE_OUTPUT.DELETED} ${toPrune.length} sessions:`,
    ...toPrune.map((s) => `  - ${s.id}`),
    "",
    `${sessions.length - toPrune.length} sessions kept.`,
  ];
  return lines.join("\n");
}
