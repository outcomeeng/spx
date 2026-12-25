/**
 * The order of arrival: each waiting command holds a numbered ticket, and the lowest number that is
 * held and in use has its turn.
 *
 * A ticket is a file in a directory beside the lock file. Its owner locks it before it gets its
 * number and keeps it locked while it waits, so the kernel frees the ticket of a process that ended.
 * Tickets decide the order alone; the slot itself is the lock on the orchestration lock file.
 *
 * @module lib/host-command-lock/arrival-order
 */
import { randomUUID } from "node:crypto";
import { join } from "node:path";

import type { LockBinding } from "./binding";
import { ARRIVAL_ORDER } from "./constants";
import type { HostCommandLockFilesystem } from "./filesystem";

export interface ArrivalOrderDeps {
  readonly filesystem: HostCommandLockFilesystem;
  readonly binding: LockBinding;
  readonly nowMs: () => number;
  /** The account that must own the ticket directory and every ticket. */
  readonly ownerUid: number | undefined;
}

export interface PlaceInOrder {
  /** Shows a sign of waiting, clears tickets nobody holds, and tells whether this command has its turn. */
  hasTurn(): boolean;
  /** Gives the place up and removes its ticket. */
  leave(): void;
}

/** A command's own ticket: its number, the path that names it, and the locked descriptor. */
interface Ticket {
  readonly number: number;
  readonly path: string;
  readonly descriptor: number;
}

/** What a waiting command has itself seen of an earlier ticket. */
interface Sighting {
  readonly fileId: string;
  readonly modifiedAtMs: number;
  readonly unchangedSinceMs: number;
}

const TICKET_NUMBER = /^\d+$/;
const DIGITS = /\d/g;
const LETTERS_FOR_DIGITS = "ghijklmnop";
const UNNUMBERED_PREFIX = "waiting-";
const NAME_TAKEN_CODE = "EEXIST";
const NOT_FOUND_CODE = "ENOENT";

function hasCode(error: unknown, code: string): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === code;
}

/** A file name that holds no digit and that no other file has. */
function unnumberedName(): string {
  return UNNUMBERED_PREFIX + randomUUID().replace(DIGITS, (digit) => LETTERS_FOR_DIGITS[Number(digit)]);
}

/** Whether the path still names the file the descriptor refers to. */
function pathNamesDescriptor(fs: HostCommandLockFilesystem, path: string, descriptor: number): boolean {
  return fs.fileIdOfPath(path) === fs.fileIdOfDescriptor(descriptor);
}

function assertOwnTicket(deps: ArrivalOrderDeps, descriptor: number, path: string): void {
  if (deps.filesystem.ownerOf(descriptor) !== deps.ownerUid || !deps.filesystem.isRegularFile(descriptor)) {
    throw new Error(`Not a ticket of this account: ${path}`);
  }
}

function openTicketDirectory(deps: ArrivalOrderDeps, directory: string): void {
  const fs = deps.filesystem;
  fs.ensureDirectory(directory);
  const descriptor = fs.openDirectory(directory);
  try {
    if (fs.ownerOf(descriptor) !== deps.ownerUid) throw new Error(`Not a directory of this account: ${directory}`);
  } finally {
    fs.close(descriptor);
  }
}

/** Links a locked file under the next free number; undefined when another command has removed the file. */
function linkNextNumber(fs: HostCommandLockFilesystem, directory: string, unnumberedPath: string): number | undefined {
  const numbers = fs.listDirectory(directory).filter((name) => TICKET_NUMBER.test(name)).map(Number);
  let number = numbers.reduce((highest, present) => Math.max(highest, present), 0) + 1;
  for (;;) {
    try {
      fs.linkFile(unnumberedPath, join(directory, String(number)));
      return number;
    } catch (error) {
      if (hasCode(error, NOT_FOUND_CODE)) return undefined;
      if (!hasCode(error, NAME_TAKEN_CODE)) throw error;
      number += 1;
    }
  }
}

