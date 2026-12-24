/**
 * Order of arrival scenarios over an in-memory host: several guards wait at the same time, and the
 * one that arrived first starts first, whatever ends, stops, or interrupts the others.
 */

import { describe, expect, it } from "vitest";

import { NOT_READY_EXIT_CODE, RESULT_STATUS } from "@/lib/host-command-lock";
import {
  arbitraryArrivalGapMs,
  arbitraryChildRunMs,
  arbitraryDelaySets,
  arbitraryLongPauseMs,
  arbitraryRetryJitters,
  arbitrarySettledMomentMs,
  arbitraryWaitSecondsBeyondSpan,
  CLEAN_EXIT_CODE,
  FIRST_TICKET_NUMBER,
  NUMBERS_BEFORE_A_LONGER_ONE,
  secondsToMs,
  STATED_LIMITS,
} from "@testing/generators/host-command-lock/host-command-lock";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  HALT,
  INTERFERENCE,
  MemoryHost,
  type NumberedTicket,
  TICKET_STEP,
} from "@testing/harnesses/host-command-lock/host-command-lock";

const { MAX_READING_GAP_MS, NO_SIGN_OF_WAITING_MS, READING_INTERVAL_MS, READINGS_SPAN_MS } = STATED_LIMITS;
const gapMs = sampleGeneratedValue(arbitraryArrivalGapMs());
const settledMs = sampleGeneratedValue(arbitrarySettledMomentMs());
const childRunMs = sampleGeneratedValue(arbitraryChildRunMs());
const pauseMs = sampleGeneratedValue(arbitraryLongPauseMs());
const [shortDelay, longDelay] = [...sampleGeneratedValue(arbitraryRetryJitters(2))].sort((a, b) => a - b);
const clean = { childExitCode: CLEAN_EXIT_CODE, childRunMs };

describe("commands that arrived one after the other while another command holds the slot", () => {
  it.each(sampleGeneratedValue(arbitraryDelaySets(4)))(
    "start one at a time in the order of their arrival with the randomized delays %i, %i, %i, and %i",
    async (...delays) => {
      const host = new MemoryHost();
      const slot = host.occupySlot();
      const guards = delays.map((delay, index) => host.launchAt(index * gapMs, { ...clean, retryJitters: [delay] }));
      host.at(settledMs, slot.release);

      await Promise.all(guards.map((guard) => guard.report));

      const [firstNumber] = guards.map((guard) => guard.ticketNumber as number);
      expect(host.startOrder()).toEqual(guards);
      expect(guards.map((guard) => guard.ticketNumber)).toEqual(guards.map((_, index) => firstNumber + index));
      expect(
        host.spawns.slice(1).every((next, index) => next.spawnedAtMs >= (host.spawns[index].exitedAtMs as number)),
      ).toBe(true);
      expect(host.numbersLinkedUnlocked).toEqual([]);
      expect(host.namesUnlinkedUnlocked).toEqual([]);
      expect(host.ticketNames()).toEqual([]);
    },
  );
});

describe("commands whose ticket numbers gain a digit while they wait", () => {
  it.each(NUMBERS_BEFORE_A_LONGER_ONE)(
    "take the numbers above %i one by one and start in the order of their arrival",
    async (heldNumber) => {
      const host = new MemoryHost();
      const slot = host.occupySlot();
      const ticket = host.holdTicket(heldNumber);
      const guards = [0, 1, 2].map((place) => host.launchAt(place * gapMs, clean));
      host.at(settledMs, () => {
        ticket.release();
        slot.release();
      });

      await Promise.all(guards.map((guard) => guard.report));

      expect(guards.map((guard) => guard.ticketNumber)).toEqual([1, 2, 3].map((step) => heldNumber + step));
      expect(host.startOrder()).toEqual(guards);
    },
  );
});

