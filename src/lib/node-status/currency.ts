import { join } from "node:path";

import { type ProbeCompositePin, sameProbeCompositePin } from "@/domains/verify/probe-manifest";
import { type FileTree, nodeFileTree } from "@/lib/file-system/file-tree";
import { changedPathsForWorktreeComparison } from "@/lib/git/changed-paths";
import { committedFileContent } from "@/lib/git/release";
import type { GitDependencies } from "@/lib/git/root";

import {
  NODE_STATUS_CLAIM_FIELD,
  NODE_STATUS_CLAIM_SECTION,
  type NodeStatusClaimEntry,
  type NodeStatusClaimSection,
} from "./claim";
import { NODE_STATUS_EVIDENCE_OUTCOME } from "./classify";
import { isLinkFormatOnlyEdit, isSpecPath } from "./link-format";

/** Whether a result's pin still holds against the checkout. */
export const NODE_STATUS_CURRENCY = {
  CURRENT: "current",
  NOT_CURRENT: "not-current",
  UNPINNED: "unpinned",
} as const;

export type NodeStatusCurrency = (typeof NODE_STATUS_CURRENCY)[keyof typeof NODE_STATUS_CURRENCY];

/** The sections whose results stay current across a link-format edit to a spec they read. */
const LINK_TOLERANT_SECTIONS: ReadonlySet<NodeStatusClaimSection> = new Set([
  NODE_STATUS_CLAIM_SECTION.AUDIT,
  NODE_STATUS_CLAIM_SECTION.EVIDENCE,
]);

/** What a pin comparison asks of git: the paths that differ from a commit, whether a spec's change is link-format only, and optionally the active composite probe tuple. */
export interface PinChangeReader {
  /** Paths that differ between `commit` and the checkout, or `undefined` when the commit cannot be compared. */
  changedPaths(commit: string): Promise<ReadonlySet<string> | undefined>;
  linkFormatOnlyEdit(commit: string, specPath: string): Promise<boolean>;
  /** Active composite probe tuple for the checkout when checking `probe` entry currency; absent when no composite override is active. */
  activeCompositePin?(key?: string): Promise<ProbeCompositePin | undefined>;
}

/** Resolves the checkout's active composite probe tuple for a probe key, or supplies a single fixed tuple. */
export type ActiveProbeCompositePinSource =
  | ProbeCompositePin
  | ((key?: string) => Promise<ProbeCompositePin | undefined> | ProbeCompositePin | undefined);

export interface PinChangeReaderOptions {
  readonly productDir: string;
  readonly git: GitDependencies;
  /** The files of the checkout; the real file system when absent. */
  readonly files?: FileTree;
  /** Active composite probe tuple for validating `probe` entry `compositePin` currency. */
  readonly activeCompositePin?: ActiveProbeCompositePinSource;
}

/** A pin-change reader over git that compares each distinct commit with the checkout once. */
export function createPinChangeReader(options: PinChangeReaderOptions): PinChangeReader {
  const files = options.files ?? nodeFileTree;
  const changedByCommit = new Map<string, Promise<ReadonlySet<string> | undefined>>();
  return {
    changedPaths(commit) {
      const cached = changedByCommit.get(commit);
      if (cached !== undefined) return cached;
      const compared = changedPathsForWorktreeComparison({
        git: options.git,
        productDir: options.productDir,
        base: commit,
      }).then(
        (paths): ReadonlySet<string> | undefined => new Set(paths),
        (): ReadonlySet<string> | undefined => undefined,
      );
      changedByCommit.set(commit, compared);
      return compared;
    },
    async linkFormatOnlyEdit(commit, specPath) {
      const before = await committedFileContent(commit, specPath, options.productDir, options.git);
      if (before === null) return false;
      let after: string;
      try {
        after = await files.readText(join(options.productDir, specPath));
      } catch {
        return false;
      }
      return isLinkFormatOnlyEdit(before, after, specPath);
    },
    ...(options.activeCompositePin === undefined
      ? {}
      : {
        async activeCompositePin(key?: string) {
          const source = options.activeCompositePin;
          if (source === undefined) return undefined;
          return typeof source === "function" ? await source(key) : source;
        },
      }),
  };
}

/**
 * Whether a result's pin holds: no path it read differs between its commit and the checkout, and
 * for a `probe` entry its eight-digest `compositePin` is present, matches its pin commit, and
 * agrees with the checkout's active composite probe tuple when supplied. An audit or evidence
 * result also stays current when every changed pinned path is a spec changed only in link format.
 */
export async function resultCurrency(
  section: NodeStatusClaimSection,
  entry: NodeStatusClaimEntry,
  reader: PinChangeReader,
  key?: string,
): Promise<NodeStatusCurrency> {
  const commit = entry[NODE_STATUS_CLAIM_FIELD.COMMIT];
  const read = entry[NODE_STATUS_CLAIM_FIELD.READ];
  if (entry[NODE_STATUS_CLAIM_FIELD.VERDICT] === NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN) {
    return NODE_STATUS_CURRENCY.UNPINNED;
  }
  if (commit === undefined || read === undefined) return NODE_STATUS_CURRENCY.NOT_CURRENT;
  if (section === NODE_STATUS_CLAIM_SECTION.PROBE) {
    const compositePin = entry[NODE_STATUS_CLAIM_FIELD.COMPOSITE_PIN];
    if (compositePin === undefined || compositePin.commitSha !== commit) {
      return NODE_STATUS_CURRENCY.NOT_CURRENT;
    }
    const activeTuple = await reader.activeCompositePin?.(key);
    if (activeTuple !== undefined && !sameProbeCompositePin(compositePin, activeTuple)) {
      return NODE_STATUS_CURRENCY.NOT_CURRENT;
    }
  }
  const changed = await reader.changedPaths(commit);
  if (changed === undefined) return NODE_STATUS_CURRENCY.NOT_CURRENT;
  const changedRead = read.filter((path) => changed.has(path));
  if (changedRead.length === 0) return NODE_STATUS_CURRENCY.CURRENT;
  if (!LINK_TOLERANT_SECTIONS.has(section)) return NODE_STATUS_CURRENCY.NOT_CURRENT;
  for (const path of changedRead) {
    if (!isSpecPath(path) || !(await reader.linkFormatOnlyEdit(commit, path))) {
      return NODE_STATUS_CURRENCY.NOT_CURRENT;
    }
  }
  return NODE_STATUS_CURRENCY.CURRENT;
}
