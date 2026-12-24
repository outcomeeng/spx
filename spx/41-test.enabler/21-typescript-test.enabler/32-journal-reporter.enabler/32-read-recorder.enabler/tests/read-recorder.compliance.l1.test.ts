import { describe, expect, it } from "vitest";

import { READ_RECORDER_META_KEY } from "@/test/languages/read-recorder";
import {
  installReadRecorder,
  READ_ENTRY_POINTS,
  READ_SURFACE,
  type ReadRecorderFunctionTable,
} from "@/test/languages/read-recorder-install";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { READ_ENCODING, READ_RECORDER_GENERATOR } from "@testing/generators/testing/read-recorder";
import { assertProperty, PROPERTY_CLASSIFICATION } from "@testing/harnesses/property/property";
import {
  observeInMemoryEntryPointDelegation,
  observeInMemoryInvalidTargetRead,
  observeInMemoryMetadataEffect,
  observeInMemoryTableRestoration,
  READ_OUTCOME_KIND,
  READ_TARGET,
} from "@testing/harnesses/testing/read-recorder-memory";

describe("read recorder wrapped entry points", () => {
  it("delegates every read entry point, for each encoding option, to the original function with its arguments, returns its result unchanged, and fails a failing read with the same error", async () => {
    const readCase = sampleGeneratedValue(READ_RECORDER_GENERATOR.readCase());

    for (const entryPoint of READ_ENTRY_POINTS) {
      for (const encoding of Object.values(READ_ENCODING)) {
        for (const targetState of Object.values(READ_TARGET)) {
          const { original, wrapped } = await observeInMemoryEntryPointDelegation(
            entryPoint,
            readCase,
            encoding,
            targetState,
          );

          expect(wrapped, [entryPoint.surface, entryPoint.name, encoding, targetState].join(".")).toEqual(original);
        }
      }
    }
  });

  it("hands the original function of every read entry point the whole argument list, flags, mode and callback included", () => {
    const callback = () => undefined;
    const options = { encoding: "utf8", flag: "r" };
    const cases = [
      { surface: READ_SURFACE.FS, name: "readFileSync", rest: [options] },
      { surface: READ_SURFACE.FS, name: "readFile", rest: [options, callback] },
      { surface: READ_SURFACE.FS, name: "openSync", rest: ["r+", 0o600] },
      { surface: READ_SURFACE.FS, name: "open", rest: ["r+", 0o600, callback] },
      { surface: READ_SURFACE.FS, name: "createReadStream", rest: [{ start: 1, end: 2 }] },
      { surface: READ_SURFACE.PROMISES, name: "readFile", rest: [options] },
      { surface: READ_SURFACE.PROMISES, name: "open", rest: ["r+", 0o600] },
    ];
    expect(cases.map(({ surface, name }) => ({ surface, name }))).toEqual(READ_ENTRY_POINTS);

    for (const { surface, name, rest } of cases) {
      const { fileName } = sampleGeneratedValue(READ_RECORDER_GENERATOR.readCase());
      const received: unknown[][] = [];
      const table: ReadRecorderFunctionTable = {
        [name]: (...args) => {
          received.push(args);
          return undefined;
        },
      };
      const tables = { [READ_SURFACE.FS]: {}, [READ_SURFACE.PROMISES]: {}, [surface]: table };
      const recorder = installReadRecorder({ tables, resolvePath: () => undefined });

      table[name](fileName, ...rest);
      recorder.restore();

      expect(received, `${surface}.${name}`).toEqual([[fileName, ...rest]]);
    }
  });

  it(
    "fails a read of an invalid target with the original function's own error and records nothing for it",
    async () => {
      for (const entryPoint of READ_ENTRY_POINTS) {
        await assertProperty(
          READ_RECORDER_GENERATOR.invalidReadTarget(),
          async (target) => {
            const { original, wrapped, recordedPaths } = await observeInMemoryInvalidTargetRead(entryPoint, target);

            expect(original.kind).toBe(READ_OUTCOME_KIND.FAILED);
            expect(wrapped).toEqual(original);
            expect(recordedPaths).toBeUndefined();
          },
          PROPERTY_CLASSIFICATION.SMALL_L1,
        );
      }
    },
  );

  it("restores every function of the injected table to its original value", () => {
    const { before, installed, after } = observeInMemoryTableRestoration();

    for (const [key, originalValue] of before) {
      expect(after.get(key), key).toBe(originalValue);
    }
    expect([...installed].some(([key, value]) => before.get(key) !== value)).toBe(true);
  });

  it("writes no file or output, alters no read return value, and leaves only its own metadata entry changed once restored", async () => {
    const readCase = sampleGeneratedValue(READ_RECORDER_GENERATOR.readCase());
    const observation = await observeInMemoryMetadataEffect(readCase);

    expect(observation.wrappedOutcome).toEqual(observation.originalOutcome);
    expect(observation.writes).toEqual([]);
    expect(observation.printed).toEqual([]);
    for (const [key, originalValue] of observation.tableBefore) {
      expect(observation.tableAfter.get(key), key).toBe(originalValue);
    }
    expect(observation.metadataAfter).toEqual({
      ...observation.metadataBefore,
      [READ_RECORDER_META_KEY]: [observation.targetPath],
    });
  });
});
