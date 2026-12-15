import * as fc from "fast-check";

import { pathMatchesPrefix } from "@/config/primitives/path-filter";
import type { VerifyDriftedEntry, VerifyScopeReconciliationInput } from "@/domains/verify/reconciliation";
import { VERIFY_RECONCILIATION_INVENTORY } from "@/domains/verify/reconciliation";
import {
  buildAppendEvent,
  buildRunContextEvent,
  REVIEW_SCOPE_COVERAGE_STATE,
  VERIFY_APPEND_EVENT_TYPE,
  VERIFY_CHANGE_KIND,
  VERIFY_DRIVE_MODE,
  VERIFY_EXPECTATIONS_FIELD,
  VERIFY_EXPECTATIONS_SCHEMA_VERSION,
  VERIFY_SCOPE_PAYLOAD_FIELD,
  type VerifyChangeInventoryEntry,
  type VerifyChangeKind,
  type VerifyExpectations,
} from "@/domains/verify/verify";
import { CLOUDEVENTS_SPECVERSION, type JournalEvent, type JournalEventInput } from "@/lib/agent-run-journal";
import { arbitrarySourceFilePath } from "@testing/generators/literal/literal";

const MAX_CHANGE_ENTRIES = 6;
const MAX_ADDITIONAL_PATHS = 3;
const MAX_UNEXPECTED_PATHS = 3;
const MAX_RESOLVED_ONLY_ENTRIES = 3;
const MAX_SCOPE_EVENTS = 4;
const MAX_FINDING_EVENTS = 3;

const CHANGE_KINDS: readonly VerifyChangeKind[] = Object.values(VERIFY_CHANGE_KIND);
const OTHER_KIND: Readonly<Record<VerifyChangeKind, VerifyChangeKind>> = {
  [VERIFY_CHANGE_KIND.ADDED]: VERIFY_CHANGE_KIND.MODIFIED,
  [VERIFY_CHANGE_KIND.MODIFIED]: VERIFY_CHANGE_KIND.DELETED,
  [VERIFY_CHANGE_KIND.DELETED]: VERIFY_CHANGE_KIND.ADDED,
  [VERIFY_CHANGE_KIND.COPY_SOURCE]: VERIFY_CHANGE_KIND.MODIFIED,
};

/** How a run's judged scope treats one expected path: judged as the kind of evidence that accounts for it, not judged, or judged as the other kind of evidence. */
const JUDGMENT = {
  ACCOUNTED: "accounted",
  UNJUDGED: "unjudged",
  MISJUDGED: "misjudged",
} as const;
type Judgment = (typeof JUDGMENT)[keyof typeof JUDGMENT];
const JUDGMENTS: readonly Judgment[] = Object.values(JUDGMENT);

/** How the inventory the selector resolves to treats one recorded entry. */
const RESOLUTION = {
  KEPT: "kept",
  DROPPED: "dropped",
  RECLASSIFIED: "reclassified",
} as const;
type Resolution = (typeof RESOLUTION)[keyof typeof RESOLUTION];
const RESOLUTIONS: readonly Resolution[] = Object.values(RESOLUTION);

/** The reconciliation result a scenario's construction fixes. */
export interface ReconciliationExpectedResult {
  readonly unaccounted: readonly string[];
  readonly unexpected: readonly string[];
  readonly drifted: readonly VerifyDriftedEntry[];
  readonly reconciled: boolean;
}

/** One reconciliation input and the result its construction fixes. */
export interface ReconciliationScenario {
  readonly input: VerifyScopeReconciliationInput;
  readonly expected: ReconciliationExpectedResult;
}

/** One reconciliation scenario beside the same inputs reordered, with judged paths and excluded prefixes repeated. */
export interface ReconciliationDeterminismScenario extends ReconciliationScenario {
  readonly variant: VerifyScopeReconciliationInput;
}

/** One reconciliation scenario beside two journal histories that record the same run evidence differently. */
export interface ReconciliationHistoriesScenario extends ReconciliationScenario {
  readonly single: readonly JournalEvent[];
  readonly split: readonly JournalEvent[];
}

