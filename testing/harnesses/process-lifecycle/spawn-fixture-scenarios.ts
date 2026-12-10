/**
 * Child-process scripts the spawn-fixture tests run through `node -e`: each script is one fixture
 * resource, so the tests own no Node event names or script text of their own.
 */

import { SPAWN_FIXTURE_STREAM_EVENTS } from "@testing/harnesses/process-lifecycle/spawn-fixture";

const STDOUT_WRITE_INTERVAL_MS = 1;
const MULTIBYTE_STDOUT_CODE_POINT = 0x111;

/** The `node` flag that evaluates the script that follows it. */
export const NODE_EVAL_FLAG = "-e";

/** Writes its first argument to stdout and its second to stderr, then exits with its third. */
export const RESULT_CAPTURE_SCRIPT = [
  "process.stdout.write(process.argv[1]);",
  "process.stderr.write(process.argv[2]);",
  "process.exit(Number(process.argv[3]));",
].join("");

/** Sends itself the signal its first argument names. */
export const SIGNAL_EXIT_SCRIPT = "process.kill(process.pid, process.argv[1]);";

/** Writes its first argument to stdout every millisecond, and exits with its second once stdout raises an error. */
export const MARKER_WRITER_SCRIPT = [
  `process.stdout.on(${
    JSON.stringify(SPAWN_FIXTURE_STREAM_EVENTS.ERROR)
  }, () => process.exit(Number(process.argv[2])));`,
  `setInterval(() => process.stdout.write(process.argv[1]), ${STDOUT_WRITE_INTERVAL_MS});`,
].join("");

/** A text of the given ASCII prefix followed by the two-byte character U+0111. */
export function createMultibyteStdoutText(asciiPrefix: string): string {
  return `${asciiPrefix}${String.fromCodePoint(MULTIBYTE_STDOUT_CODE_POINT)}`;
}
