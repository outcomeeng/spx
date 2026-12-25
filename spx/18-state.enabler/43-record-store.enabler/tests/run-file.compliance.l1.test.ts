import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  createJsonlRunFile,
  createStateStoreRunToken,
  runFileName,
  STATE_STORE_DOMAIN,
  STATE_STORE_ERROR,
  STATE_STORE_PATH,
  STATE_STORE_TEXT_ENCODING,
} from "@/lib/state-store";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";

describe("record store run-file exclusive-create safety", () => {
  it("never overwrites a path that already exists at the candidate run path", async () => {
    const date = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.runDate());
    const runBytes = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.runIdBytes());
    const scopeDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const fs = createInMemoryStateStoreFileSystem();

    const token = createStateStoreRunToken({ date, randomBytes: () => runBytes });
    const runsDir = join(scopeDir, STATE_STORE_DOMAIN.TEST, STATE_STORE_PATH.RUNS_DIR);
    const runFilePath = join(runsDir, runFileName(token.runToken));
    const existingContent = `${JSON.stringify({ planted: true })}\n`;
    await fs.mkdir(dirname(runFilePath), { recursive: true });
    await fs.writeFile(runFilePath, existingContent);

    const created = await createJsonlRunFile(scopeDir, STATE_STORE_DOMAIN.TEST, {
      fs,
      now: () => date,
      randomBytes: () => runBytes,
    });

    expect(created).toEqual({ ok: false, error: STATE_STORE_ERROR.RUN_FILE_COLLISION_LIMIT });
    await expect(fs.readFile(runFilePath, STATE_STORE_TEXT_ENCODING)).resolves.toBe(existingContent);
  });
});