/** A reconciliation input whose bound expectations draw additional paths over a recorded inventory. */
export interface ReconciliationExpectationsScenario {
  readonly recordedInventory: readonly VerifyChangeInventoryEntry[];
  readonly expectations: VerifyExpectations;
  readonly judgedPaths: readonly string[];
  readonly judgedDeletions: readonly string[];
}

interface ScenarioShape {
  readonly entries: readonly {
    readonly kind: VerifyChangeKind;
    readonly judgment: Judgment;
    readonly resolution: Resolution;
  }[];
  readonly additional: readonly Judgment[];
  readonly unexpectedCount: number;
  readonly resolvedOnly: readonly VerifyChangeKind[];
}

const ORDINAL = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

function arbitraryShape(): fc.Arbitrary<ScenarioShape> {
  return fc.record({
    entries: fc.array(
      fc.record({
        kind: fc.constantFrom(...CHANGE_KINDS),
        judgment: fc.constantFrom(...JUDGMENTS),
        resolution: fc.constantFrom(...RESOLUTIONS),
      }),
      { maxLength: MAX_CHANGE_ENTRIES },
    ),
    additional: fc.array(fc.constantFrom(...JUDGMENTS), { maxLength: MAX_ADDITIONAL_PATHS }),
    unexpectedCount: fc.integer({ min: 0, max: MAX_UNEXPECTED_PATHS }),
    resolvedOnly: fc.array(fc.constantFrom(...CHANGE_KINDS), { maxLength: MAX_RESOLVED_ONLY_ENTRIES }),
  });
}

function shuffled<T>(items: readonly T[]): fc.Arbitrary<T[]> {
  return fc.shuffledSubarray([...items], { minLength: items.length, maxLength: items.length });
}

function shapePathCount(shape: ScenarioShape): number {
  return shape.entries.length + shape.additional.length + shape.unexpectedCount + shape.resolvedOnly.length;
}

interface BuiltScenario {
  readonly recordedInventory: readonly VerifyChangeInventoryEntry[];
  readonly additionalPaths: readonly string[];
  readonly judgedPaths: readonly string[];
  readonly judgedDeletions: readonly string[];
  readonly resolvedInventory: readonly VerifyChangeInventoryEntry[];
  readonly excludedPrefixes: readonly string[];
  readonly expected: ReconciliationExpectedResult;
}

function isExcludedPath(path: string, excludedPrefixes: readonly string[]): boolean {
  return excludedPrefixes.some((prefix) => pathMatchesPrefix(path, prefix));
}

function recordScenarioEntry(
  entry: ScenarioShape["entries"][number],
  path: string,
  excluded: boolean,
  state: {
    readonly recordedInventory: VerifyChangeInventoryEntry[];
    readonly resolvedInventory: VerifyChangeInventoryEntry[];
    readonly judgedPaths: string[];
    readonly judgedDeletions: string[];
    readonly unexpected: string[];
    readonly drifted: VerifyDriftedEntry[];
  },
  judge: (path: string, judgment: Judgment, accountingDeletion: boolean, excluded: boolean) => void,
): void {
  const recorded = { path, changeKind: entry.kind };
  state.recordedInventory.push(recorded);
  const isCopySourceOnly = entry.kind === VERIFY_CHANGE_KIND.COPY_SOURCE;
  if (isCopySourceOnly) {
    if (entry.judgment !== JUDGMENT.UNJUDGED) {
      if (entry.judgment === JUDGMENT.ACCOUNTED) state.judgedPaths.push(path);
      else state.judgedDeletions.push(path);
      state.unexpected.push(path);
    }
  } else {
    judge(path, entry.judgment, entry.kind === VERIFY_CHANGE_KIND.DELETED, excluded);
  }
  if (entry.resolution === RESOLUTION.KEPT) {
    state.resolvedInventory.push(recorded);
    return;
  }
  if (!isCopySourceOnly && !excluded) {
    state.drifted.push({ ...recorded, inventory: VERIFY_RECONCILIATION_INVENTORY.RECORDED });
  }
  if (entry.resolution === RESOLUTION.RECLASSIFIED) {
    const reclassified = { path, changeKind: OTHER_KIND[entry.kind] };
    state.resolvedInventory.push(reclassified);
    if (!excluded) {
      state.drifted.push({ ...reclassified, inventory: VERIFY_RECONCILIATION_INVENTORY.RESOLVED });
    }
  }
}