describe("a listed ticket whose owner is admitted before the next command opens it", () => {
  it("does not end the waiting command, which starts", async () => {
    const host = new MemoryHost();
    const ticket = host.holdTicket(FIRST_TICKET_NUMBER);
    let opened = false;
    const guard = host.launch({
      ...clean,
      beforeTicketOpen: () => {
        opened = true;
        ticket.release();
      },
    });

    const { result } = await guard.report;

    expect(opened).toBe(true);
    expect(result?.started).toBe(true);
    expect(guard.startedAtMs).toBeLessThan(READINGS_SPAN_MS + READING_INTERVAL_MS);
  });
});

describe("two commands that read the same highest number", () => {
  it("hold different numbers and start in the order of these numbers", async () => {
    const host = new MemoryHost();
    const slot = host.occupySlot();
    const first = host.launch(clean);
    const second = host.launchAt(gapMs, { ...clean, listsBeforeTicketOf: first });
    host.at(settledMs, slot.release);

    await Promise.all([first.report, second.report]);

    expect(second.numbersFoundTaken).toContain(first.ticketNumber);
    expect(second.ticketNumber).toBeGreaterThan(first.ticketNumber as number);
    expect(host.startOrder()).toEqual([first, second]);
  });
});

describe("a command that halts between creating its ticket and locking it", () => {
  it.each(Object.values(HALT))("shows no numbered ticket and holds nobody back when it is %s", async (as) => {
    const host = new MemoryHost();
    const halted = host.launch({ halt: { after: TICKET_STEP.CREATED, as } });
    let numbered: readonly NumberedTicket[] | undefined;
    let names: readonly string[] = [];
    host.at(0, () => {
      numbered = host.numberedTickets();
      names = host.ticketNames();
    });
    const other = host.launchAt(gapMs, clean);

    await other.report;

    expect(names).toHaveLength(1);
    expect(numbered).toEqual([]);
    expect(host.startOrder()).toEqual([other]);
    expect(other.startedAtMs).toBeLessThan(gapMs + READINGS_SPAN_MS + READING_INTERVAL_MS);
    expect(halted.reported).toBeUndefined();
  });
});

describe("a first waiting command that is killed", () => {
  it("loses its ticket to the next one, which starts in its place", async () => {
    const host = new MemoryHost();
    const slot = host.occupySlot();
    const killed = host.launch(clean);
    const next = host.launchAt(gapMs, clean);
    const last = host.launchAt(2 * gapMs, clean);
    host.at(settledMs, () => host.kill(killed));
    host.at(settledMs + 1, slot.release);
    let ticketsAtStart: number[] = [];
    host.at(settledMs + READING_INTERVAL_MS, () => {
      ticketsAtStart = host.numberedTickets().map((ticket) => ticket.number);
    });

    await Promise.all([next.report, last.report]);

    expect(host.startOrder()).toEqual([next, last]);
    expect(next.startedAtMs).toBeLessThan(settledMs + READING_INTERVAL_MS);
    expect(killed.ticketNumber).toBeDefined();
    expect(ticketsAtStart).not.toContain(killed.ticketNumber);
    expect(host.namesUnlinkedUnlocked).toEqual([]);
  });
});

