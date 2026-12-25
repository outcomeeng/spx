/**
 * Session reconcile CLI command handler.
 *
 * Resolves a session's recorded references — its `git_ref` branch and its
 * `specs` / `files` entries — against current repository state and emits one
 * verdict per reference as JSON. Reconciliation reports state and never
 * repairs it: the handler only reads.
 *
 * @module commands/session/reconcile
 */

import { resolve } from "node:path";

import { parseSessionMetadata } from "@/domains/session/list";
import {
  ENTRY_PROBE_OUTCOME,
  type EntryProbeOutcome,
  GIT_REF_PROBE_OUTCOME,
  type GitRefProbeOutcome,
  type ReconcileFinding,
  reconcileReferences,
} from "@/domains/session/reconcile";
import { SESSION_FILE_ENCODING, SESSION_FILE_ERROR_CODE, type SessionMetadata } from "@/domains/session/types";
import { CONFIG_PROCESS_CWD } from "@/lib/config/cwd";
import {
  defaultGitDependencies,
  type GitDependencies,
  ORIGIN_BRANCH_PROBE_OUTCOME,
  type OriginBranchProbeOutcome,
  probeOriginBranch,
} from "@/lib/git/root";
import { defaultSessionFileSystem, type SessionFileSystem } from "./file-system";
import { resolveSessionConfigSurfacingWarning, type SessionWarningHandler } from "./resolve-config";
import { resolveSession } from "./show";

/** The filesystem error code a directory read reports. */
const ENTRY_DIRECTORY_ERROR_CODE = "EISDIR";

/** JSON indentation for the emitted findings. */
const RECONCILE_JSON_INDENT = 2;

/** The read boundaries a session's recorded references are probed through. */
export interface ReconcileDependencies {
  readonly readFile: SessionFileSystem["readFile"];
  readonly git: GitDependencies;
}

const RECONCILE_DEPS: ReconcileDependencies = {
  readFile: defaultSessionFileSystem.readFile,
  git: defaultGitDependencies,
};

/** Options for the reconcile command. */
export interface ReconcileOptions {
  /** Session ID whose recorded references are reconciled. */
  sessionId: string;
  /** Custom sessions directory */
  sessionsDir?: string;
  /** Current working directory for session-store resolution, git probes, and relative entry paths. */
  cwd?: string;
  /** Receives the non-git-repo diagnostic for the descriptor to surface. */
  onWarning?: SessionWarningHandler;
  /** The read boundaries the recorded references are probed through; the real ones when absent. */
  deps?: ReconcileDependencies;
  /** The file system the sessions live in; the real one when absent. */
  fs?: SessionFileSystem;
}

const GIT_REF_OUTCOME_BY_ORIGIN_PROBE: Readonly<Record<OriginBranchProbeOutcome, GitRefProbeOutcome>> = {
  [ORIGIN_BRANCH_PROBE_OUTCOME.PRESENT]: GIT_REF_PROBE_OUTCOME.PRESENT_ON_ORIGIN,
  [ORIGIN_BRANCH_PROBE_OUTCOME.ABSENT]: GIT_REF_PROBE_OUTCOME.ABSENT_FROM_ORIGIN,
  [ORIGIN_BRANCH_PROBE_OUTCOME.UNANSWERABLE]: GIT_REF_PROBE_OUTCOME.UNANSWERABLE,
};

/**
 * Probes whether the recorded ref exists as an exact `origin` remote-tracking
 * branch through the git module's owning probe — the one owner of the
 * remote-branch lookup — and renames its outcome into the reconcile domain's
 * probe vocabulary.
 */
async function probeGitRef(ref: string, cwd: string, git: GitDependencies): Promise<GitRefProbeOutcome> {
  return GIT_REF_OUTCOME_BY_ORIGIN_PROBE[await probeOriginBranch(ref, cwd, git)];
}

/**
 * Probes one recorded entry by attempting to read it as a file: readable is
 * confirmed territory, an absent path or a directory is a discrepancy, and any
 * other read failure means the entry could not be evaluated.
 */
async function probeEntry(
  listedPath: string,
  cwd: string,
  deps: ReconcileDependencies,
): Promise<EntryProbeOutcome> {
  try {
    await deps.readFile(resolve(cwd, listedPath), SESSION_FILE_ENCODING);
    return ENTRY_PROBE_OUTCOME.READABLE_FILE;
  } catch (error) {
    const code = error instanceof Error && "code" in error ? error.code : undefined;
    if (code === SESSION_FILE_ERROR_CODE.NOT_FOUND) return ENTRY_PROBE_OUTCOME.ABSENT;
    if (code === ENTRY_DIRECTORY_ERROR_CODE) return ENTRY_PROBE_OUTCOME.DIRECTORY;
    return ENTRY_PROBE_OUTCOME.UNREADABLE;
  }
}

/**
 * Executes the reconcile command: loads the session, probes every recorded
 * reference, and returns the findings as JSON — one verdict per reference.
 *
 * @throws {SessionNotFoundError} When no status directory holds the session
 */
export async function reconcileCommand(options: ReconcileOptions): Promise<string> {
  const deps = options.deps ?? RECONCILE_DEPS;
  const cwd = options.cwd ?? CONFIG_PROCESS_CWD.read();
  const config = await resolveSessionConfigSurfacingWarning(
    options.sessionsDir,
    options.onWarning,
    cwd,
    options.deps?.git,
  );

  const { content } = await resolveSession(options.sessionId, config, options.fs);
  const findings = await resolveReferences(parseSessionMetadata(content), cwd, deps);
  return JSON.stringify(findings, null, RECONCILE_JSON_INDENT);
}

/** Probes every reference a session records against the state `deps` reads, one finding per reference. */
export async function resolveReferences(
  metadata: SessionMetadata,
  cwd: string,
  deps: ReconcileDependencies,
): Promise<ReconcileFinding[]> {
  const gitRef = metadata.git_ref === "" ? undefined : await probeGitRef(metadata.git_ref, cwd, deps.git);
  const specs = await probeEntries(metadata.specs, cwd, deps);
  const files = await probeEntries(metadata.files, cwd, deps);
  return reconcileReferences(metadata, { gitRef, specs, files });
}

async function probeEntries(
  entries: readonly string[],
  cwd: string,
  deps: ReconcileDependencies,
): Promise<EntryProbeOutcome[]> {
  const outcomes: EntryProbeOutcome[] = [];
  for (const entry of entries) {
    outcomes.push(await probeEntry(entry, cwd, deps));
  }
  return outcomes;
}
