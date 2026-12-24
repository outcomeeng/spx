import { describe, expect, it } from "vitest";

import {
  createHandlers,
  createRegistry,
  type LifecycleHandlers,
  lifecycleProcessRunner,
} from "@/lib/process-lifecycle";
import { defaultEslintProcessRunner } from "@/validation/steps/eslint";
import { defaultFormattingProcessRunner } from "@/validation/steps/formatting";
import { defaultKnipProcessRunner } from "@/validation/steps/knip";
import { defaultTypeScriptProcessRunner } from "@/validation/steps/typescript";
import { RecordingExitController } from "@testing/harnesses/process-lifecycle/lifecycle";

describe("lifecycle exit codes", () => {
  it.each([
    { end: "SIGINT", invoke: (handlers: LifecycleHandlers) => handlers.onSigint(), exitCode: 130 },
    { end: "SIGTERM", invoke: (handlers: LifecycleHandlers) => handlers.onSigterm(), exitCode: 143 },
    { end: "EPIPE on stdout", invoke: (handlers: LifecycleHandlers) => handlers.onEpipe(), exitCode: 0 },
    {
      end: "an uncaught exception",
      invoke: (handlers: LifecycleHandlers) => handlers.onUncaught(new Error()),
      exitCode: 1,
    },
  ])("maps $end to exit code $exitCode", ({ invoke, exitCode }) => {
    const exitController = new RecordingExitController();
    const handlers = createHandlers({ registry: createRegistry(), exitController });

    invoke(handlers);

    expect(exitController.exits).toEqual([exitCode]);
  });
});

describe("validation ProcessRunner defaults", () => {
  it.each([
    { step: "ESLint step", runner: defaultEslintProcessRunner },
    { step: "formatting step", runner: defaultFormattingProcessRunner },
    { step: "Knip step", runner: defaultKnipProcessRunner },
    { step: "TypeScript step", runner: defaultTypeScriptProcessRunner },
  ])("maps the $step default to the shared lifecycle runner", ({ runner }) => {
    expect(runner).toBe(lifecycleProcessRunner);
  });
});
