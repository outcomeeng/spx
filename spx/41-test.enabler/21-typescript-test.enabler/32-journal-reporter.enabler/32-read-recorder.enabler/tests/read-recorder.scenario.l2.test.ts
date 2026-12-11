import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { READ_RECORDER_META_KEY } from "@/test/languages/read-recorder";
import type {} from "@/test/languages/read-recorder-setup";
import { VITEST_FILE_STATUS } from "@/test/languages/typescript";
import {
  createSharedReadRecorderWorkspace,
  observeFsRestoration,
  observeRecordedReadRun,
  observeRecorderEffects,
  READ_IMPORT_FORM,
  SETUP_PLACEMENT,
  type SharedReadRecorderWorkspace,
} from "@testing/harnesses/testing/read-recorder";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("read recorder over a real Vitest module", () => {
  let workspace: SharedReadRecorderWorkspace | undefined;

  function requireWorkspace(): SharedReadRecorderWorkspace {
    if (workspace === undefined) throw new Error("Shared read-recorder workspace not initialized");
    return workspace;
  }

  beforeAll(async () => {
    workspace = await createSharedReadRecorderWorkspace();
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    if (workspace !== undefined) await workspace.cleanup();
  });

  it("leaves the absolute path of the data file the module read in the module's metadata", async () => {
    const observation = await observeRecordedReadRun(requireWorkspace(), READ_IMPORT_FORM.DEFAULT);
    expect(observation.recordedPaths).toContain(observation.dataFilePath);
  });

  it("leaves the absolute path of the data file the module read through a named node:fs import binding in the module's metadata", async () => {
    const observation = await observeRecordedReadRun(requireWorkspace(), READ_IMPORT_FORM.NAMED);
    expect(observation.recordedPaths).toContain(observation.dataFilePath);
  });

  it("leaves the absolute path of the data file the module read in the module's metadata when the built setup file runs outside every package hierarchy", async () => {
    const observation = await observeRecordedReadRun(
      requireWorkspace(),
      READ_IMPORT_FORM.DEFAULT,
      SETUP_PLACEMENT.DETACHED_BUILD,
    );
    expect(observation.recordedPaths).toContain(observation.dataFilePath);
  });

  it("leaves no recorder entry in the module's metadata when the module read no file", async () => {
    const observation = await observeRecordedReadRun(requireWorkspace(), READ_IMPORT_FORM.NONE);
    expect(observation.moduleMetaKeys).not.toContain(READ_RECORDER_META_KEY);
  });

  it("reports the same test results, output, and files with and without the recorder, and adds only its metadata entry", async () => {
    const { recorded, baseline } = await observeRecorderEffects(requireWorkspace());

    expect(recorded.moduleState).toBe(VITEST_FILE_STATUS.PASSED);
    expect(recorded.moduleState).toBe(baseline.moduleState);
    expect(recorded.readContent).toBe(recorded.dataFileContent);
    expect(recorded.readContent).toEqual(baseline.readContent);
    expect(recorded.files).toEqual(baseline.files);
    expect(recorded.consoleOutput).toEqual(baseline.consoleOutput);
    expect(baseline.moduleMetaKeys).not.toContain(READ_RECORDER_META_KEY);
    expect(recorded.moduleMetaKeys).toContain(READ_RECORDER_META_KEY);
  });

  it("restores every wrapped real node:fs function and named module binding to its original value", () => {
    const { before, installed, after } = observeFsRestoration();

    for (const [key, originalValue] of before) {
      expect(after.get(key), key).toBe(originalValue);
    }
    expect([...installed].some(([key, value]) => before.get(key) !== value)).toBe(true);
  });
});