/** Creates one file and turns it into a ticket; undefined when another command took the file away first. */
function tryToTakeTicket(deps: ArrivalOrderDeps, directory: string): Ticket | undefined {
  const fs = deps.filesystem;
  const unnumberedPath = join(directory, unnumberedName());
  const descriptor = fs.createTicketFile(unnumberedPath);
  let ticket: Ticket | undefined;
  try {
    assertOwnTicket(deps, descriptor, unnumberedPath);
    if (!deps.binding.tryLock(descriptor)) return undefined;
    if (!pathNamesDescriptor(fs, unnumberedPath, descriptor)) return undefined;
    const number = linkNextNumber(fs, directory, unnumberedPath);
    if (number === undefined) return undefined;
    fs.unlinkFile(unnumberedPath);
    ticket = { number, path: join(directory, String(number)), descriptor };
    return ticket;
  } finally {
    if (ticket === undefined) fs.close(descriptor);
  }
}

/** Opens another command's ticket; undefined when it is gone, because its owner was admitted or has ended. */
function openTicket(deps: ArrivalOrderDeps, path: string): number | undefined {
  try {
    return deps.filesystem.openTicketFile(path);
  } catch (error) {
    if (hasCode(error, NOT_FOUND_CODE)) return undefined;
    throw error;
  }
}

/** Takes the last place in the order of the lock file. */
export function takePlace(deps: ArrivalOrderDeps, lockPath: string): PlaceInOrder {
  const fs = deps.filesystem;
  const directory = `${lockPath}${ARRIVAL_ORDER.DIRECTORY_SUFFIX}`;
  openTicketDirectory(deps, directory);
  let taken = tryToTakeTicket(deps, directory);
  while (taken === undefined) taken = tryToTakeTicket(deps, directory);
  const own = taken;

  let sightings = new Map<number, Sighting>();
  let lastLookAtMs = deps.nowMs();

  /** Whether an earlier ticket that is held keeps this command waiting, by what it has itself seen. */
  const keepsWaiting = (number: number, descriptor: number, atMs: number): boolean => {
    const fileId = fs.fileIdOfDescriptor(descriptor);
    const modifiedAtMs = fs.modifiedAtMs(descriptor);
    const seen = sightings.get(number);
    if (seen?.fileId !== fileId || seen.modifiedAtMs !== modifiedAtMs) {
      sightings.set(number, { fileId, modifiedAtMs, unchangedSinceMs: atMs });
      return true;
    }
    return atMs - seen.unchangedSinceMs < ARRIVAL_ORDER.NO_SIGN_OF_WAITING_MS;
  };

  /** Clears the named ticket when nobody holds it; otherwise tells whether it keeps this command waiting. */
  const isAhead = (name: string, atMs: number): boolean => {
    const path = join(directory, name);
    const descriptor = openTicket(deps, path);
    if (descriptor === undefined) return false;
    try {
      assertOwnTicket(deps, descriptor, path);
      if (deps.binding.tryLock(descriptor)) {
        if (pathNamesDescriptor(fs, path, descriptor)) fs.unlinkFile(path);
        return false;
      }
      return TICKET_NUMBER.test(name) && keepsWaiting(Number(name), descriptor, atMs);
    } finally {
      fs.close(descriptor);
    }
  };

  return {
    hasTurn() {
      const atMs = deps.nowMs();
      if (atMs - lastLookAtMs > ARRIVAL_ORDER.MAX_LOOK_GAP_MS) sightings = new Map();
      lastLookAtMs = atMs;
      fs.renewModificationTime(own.descriptor);
      return fs.listDirectory(directory)
        .filter((name) => !TICKET_NUMBER.test(name) || Number(name) < own.number)
        .map((name) => isAhead(name, atMs))
        .every((ahead) => !ahead);
    },
    leave() {
      try {
        if (pathNamesDescriptor(fs, own.path, own.descriptor)) fs.unlinkFile(own.path);
      } finally {
        fs.close(own.descriptor);
      }
    },
  };
}
