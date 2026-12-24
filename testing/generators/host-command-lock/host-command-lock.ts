/**
 * Generators for the host command lock.
 *
 * Processor idle shares, wait caps, delays, and host identities draw from the domain the guard
 * judges. `STATED_LIMITS` holds the limits the governing text states, written here and not read
 * from the implementation, so a limit the implementation gets wrong fails a case. The oracle that
 * decides admission and order lives in the linked tests, never in a generator.
 */
import { dirname, join } from "node:path";

import * as fc from "fast-check";

import { LOCK_FILE_SEGMENTS, SUPPORTED_PLATFORM } from "@/lib/host-command-lock";

const MIN_CPU_COUNT = 1;
const MAX_CPU_COUNT = 64;
const PATH_SEGMENT = /^[a-z]{2,8}$/;
const MS_PER_SECOND = 1_000;

export function arbitraryCpuCount(): fc.Arbitrary<number> {
  return fc.integer({ min: MIN_CPU_COUNT, max: MAX_CPU_COUNT });
}

export function arbitraryPathSegment(): fc.Arbitrary<string> {
  return fc.stringMatching(PATH_SEGMENT);
}

/** `count` pairwise different labels, such as the names of concurrent guarded runs. */
export function arbitraryDistinctLabels(count: number): fc.Arbitrary<string[]> {
  return fc.uniqueArray(arbitraryPathSegment(), { minLength: count, maxLength: count });
}

/** Absolute directory paths used as environment values for the lock-path mapping. */
export function arbitraryAbsoluteDirectory(): fc.Arbitrary<string> {
  return fc.array(arbitraryPathSegment(), { minLength: 1, maxLength: 4 }).map((parts) => `/${parts.join("/")}`);
}

/** Relative directory paths: never starting with a slash. */
export function arbitraryRelativeDirectory(): fc.Arbitrary<string> {
  return fc.array(arbitraryPathSegment(), { minLength: 1, maxLength: 4 }).map((parts) => parts.join("/"));
}

const PLATFORM_NAMES = ["darwin", "linux", "win32"] as const;
const ARCHITECTURE_NAMES = ["arm64", "x64"] as const;

/** Every operating-system and architecture pair except the one supported platform. */
export const UNSUPPORTED_PLATFORMS: ReadonlyArray<{ readonly os: string; readonly arch: string }> = PLATFORM_NAMES
  .flatMap((os) => ARCHITECTURE_NAMES.map((arch) => ({ os, arch })))
  .filter((platform) => platform.os !== SUPPORTED_PLATFORM.os || platform.arch !== SUPPORTED_PLATFORM.arch);

const MIN_PROCESS_ID = 1_000;
const MAX_PROCESS_ID = 99_999;
const GUARD_PROCESS_COUNT = 12;
const CHILD_PROCESS_COUNT = 12;
const HOST_PROCESS_COUNT = GUARD_PROCESS_COUNT + CHILD_PROCESS_COUNT;
const MIN_DESCRIPTOR_NUMBER = 10;
const MAX_DESCRIPTOR_NUMBER = 200;
const MIN_DEVICE_NUMBER = 1;
const MAX_DEVICE_NUMBER = 1_048_576;
const MIN_INODE_NUMBER = 1;
const MAX_INODE_NUMBER = 1_073_741_824;
const MIN_EPOCH_MS = 1_500_000_000_000;
const MAX_EPOCH_MS = 1_900_000_000_000;
const MAX_COMMAND_WORDS = 3;
const RETRY_JITTER_LIMIT_MS = 500;

/** The identities one in-memory host reports: lock file, inodes, process ids, descriptor numbers, and instants. */
export interface HostIdentity {
  readonly lockPath: string;
  /** A second lock file in the directory of the first. */
  readonly siblingLockPath: string;
  readonly fileId: string;
  readonly otherFileId: string;
  /** The process id of the first guard on the host. */
  readonly supervisorPid: number;
  /** The process ids of every guard on the host, the first included. */
  readonly guardPids: readonly number[];
  readonly childPids: readonly number[];
  readonly firstDescriptor: number;
  readonly workingDirectory: string;
  readonly generatedRunId: string;
  readonly startedAtMs: number;
}

function arbitraryFileId(): fc.Arbitrary<string> {
  return fc
    .tuple(
      fc.integer({ min: MIN_DEVICE_NUMBER, max: MAX_DEVICE_NUMBER }),
      fc.integer({ min: MIN_INODE_NUMBER, max: MAX_INODE_NUMBER }),
    )
    .map(([device, inode]) => `${device}:${inode}`);
}