function buildScenario(
  shape: ScenarioShape,
  paths: readonly string[],
  excludedPrefixes: readonly string[] = [],
): BuiltScenario {
  let cursor = 0;
  const take = (): string => paths[cursor++];
  const recordedInventory: VerifyChangeInventoryEntry[] = [];
  const resolvedInventory: VerifyChangeInventoryEntry[] = [];
  const judgedPaths: string[] = [];
  const judgedDeletions: string[] = [];
  const unaccounted: string[] = [];
  const drifted: VerifyDriftedEntry[] = [];

  const judge = (path: string, judgment: Judgment, accountingDeletion: boolean, excluded = false): void => {
    if (judgment === JUDGMENT.UNJUDGED) {
      if (!excluded) unaccounted.push(path);
      return;
    }
    const accounting = judgment === JUDGMENT.ACCOUNTED;
    if (accounting !== accountingDeletion) judgedPaths.push(path);
    else judgedDeletions.push(path);
    if (excluded) unexpected.push(path);
    else if (!accounting) unaccounted.push(path);
  };

  const unexpected: string[] = [];
  const state = { recordedInventory, resolvedInventory, judgedPaths, judgedDeletions, unexpected, drifted };
  for (const entry of shape.entries) {
    const path = take();
    recordScenarioEntry(entry, path, isExcludedPath(path, excludedPrefixes), state, judge);
  }
  const additionalPaths = shape.additional.map((judgment) => {
    const path = take();
    judge(path, judgment, false);
    return path;
  });
  for (let index = 0; index < shape.unexpectedCount; index += 1) {
    const path = take();
    (index % 2 === 0 ? judgedPaths : judgedDeletions).push(path);
    unexpected.push(path);
  }
  for (const kind of shape.resolvedOnly) {
    const path = take();
    const entry = { path, changeKind: kind };
    resolvedInventory.push(entry);
    if (kind !== VERIFY_CHANGE_KIND.COPY_SOURCE && !isExcludedPath(path, excludedPrefixes)) {
      drifted.push({ ...entry, inventory: VERIFY_RECONCILIATION_INVENTORY.RESOLVED });
    }
  }

  const sortedDrift = [...drifted].sort((left, right) =>
    ORDINAL(left.path, right.path) || ORDINAL(left.changeKind, right.changeKind)
    || ORDINAL(left.inventory, right.inventory)
  );
  const sortedUnaccounted = [...unaccounted].sort(ORDINAL);
  const sortedUnexpected = [...unexpected].sort(ORDINAL);
  return {
    recordedInventory,
    additionalPaths,
    judgedPaths,
    judgedDeletions,
    resolvedInventory,
    excludedPrefixes,
    expected: {
      unaccounted: sortedUnaccounted,
      unexpected: sortedUnexpected,
      drifted: sortedDrift,
      reconciled: sortedUnaccounted.length === 0 && sortedUnexpected.length === 0 && sortedDrift.length === 0,
    },
  };
}

function expectationsOf(additionalPaths: readonly string[]): VerifyExpectations {
  return {
    [VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION]: VERIFY_EXPECTATIONS_SCHEMA_VERSION,
    [VERIFY_EXPECTATIONS_FIELD.ADDITIONAL_PATHS]: [...additionalPaths],
  };
}

function prefixFromPath(path: string, useParent: boolean): string {
  if (!useParent) return path;
  const slash = path.lastIndexOf("/");
  return slash > 0 ? path.slice(0, slash) : path;
}

