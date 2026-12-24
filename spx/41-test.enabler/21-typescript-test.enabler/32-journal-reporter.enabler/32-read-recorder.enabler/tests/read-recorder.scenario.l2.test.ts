import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { READ_RECORDER_META_KEY } from "@/test/languages/read-recorder";
import type {} from "@/test/languages/read-recorder-setup";
import { VITEST_FILE_STATUS } from "@/test/languages/typescript";
import {
  createSharedReadRecorderWorkspace,
  observeFsRestoration,
  observeRecorderEffects,
  READ_IMPORT_FORM,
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

  it("reports the same results, output, and files with and without the detached built recorder across default and named node:fs reads and a read through a relative path to a symbolic link, recording the data file's real path in each module's metadata", async () => {
    const { recorded, baseline } = await observeRecorderEffects(requireWorkspace());

    for (const form of Object.values(READ_IMPORT_FORM)) {
      const recordedModule = recorded.modules[form];
      const baselineModule = baseline.modules[form];
      expect(recordedModule.moduleState).toBe(VITEST_FILE_STATUS.PASSED);
      expect(recordedModule.moduleState).toBe(baselineModule.moduleState);
      expect(recordedModule.readContent).toBe(recorded.dataFileContent);
      expect(recordedModule.readContent).toEqual(baselineModule.readContent);
      expect(baselineModule.moduleMetaKeys).not.toContain(READ_RECORDER_META_KEY);
      expect(recordedModule.moduleMetaKeys).toContain(READ_RECORDER_META_KEY);
      expect(recordedModule.recordedPaths).toContain(recorded.dataFilePath);
    }
    expect(recorded.files).toEqual(baseline.files);
    expect(recorded.consoleOutput).toEqual(baseline.consoleOutput);
  });

  it("restores every wrapped real node:fs function and named module binding to its original value", () => {
    const { before, installed, after } = observeFsRestoration();

    for (const [key, originalValue] of before) {
      expect(after.get(key), key).toBe(originalValue);
    }
    expect([...installed].some(([key, value]) => before.get(key) !== value)).toBe(true);
  });
});
