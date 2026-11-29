/**
 * A process runner that answers each command from scripted exits and output, records every command
 * it receives, and starts no process.
 *
 * @module harnesses/test-environment/recording-process-runner
 */

import type { ChildProcess, SpawnOptions } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";

import type { ProcessRunner } from "@/lib/process-lifecycle";

/** The outcome a scripted command reports: its exit code or signal, and its output. */
export type ProcessOutcome = {
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
};

/** One command the script holds, with the outcome the runner reports for it. */
export type ScriptedProcess = ProcessOutcome & {
  readonly command: string;
  readonly args: readonly string[];
};

/** One command the runner received, as the caller started it. */
export type RecordedProcess = {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string | undefined;
  readonly env: NodeJS.ProcessEnv | undefined;
};

export interface RecordingProcessRunner extends ProcessRunner {
  /** Every command received so far, in the order received. */
  readonly received: readonly RecordedProcess[];
}

const CHILD_EVENT = { SPAWN: "spawn", EXIT: "exit", CLOSE: "close" } as const;
const NO_PID = undefined;

/** The message of the error an unscripted command raises, naming the command and its arguments. */
export function unscriptedProcessMessage(command: string, args: readonly string[]): string {
  return `The recording process runner holds no script for: ${[command, ...args].join(" ")}`;
}

function scriptKey(command: string, args: readonly string[]): string {
  return JSON.stringify([command, ...args]);
}

function scriptedChild(outcome: ProcessOutcome): ChildProcess {
  const child = new EventEmitter() as EventEmitter & {
    stdout: PassThrough;
    stderr: PassThrough;
    stdin: PassThrough;
    pid: number | undefined;
    exitCode: number | null;
    signalCode: NodeJS.Signals | null;
    killed: boolean;
    kill: () => boolean;
  };
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.stdin = new PassThrough();
  child.pid = NO_PID;
  child.exitCode = null;
  child.signalCode = null;
  child.killed = false;
  child.kill = () => false;
  setImmediate(() => {
    child.emit(CHILD_EVENT.SPAWN);
    child.stdout.end(outcome.stdout);
    child.stderr.end(outcome.stderr);
    child.exitCode = outcome.exitCode;
    child.signalCode = outcome.signal;
    child.emit(CHILD_EVENT.EXIT, outcome.exitCode, outcome.signal);
    setImmediate(() => child.emit(CHILD_EVENT.CLOSE, outcome.exitCode, outcome.signal));
  });
  return child as unknown as ChildProcess;
}

/** A runner over the script; a command the script does not hold throws, naming the command. */
export function createRecordingProcessRunner(script: readonly ScriptedProcess[]): RecordingProcessRunner {
  const outcomes = new Map(script.map((entry) => [scriptKey(entry.command, entry.args), entry]));
  const received: RecordedProcess[] = [];
  return {
    received,
    spawn(command: string, args: readonly string[], options?: SpawnOptions): ChildProcess {
      received.push({
        command,
        args: [...args],
        cwd: options?.cwd === undefined ? undefined : String(options.cwd),
        env: options?.env,
      });
      const outcome = outcomes.get(scriptKey(command, args));
      if (outcome === undefined) throw new Error(unscriptedProcessMessage(command, args));
      return scriptedChild(outcome);
    },
  };
}

/** Collects the exit code or signal and the whole output of a started child. */
export function collectProcessOutcome(child: ChildProcess): Promise<ProcessOutcome> {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.once("error", reject);
    child.once(CHILD_EVENT.CLOSE, (exitCode: number | null, signal: NodeJS.Signals | null) => {
      resolve({ exitCode, signal, stdout, stderr });
    });
  });
}