function arbitraryExcludedPrefixesFor(paths: readonly string[]): fc.Arbitrary<readonly string[]> {
  return fc
    .tuple(
      fc.subarray([...paths]),
      fc.array(fc.boolean(), { minLength: paths.length, maxLength: paths.length }),
      fc.array(arbitrarySourceFilePath(), { minLength: 1, maxLength: 2 }),
    )
    .map(([selectedPaths, parentFlags, extraPrefixes]) => [
      ...selectedPaths.map((path, index) => prefixFromPath(path, parentFlags[index] ?? false)),
      ...extraPrefixes,
    ]);
}

function arbitraryBuiltScenario(withExcludedPrefixes = false): fc.Arbitrary<BuiltScenario> {
  return arbitraryShape().chain((shape) =>
    fc
      .uniqueArray(arbitrarySourceFilePath(), { minLength: shapePathCount(shape), maxLength: shapePathCount(shape) })
      .chain((paths) =>
        withExcludedPrefixes
          ? arbitraryExcludedPrefixesFor(paths).map((excludedPrefixes) => buildScenario(shape, paths, excludedPrefixes))
          : fc.constant(buildScenario(shape, paths))
      )
  );
}

function inputOf(
  built: BuiltScenario,
  lists: {
    readonly recordedInventory: readonly VerifyChangeInventoryEntry[];
    readonly judgedPaths: readonly string[];
    readonly judgedDeletions: readonly string[];
    readonly resolvedInventory: readonly VerifyChangeInventoryEntry[];
    readonly excludedPrefixes?: readonly string[];
  },
): VerifyScopeReconciliationInput {
  return { ...lists, expectations: expectationsOf(built.additionalPaths) };
}

function arbitraryRepeated<T>(items: readonly T[]): fc.Arbitrary<T[]> {
  return fc.subarray([...items]).chain((repeats) => shuffled([...items, ...repeats]));
}

function arbitraryScenario(): fc.Arbitrary<ReconciliationScenario> {
  return arbitraryBuiltScenario().chain((built) =>
    fc
      .tuple(
        shuffled(built.recordedInventory),
        shuffled(built.judgedPaths),
        shuffled(built.judgedDeletions),
        shuffled(built.resolvedInventory),
      )
      .map(([recordedInventory, judgedPaths, judgedDeletions, resolvedInventory]) => ({
        input: inputOf(built, { recordedInventory, judgedPaths, judgedDeletions, resolvedInventory }),
        expected: built.expected,
      }))
  );
}

function arbitraryDeterminismScenario(): fc.Arbitrary<ReconciliationDeterminismScenario> {
  return arbitraryBuiltScenario(true).chain((built) =>
    fc
      .tuple(
        shuffled(built.recordedInventory),
        shuffled(built.judgedPaths),
        shuffled(built.judgedDeletions),
        shuffled(built.resolvedInventory),
        shuffled(built.excludedPrefixes),
        shuffled(built.recordedInventory),
        arbitraryRepeated(built.judgedPaths),
        arbitraryRepeated(built.judgedDeletions),
        shuffled(built.resolvedInventory),
        arbitraryRepeated(built.excludedPrefixes),
      )
      .map((
        [
          recorded,
          files,
          deletions,
          resolved,
          excluded,
          recordedVariant,
          filesVariant,
          deletionsVariant,
          resolvedVariant,
          excludedVariant,
        ],
      ) => ({
        input: inputOf(built, {
          recordedInventory: recorded,
          judgedPaths: files,
          judgedDeletions: deletions,
          resolvedInventory: resolved,
          excludedPrefixes: excluded,
        }),
        variant: inputOf(built, {
          recordedInventory: recordedVariant,
          judgedPaths: filesVariant,
          judgedDeletions: deletionsVariant,
          resolvedInventory: resolvedVariant,
          excludedPrefixes: excludedVariant,
        }),
        expected: built.expected,
      }))
  );
}

const HISTORY_RUN_TOKEN = "reconciliation-run";
const HISTORY_EVENT_SOURCE = "reconciliation-history";
const HISTORY_STREAM_ID = "reconciliation-stream";
const HISTORY_EPOCH_MS = 0;
const HISTORY_EVENT_INTERVAL_MS = 1_000;
const HISTORY_FIRST_SEQUENCE = 1;

