/**
 * Level-2 harness that runs one command as a real process in a working directory and collects its
 * outcome, so a test compares the recording process runner with a real run.
 *
 * @module harnesses/test-environment/process-boundary
 */

import { lifecycleProcessRunner } from "@/lib/process-lifecycle";
import {
  collectProcessOutcome,
  type ProcessOutcome,
} from "@testing/harnesses/test-environment/recording-process-runner";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

const TEMP_DIR_PREFIX = "spx-recording-process-runner-";

/** Runs the callback with a fresh working directory, removed when it returns or throws. */
export function withProcessBoundaryDir<T>(callback: (cwd: string) => Promise<T>): Promise<T> {
  return withTempDir(TEMP_DIR_PREFIX, callback);
}

/** The exit code or signal and the whole output of the command, run as a real process in `cwd`. */
export function runRealProcess(command: string, args: readonly string[], cwd: string): Promise<ProcessOutcome> {
  return collectProcessOutcome(lifecycleProcessRunner.spawn(command, args, { cwd }));
}