export function arbitraryHostIdentity(): fc.Arbitrary<HostIdentity> {
  return fc
    .record({
      lockDirectory: arbitraryAbsoluteDirectory(),
      siblingName: arbitraryPathSegment(),
      fileIds: fc.uniqueArray(arbitraryFileId(), { minLength: 2, maxLength: 2 }),
      processIds: fc.uniqueArray(fc.integer({ min: MIN_PROCESS_ID, max: MAX_PROCESS_ID }), {
        minLength: HOST_PROCESS_COUNT,
        maxLength: HOST_PROCESS_COUNT,
      }),
      firstDescriptor: fc.integer({ min: MIN_DESCRIPTOR_NUMBER, max: MAX_DESCRIPTOR_NUMBER }),
      workingDirectory: arbitraryAbsoluteDirectory(),
      generatedRunId: arbitraryPathSegment(),
      startedAtMs: fc.integer({ min: MIN_EPOCH_MS, max: MAX_EPOCH_MS }),
    })
    .map((drawn) => ({
      lockPath: join(drawn.lockDirectory, ...LOCK_FILE_SEGMENTS),
      siblingLockPath: join(dirname(join(drawn.lockDirectory, ...LOCK_FILE_SEGMENTS)), drawn.siblingName),
      fileId: drawn.fileIds[0],
      otherFileId: drawn.fileIds[1],
      supervisorPid: drawn.processIds[0],
      guardPids: drawn.processIds.slice(0, GUARD_PROCESS_COUNT),
      childPids: drawn.processIds.slice(GUARD_PROCESS_COUNT),
      firstDescriptor: drawn.firstDescriptor,
      workingDirectory: drawn.workingDirectory,
      generatedRunId: drawn.generatedRunId,
      startedAtMs: drawn.startedAtMs,
    }));
}

/** A command and its arguments. */
export function arbitraryCommand(): fc.Arbitrary<readonly string[]> {
  return fc.array(arbitraryPathSegment(), { minLength: 1, maxLength: MAX_COMMAND_WORDS });
}

/** `count` pairwise different randomized delays, each below the jitter bound of a busy retry. */
export function arbitraryRetryJitters(count: number): fc.Arbitrary<number[]> {
  return fc.uniqueArray(fc.integer({ min: 0, max: RETRY_JITTER_LIMIT_MS - 1 }), {
    minLength: count,
    maxLength: count,
  });
}

/** The exit code of a child that completes cleanly. */
export const CLEAN_EXIT_CODE = 0;

/** The limits the governing text states for the idle check, the order of arrival, and the wait cap. */
export const STATED_LIMITS = {
  MIN_IDLE_PERCENT: 30,
  READING_INTERVAL_MS: 5 * MS_PER_SECOND,
  READINGS_SPAN_MS: 10 * MS_PER_SECOND,
  MAX_READING_GAP_MS: 10 * MS_PER_SECOND,
  START_AFTER_BUSY_JOB_MS: 20 * MS_PER_SECOND,
  NO_SIGN_OF_WAITING_MS: 15 * MS_PER_SECOND,
  DEFAULT_WAIT_MS: 14_400 * MS_PER_SECOND,
} as const;

/** The processor when nothing runs. */
export const FULLY_IDLE_PERCENT = 100;
/** The processor when a job uses all of it. */
export const FULLY_BUSY_IDLE_PERCENT = 0;

const MAX_CPU_PAIRS = 16;

/**
 * Idle percentages of an even number of logical CPUs whose mean is exactly `meanPercent`, one CPU
 * of each pair above the mean and one below it wherever the mean leaves room.
 */
export function arbitraryIdlePercents(meanPercent: number): fc.Arbitrary<number[]> {
  const room = Math.min(meanPercent, FULLY_IDLE_PERCENT - meanPercent);
  return fc
    .array(fc.integer({ min: Math.min(1, room), max: room }), { minLength: 1, maxLength: MAX_CPU_PAIRS })
    .map((offsets) => offsets.flatMap((offset) => [meanPercent - offset, meanPercent + offset]));
}

/** An idle percentage at or above the stated limit. */
export function arbitraryPassingIdlePercent(): fc.Arbitrary<number> {
  return fc.integer({ min: STATED_LIMITS.MIN_IDLE_PERCENT, max: FULLY_IDLE_PERCENT });
}

