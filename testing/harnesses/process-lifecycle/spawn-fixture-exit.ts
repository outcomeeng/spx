/**
 * Exit resolution of the spawn-fixture harness: translates a child's exit code and terminating
 * signal through the POSIX `128 + signal` convention, with no process of its own.
 */

import { constants as osConstants } from "node:os";

const SIGNAL_NUMBERS: Readonly<Partial<Record<string, number>>> = osConstants.signals;

export const SPAWN_FIXTURE_SIGNAL_BASE_EXIT_CODE = 128;
export const SPAWN_FIXTURE_UNKNOWN_EXIT_CODE = -1;

export function resolveSpawnFixtureExitCode(code: number | null, signal: string | null): number {
  if (signal === null) {
    return code ?? SPAWN_FIXTURE_UNKNOWN_EXIT_CODE;
  }

  const signalNumber = SIGNAL_NUMBERS[signal];
  return signalNumber === undefined
    ? SPAWN_FIXTURE_UNKNOWN_EXIT_CODE
    : SPAWN_FIXTURE_SIGNAL_BASE_EXIT_CODE + signalNumber;
}