describe("a first waiting command that is stopped", () => {
  it("is passed over after 15 seconds without a sign, keeps its ticket, and goes first again once it shows one", async () => {
    const host = new MemoryHost();
    const slot = host.occupySlot();
    const longRunMs = NO_SIGN_OF_WAITING_MS + childRunMs;
    let ticketsWhilePassed: number[] = [];
    const stopped = host.launch(clean);
    const passing = host.launchAt(gapMs, {
      childExitCode: CLEAN_EXIT_CODE,
      childRunMs: longRunMs,
      onSpawn: () =>
        host.after(longRunMs - 1, () => {
          ticketsWhilePassed = host.numberedTickets().map((ticket) => ticket.number);
          host.resume(stopped);
        }),
    });
    const later = [2, 3].map((place) => host.launchAt(place * gapMs, clean));
    let lastSignAtMs = Number.NaN;
    host.at(settledMs, () => {
      lastSignAtMs = stopped.renewalsAtMs[stopped.renewalsAtMs.length - 1];
      host.stop(stopped);
      slot.release();
    });

    await Promise.all([stopped, passing, ...later].map((guard) => guard.report));

    expect(passing.startedAtMs).toBeGreaterThanOrEqual(lastSignAtMs + NO_SIGN_OF_WAITING_MS);
    expect(passing.startedAtMs).toBeLessThan(lastSignAtMs + NO_SIGN_OF_WAITING_MS + READING_INTERVAL_MS);
    expect(ticketsWhilePassed).toContain(stopped.ticketNumber);
    expect(host.startOrder()).toEqual([passing, stopped, ...later]);
  });

  it("is not passed over when it goes on before 15 seconds are over", async () => {
    const host = new MemoryHost();
    const slot = host.occupySlot();
    const stopped = host.launch(clean);
    const second = host.launchAt(gapMs, clean);
    host.at(settledMs, () => {
      host.stop(stopped);
      slot.release();
    });
    host.at(settledMs + MAX_READING_GAP_MS + 1, () => host.resume(stopped));

    await Promise.all([stopped.report, second.report]);

    expect(host.startOrder()).toEqual([stopped, second]);
  });

  it("is passed over only after 15 new seconds when the next one was itself away for more than ten", async () => {
    const host = new MemoryHost();
    const slot = host.occupySlot();
    const stopped = host.launch(clean);
    const next = host.launchAt(gapMs, clean);
    host.at(settledMs, () => {
      host.stop(stopped);
      host.stop(next);
      slot.release();
    });
    host.at(settledMs + pauseMs, () => host.resume(next));

    await next.report;

    const resumedAtMs = settledMs + pauseMs;
    expect(next.startedAtMs).toBeGreaterThanOrEqual(resumedAtMs + NO_SIGN_OF_WAITING_MS);
    expect(next.startedAtMs).toBeLessThan(resumedAtMs + NO_SIGN_OF_WAITING_MS + READING_INTERVAL_MS);
    expect(host.startOrder()).toEqual([next]);
  });
});

describe("several waiting commands on a host whose clocks jump", () => {
  it.each([
    ["a sleep of the host", (host: MemoryHost) => host.sleepHost(pauseMs)],
    ["a jump of the wall clock forwards", (host: MemoryHost) => host.jumpWallClock(pauseMs)],
    ["a jump of the wall clock backwards", (host: MemoryHost) => host.jumpWallClock(-pauseMs)],
  ])("start in the order of their arrival after %s by more than 15 seconds", async (_name, disturb) => {
    const host = new MemoryHost();
    const slot = host.occupySlot();
    let disturbed = false;
    const first = host.launch({
      ...clean,
      retryJitters: [longDelay],
      onRenewal: () => {
        if (disturbed || host.nowMs() < settledMs) return;
        disturbed = true;
        // The later commands look at the order before the first one renews its ticket again.
        host.after(1, () => {
          slot.release();
          disturb(host);
        });
      },
    });
    const later = [1, 2].map((place) => host.launchAt(place * gapMs, { ...clean, retryJitters: [shortDelay] }));

    await Promise.all([first, ...later].map((guard) => guard.report));

    expect(disturbed).toBe(true);
    expect(host.startOrder()).toEqual([first, ...later]);
  });
});

describe("a ticket file left behind without its owner", () => {
  it.each(Object.values(TICKET_STEP))(
    "is removed by another waiting command when its owner was killed right after the file was %s",
    async (after) => {
      const host = new MemoryHost();
      const slot = host.occupySlot();
      host.launch({ halt: { after, as: HALT.KILLED } });
      let namesLeft: readonly string[] = [];
      host.at(0, () => {
        namesLeft = host.ticketNames();
      });
      const other = host.launchAt(gapMs, clean);
      host.at(settledMs, slot.release);

      await other.report;

      expect(namesLeft.length).toBeGreaterThan(0);
      expect(host.startOrder()).toEqual([other]);
      expect(host.ticketNames()).toEqual([]);
      expect(host.namesUnlinkedUnlocked).toEqual([]);
    },
  );
});