/** An idle percentage below the stated limit. */
export function arbitraryFailingIdlePercent(): fc.Arbitrary<number> {
  return fc.integer({ min: 0, max: STATED_LIMITS.MIN_IDLE_PERCENT - 1 });
}

/** How many times a waiting command has read the processor once its readings span more than ten seconds. */
export function arbitraryReadCount(): fc.Arbitrary<number> {
  return fc.integer({ min: 4, max: 8 });
}

/** A pause of one process, or of the host, that is longer than the largest gap between readings. */
export function arbitraryOverGapMs(): fc.Arbitrary<number> {
  return fc.integer({ min: STATED_LIMITS.MAX_READING_GAP_MS + 1, max: 6 * STATED_LIMITS.MAX_READING_GAP_MS });
}

/** A pause that spans a reading and stays just below the largest gap between readings. */
export function arbitraryUnderGapMs(): fc.Arbitrary<number> {
  return fc.integer({
    min: STATED_LIMITS.MAX_READING_GAP_MS - MS_PER_SECOND,
    max: STATED_LIMITS.MAX_READING_GAP_MS - 2,
  });
}

/** A sleep of the host, or a jump of its wall clock, beyond the time after which a waiting command looks stopped. */
export function arbitraryLongPauseMs(): fc.Arbitrary<number> {
  return fc.integer({ min: STATED_LIMITS.NO_SIGN_OF_WAITING_MS + 1, max: 10 * STATED_LIMITS.NO_SIGN_OF_WAITING_MS });
}

/** A moment by which every command that arrived at the start holds passing readings on an idle host. */
export function arbitrarySettledMomentMs(): fc.Arbitrary<number> {
  return fc.integer({ min: 2 * STATED_LIMITS.READINGS_SPAN_MS, max: 6 * STATED_LIMITS.READINGS_SPAN_MS });
}

/** How long a guarded child runs. */
export function arbitraryChildRunMs(): fc.Arbitrary<number> {
  return fc.integer({ min: MS_PER_SECOND, max: 30 * MS_PER_SECOND });
}

/** A wait cap that expires after the readings span ten seconds, in seconds. */
export function arbitraryWaitSecondsBeyondSpan(): fc.Arbitrary<number> {
  const span = STATED_LIMITS.READINGS_SPAN_MS / MS_PER_SECOND;
  return fc.integer({ min: 2 * span, max: 10 * span });
}

/** A wait cap that expires before the readings can span ten seconds, in seconds. */
export function arbitraryWaitSecondsInsideSpan(): fc.Arbitrary<number> {
  return fc.integer({ min: 1, max: STATED_LIMITS.READINGS_SPAN_MS / MS_PER_SECOND - 1 });
}

/** The time between two arrivals; every arrival of one case falls within the first second. */
export function arbitraryArrivalGapMs(): fc.Arbitrary<number> {
  return fc.integer({ min: 1, max: 200 });
}

/** Load averages far above a CPU count. */
export function arbitraryLoadAveragesFarAbove(cpuCount: number): fc.Arbitrary<number[]> {
  const far = { min: 10 * cpuCount, max: 100 * cpuCount };
  return fc.array(fc.integer(far), { minLength: 3, maxLength: 3 });
}

/** The memory pressure level macOS reports on a host without pressure. */
export const NORMAL_MEMORY_PRESSURE_LEVEL = 1;

/** A memory pressure level above normal. */
export function arbitraryRaisedMemoryPressureLevel(): fc.Arbitrary<number> {
  return fc.constantFrom(2, 4);
}

/** Ticket numbers after which the second next one has a digit more, so that text and number sort differently. */
export const NUMBERS_BEFORE_A_LONGER_ONE: readonly number[] = [8, 98];

/** The number of the first ticket in an empty directory. */
export const FIRST_TICKET_NUMBER = 1;

/** The clock milliseconds of a wait cap given in seconds, and back. */
export function secondsToMs(seconds: number): number {
  return seconds * MS_PER_SECOND;
}

export function msToSeconds(ms: number): number {
  return ms / MS_PER_SECOND;
}

/** How many different randomized delays one waiting command draws in turn. */
export const RETRY_DELAY_COUNT = 3;

const DELAY_SETS = 5;

/** Sets of `count` randomized delays, one per waiting command, the first set in descending order. */
export function arbitraryDelaySets(count: number): fc.Arbitrary<number[][]> {
  return fc
    .array(arbitraryRetryJitters(count), { minLength: DELAY_SETS, maxLength: DELAY_SETS })
    .map(([first, ...others]) => [[...first].sort((a, b) => b - a), ...others]);
}