function recordedAt(index: number): Date {
  return new Date(HISTORY_EPOCH_MS + index * HISTORY_EVENT_INTERVAL_MS);
}

function journalEventsOf(inputs: readonly JournalEventInput[]): readonly JournalEvent[] {
  return inputs.map((input, index) => ({
    ...input,
    specversion: CLOUDEVENTS_SPECVERSION,
    streamid: HISTORY_STREAM_ID,
    runid: HISTORY_RUN_TOKEN,
    seq: HISTORY_FIRST_SEQUENCE + index,
  }));
}

function scopeEventInput(
  index: number,
  judgedPaths: readonly string[],
  judgedDeletions: readonly string[],
  coverageState: string,
): JournalEventInput {
  return {
    ...buildAppendEvent({
      eventType: VERIFY_APPEND_EVENT_TYPE.SCOPE,
      idempotencyKey: `${HISTORY_EVENT_SOURCE}-scope-${index}`,
      payload: {
        coverageState,
        ...(judgedPaths.length === 0 ? {} : { [VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_PATHS]: [...judgedPaths] }),
        ...(judgedDeletions.length === 0
          ? {}
          : { [VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_DELETIONS]: [...judgedDeletions] }),
      },
      at: recordedAt(index),
    }),
  };
}

function findingEventInput(index: number): JournalEventInput {
  return buildAppendEvent({
    eventType: VERIFY_APPEND_EVENT_TYPE.FINDING,
    idempotencyKey: `${HISTORY_EVENT_SOURCE}-finding-${index}`,
    payload: { index },
    at: recordedAt(index),
  });
}

function runContextEventInput(built: BuiltScenario): JournalEventInput {
  return buildRunContextEvent({
    runToken: HISTORY_RUN_TOKEN,
    driveMode: VERIFY_DRIVE_MODE.CALLER,
    changeInventory: built.recordedInventory,
    expectations: expectationsOf(built.additionalPaths),
    at: recordedAt(0),
  });
}

function arbitrarySplitScopeEvents(built: BuiltScenario): fc.Arbitrary<JournalEventInput[]> {
  const coverageStates = Object.values(REVIEW_SCOPE_COVERAGE_STATE);
  return fc
    .tuple(
      fc.array(fc.constantFrom(...coverageStates), { minLength: 1, maxLength: MAX_SCOPE_EVENTS }),
      arbitraryRepeated(built.judgedPaths),
      arbitraryRepeated(built.judgedDeletions),
      fc.array(fc.nat({ max: MAX_SCOPE_EVENTS - 1 }), { maxLength: built.judgedPaths.length * 2 + 2 }),
    )
    .map(([states, files, deletions, assignments]) => {
      const chunks = states.map(() => ({ files: [] as string[], deletions: [] as string[] }));
      const slotOf = (position: number): number =>
        (assignments[position % Math.max(assignments.length, 1)] ?? position) % chunks.length;
      files.forEach((path, position) => chunks[slotOf(position)].files.push(path));
      deletions.forEach((path, position) => chunks[slotOf(position + files.length)].deletions.push(path));
      return chunks.map((chunk, index) => scopeEventInput(index + 1, chunk.files, chunk.deletions, states[index]));
    });
}

function arbitraryHistoriesScenario(): fc.Arbitrary<ReconciliationHistoriesScenario> {
  return arbitraryBuiltScenario(true).chain((built) =>
    fc
      .tuple(
        arbitrarySplitScopeEvents(built),
        fc.constantFrom(...Object.values(REVIEW_SCOPE_COVERAGE_STATE)),
        fc.integer({ min: 0, max: MAX_FINDING_EVENTS }),
        shuffled(built.resolvedInventory),
        shuffled(built.excludedPrefixes),
      )
      .chain(([splitScopes, singleState, findingCount, resolvedInventory, excludedPrefixes]) =>
        shuffled([
          ...splitScopes,
          ...Array.from({ length: findingCount }, (_, index) => findingEventInput(MAX_SCOPE_EVENTS + 1 + index)),
        ]).map((splitBody) => ({
          input: inputOf(built, {
            recordedInventory: built.recordedInventory,
            judgedPaths: built.judgedPaths,
            judgedDeletions: built.judgedDeletions,
            resolvedInventory,
            excludedPrefixes,
          }),
          expected: built.expected,
          single: journalEventsOf([
            runContextEventInput(built),
            scopeEventInput(1, built.judgedPaths, built.judgedDeletions, singleState),
          ]),
          split: journalEventsOf([runContextEventInput(built), ...splitBody]),
        }))
      )
  );
}