describe("a live command whose ticket file another one removed before it was linked", () => {
  it.each(Object.values(INTERFERENCE))("still gets a place in the order after %s", async (interference) => {
    const host = new MemoryHost();
    const slot = host.occupySlot();
    const live = host.launch({ ...clean, interference });
    const later = host.launchAt(gapMs, clean);
    host.at(settledMs, slot.release);

    await Promise.all([live.report, later.report]);

    expect(live.interfered).toBe(true);
    expect(live.reported?.result?.started).toBe(true);
    expect(later.ticketNumber).toBeGreaterThan(live.ticketNumber as number);
    expect(host.startOrder()).toEqual([live, later]);
    expect(host.numbersLinkedUnlocked).toEqual([]);
    expect(host.namesUnlinkedUnlocked).toEqual([]);
  });
});

describe("commands that wait on two lock files in one directory", () => {
  it.each([
    ["the first", false],
    ["the second", true],
  ])("do not hold each other back when the slot of %s frees up first", async (_name, swapped) => {
    const host = new MemoryHost();
    const paths = [host.identity.lockPath, host.identity.siblingLockPath];
    const [early, late] = swapped ? [...paths].reverse() : paths;
    const earlySlot = host.occupySlot(early);
    const lateSlot = host.occupySlot(late);
    const lateMs = settledMs + 2 * (childRunMs + READING_INTERVAL_MS);
    const onLate = [0, 2].map((place) => host.launchAt(place * gapMs, { ...clean, lockPath: late }));
    const onEarly = [1, 3].map((place) => host.launchAt(place * gapMs, { ...clean, lockPath: early }));
    host.at(settledMs, earlySlot.release);
    host.at(lateMs, lateSlot.release);

    await Promise.all([...onLate, ...onEarly].map((guard) => guard.report));

    expect(host.startOrder()).toEqual([...onEarly, ...onLate]);
    expect(onEarly[1].startedAtMs).toBeLessThan(lateMs);
  });
});

describe("a waiting command that reaches its wait cap", () => {
  it("leaves no ticket, lets the commands behind it move up, and starts after them when it is called again", async () => {
    const host = new MemoryHost();
    const slot = host.occupySlot();
    const waitSeconds = sampleGeneratedValue(arbitraryWaitSecondsBeyondSpan());
    const capMs = secondsToMs(waitSeconds);
    const capped = host.launch({ ...clean, waitSeconds });
    const behind = [1, 2].map((place) => host.launchAt(place * gapMs, clean));
    let ticketsAfterCap: number[] = [];
    host.at(capMs + READING_INTERVAL_MS, () => {
      ticketsAfterCap = host.numberedTickets().map((ticket) => ticket.number);
    });
    const again = host.launchAt(capMs + READING_INTERVAL_MS + 1, clean);
    host.at(capMs + READING_INTERVAL_MS + settledMs, slot.release);

    await Promise.all([capped, ...behind, again].map((guard) => guard.report));

    expect(capped.reported).toMatchObject({
      exitCode: NOT_READY_EXIT_CODE,
      result: { started: false, status: RESULT_STATUS.NOT_READY },
    });
    expect(ticketsAfterCap).toEqual(behind.map((guard) => guard.ticketNumber));
    expect(host.startOrder()).toEqual([...behind, again]);
    expect(host.namesUnlinkedUnlocked).toEqual([]);
  });
});

describe("a ticket no longer held whose number a new ticket took", () => {
  it("leaves the new ticket in place when the command that found the old one goes on", async () => {
    const host = new MemoryHost();
    const slot = host.occupySlot();
    const ended = host.launch(clean);
    const finder = host.launchAt(gapMs, { ...clean, ticketReplacedBeforeRemoval: true });
    host.at(settledMs, () => host.kill(ended));
    host.at(settledMs + 1, slot.release);

    await finder.report;

    expect(host.replacement?.number).toBe(ended.ticketNumber);
    expect(host.numberedTickets()).toEqual([host.replacement]);
    expect(host.startOrder()).toEqual([finder]);
  });
});
