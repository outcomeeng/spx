/**
 * Generator of process scripts: distinct commands, each with an exit code or a signal and its
 * output, and the working directory and environment each call passes.
 *
 * @module generators/test-environment/recording-process-runner
 */

import { constants } from "node:os";

import * as fc from "fast-check";

import type { ScriptedProcess } from "@testing/harnesses/test-environment/recording-process-runner";

const MAX_COMMANDS = 6;
const MAX_ARGS = 4;
const MAX_ENV_ENTRIES = 3;
const MAX_EXIT_CODE = 255;
const TOKEN = fc.stringMatching(/^[a-z][a-z0-9-]{0,11}$/);
const ENV_NAME = fc.stringMatching(/^[A-Z][A-Z0-9_]{0,11}$/);
const PATH_ROOT = "/tmp";
const SIGNALS = Object.keys(constants.signals) as NodeJS.Signals[];

/** One call of a scripted command: the script entry and the options the caller passes. */
export type ProcessCall = {
  readonly scripted: ScriptedProcess;
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
};

const arbitraryExit = fc.oneof(
  fc.record({ exitCode: fc.integer({ min: 0, max: MAX_EXIT_CODE }), signal: fc.constant(null) }),
  fc.record({ exitCode: fc.constant(null), signal: fc.constantFrom(...SIGNALS) }),
);

const arbitraryCall: fc.Arbitrary<ProcessCall> = fc
  .record({
    command: TOKEN,
    args: fc.array(TOKEN, { maxLength: MAX_ARGS }),
    exit: arbitraryExit,
    stdout: fc.string(),
    stderr: fc.string(),
    cwd: fc.array(TOKEN, { minLength: 1, maxLength: MAX_ARGS }).map((segments) => [PATH_ROOT, ...segments].join("/")),
    env: fc.dictionary(ENV_NAME, fc.string(), { maxKeys: MAX_ENV_ENTRIES }),
  })
  .map(({ command, args, exit, stdout, stderr, cwd, env }) => ({
    scripted: { command, args, exitCode: exit.exitCode, signal: exit.signal, stdout, stderr },
    cwd,
    env,
  }));

/** Calls of distinct commands, in the order a caller starts them. */
export function arbitraryProcessCalls(): fc.Arbitrary<readonly ProcessCall[]> {
  return fc.uniqueArray(arbitraryCall, {
    maxLength: MAX_COMMANDS,
    selector: ({ scripted }) => JSON.stringify([scripted.command, ...scripted.args]),
  });
}

/** A script and one command it does not hold. */
export function arbitraryUnscriptedProcess(): fc.Arbitrary<{
  readonly script: readonly ScriptedProcess[];
  readonly command: string;
  readonly args: readonly string[];
}> {
  return fc
    .record({
      calls: arbitraryProcessCalls(),
      command: TOKEN,
      args: fc.array(TOKEN, { maxLength: MAX_ARGS }),
    })
    .filter(({ calls, command, args }) =>
      !calls.some(({ scripted }) =>
        scripted.command === command && JSON.stringify(scripted.args) === JSON.stringify(args)
      )
    )
    .map(({ calls, command, args }) => ({ script: calls.map(({ scripted }) => scripted), command, args }));
}

/** A command that runs this Node.js executable to write output and exit with a code. */
export type RealProcessCommand = {
  readonly command: string;
  readonly args: readonly string[];
};

const EVAL_FLAG = "-e";
const PRINTABLE_TEXT = fc.stringMatching(/^[ -~]{0,40}$/);
const MAX_REAL_EXIT_CODE = 125;

/** Commands that run this Node.js executable to write generated output and exit with a generated code. */
export function arbitraryRealProcessCommand(): fc.Arbitrary<RealProcessCommand> {
  return fc
    .record({
      stdout: PRINTABLE_TEXT,
      stderr: PRINTABLE_TEXT,
      exitCode: fc.integer({ min: 0, max: MAX_REAL_EXIT_CODE }),
    })
    .map(({ stdout, stderr, exitCode }) => ({
      command: process.execPath,
      args: [
        EVAL_FLAG,
        `process.stdout.write(${JSON.stringify(stdout)});process.stderr.write(${
          JSON.stringify(stderr)
        });process.exitCode=${exitCode};`,
      ],
    }));
}