function arbitraryExpectationsScenario(): fc.Arbitrary<ReconciliationExpectationsScenario> {
  return arbitraryBuiltScenario().chain((built) =>
    fc.tuple(fc.subarray([...built.recordedInventory.map((entry) => entry.path)]), shuffled(built.judgedPaths)).map((
      [overlapping, judgedPaths],
    ) => ({
      recordedInventory: built.recordedInventory,
      expectations: expectationsOf([...built.additionalPaths, ...overlapping]),
      judgedPaths,
      judgedDeletions: built.judgedDeletions,
    }))
  );
}

/**
 * The ways a checkout's working tree and index are dirtied without a commit: each acts on the
 * path the changeset changes, the path a move or copy produces, or a path outside the changeset.
 */
export const RECONCILIATION_WORKING_TREE_ACTION = {
  MODIFY_CHANGED_PATH: "modify-changed-path",
  REMOVE_CHANGED_PATH: "remove-changed-path",
  STAGE_REMOVAL_OF_CHANGED_PATH: "stage-removal-of-changed-path",
  STAGE_NEW_TARGET_PATH: "stage-new-target-path",
  WRITE_UNTRACKED_TARGET_PATH: "write-untracked-target-path",
  WRITE_UNRELATED_UNTRACKED_PATH: "write-unrelated-untracked-path",
} as const;

export type ReconciliationWorkingTreeAction =
  (typeof RECONCILIATION_WORKING_TREE_ACTION)[keyof typeof RECONCILIATION_WORKING_TREE_ACTION];

/** One dirtying step: an action and the file content it writes where it writes one. */
export interface ReconciliationWorkingTreeStep {
  readonly action: ReconciliationWorkingTreeAction;
  readonly content: string;
}

const MAX_WORKING_TREE_STEPS = 4;

function arbitraryWorkingTreeDirtying(): fc.Arbitrary<readonly ReconciliationWorkingTreeStep[]> {
  return fc.array(
    fc.record({
      action: fc.constantFrom(...Object.values(RECONCILIATION_WORKING_TREE_ACTION)),
      content: fc.string({ maxLength: 40 }),
    }),
    { minLength: 1, maxLength: MAX_WORKING_TREE_STEPS },
  );
}

/** Every way of dirtying a checkout, each once, in the order the actions are declared. */
function arbitraryEveryWorkingTreeDirtying(): fc.Arbitrary<readonly ReconciliationWorkingTreeStep[]> {
  const actions = Object.values(RECONCILIATION_WORKING_TREE_ACTION);
  return fc
    .array(fc.string({ maxLength: 40 }), { minLength: actions.length, maxLength: actions.length })
    .map((contents) => actions.map((action, index) => ({ action, content: contents[index] ?? "" })));
}

const GIT_FAILURE_MESSAGE_PATTERN = /^[a-z]{16,32}$/;

/** The error text a failing git invocation reports. */
function arbitraryGitFailureMessage(): fc.Arbitrary<string> {
  return fc.stringMatching(GIT_FAILURE_MESSAGE_PATTERN);
}

/** Generators of the reconciliation domain: inputs with the result their construction fixes. */
export const RECONCILIATION_TEST_GENERATOR = {
  gitFailureMessage: arbitraryGitFailureMessage,
  workingTreeDirtying: arbitraryWorkingTreeDirtying,
  everyWorkingTreeDirtying: arbitraryEveryWorkingTreeDirtying,
  scenario: arbitraryScenario,
  determinismScenario: arbitraryDeterminismScenario,
  historiesScenario: arbitraryHistoriesScenario,
  expectationsScenario: arbitraryExpectationsScenario,
} as const;
