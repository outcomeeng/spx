/**
 * Guarded-supervision exit mapping: the status the supervisor reports for each
 * way a child can end, with the signal oracle taken from the operating system.
 */

import { constants as osConstants } from "node:os";

import { describe, expect, it } from "vitest";

import { guardedExitStatus } from "@/lib/process-lifecycle";
import { EXIT_CODE_DOMAIN } from "@testing/generators/process-lifecycle/guarded-supervision";
import { createRecordingGuardedContext } from "@testing/harnesses/process-lifecycle/guarded-supervision";

describe("guarded-supervision exit mapping", () => {
  it.each(Object.entries(osConstants.signals) as Array<[NodeJS.Signals, number]>)(
    "maps a child ended by %s to 128 plus its signal number",
    (signal, number) => {
      expect(guardedExitStatus(null, signal)).toBe(128 + number);
    },
  );

  it("maps every child exit code to itself", () => {
    const mismatched = EXIT_CODE_DOMAIN.filter((code) => guardedExitStatus(code, null) !== code);

    expect(mismatched).toEqual([]);
  });

  it("maps a child exit with no code and no signal to a status other than 0", () => {
    expect(guardedExitStatus(null, null)).not.toBe(0);
  });
});

describe("guarded-supervision signal forwarding", () => {
  it.each(
    [
      { signal: "SIGINT", status: 130 },
      { signal: "SIGTERM", status: 143 },
      { signal: "SIGHUP", status: 129 },
    ] as const,
  )("sends a received $signal once to the child's process group and reports $status", async ({ signal, status }) => {
    const context = createRecordingGuardedContext();

    const running = context.supervisor.run(context.request);
    context.target.deliver(signal);
    context.child.emitExit(null, signal);

    expect(await running).toBe(status);
    expect(context.groupKills).toEqual([{ pid: context.child.pid, signal }]);
  });
});
