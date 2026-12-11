import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  appendJsonlRecord,
  createJsonlRunFile,
  createStateStoreRunToken,
  readLatestJsonlRecord,
  runFileName,
  STATE_STORE_DOMAIN,
  STATE_STORE_ERROR,
  STATE_STORE_PATH,
  STATE_STORE_TEXT_ENCODING,
} from "@/lib/state-store";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

describe("Scenario L2: record store against the real file system", () => {
  it("reads the second appended JSONL record in memory and on disk and writes nothing through a planted symlink", async () => {
    const [firstRecord, secondRecord] = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.jsonRecordPair());
    const date = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.runDate());
    const runBytes = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.runIdBytes());
    const memoryScopeDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const memoryFs = createInMemoryStateStoreFileSystem();
    const recordFileName = runFileName(createStateStoreRunToken({ date, randomBytes: () => runBytes }).runToken);
    const memoryJsonlPath = join(memoryScopeDir, recordFileName);

    await appendJsonlRecord(memoryJsonlPath, firstRecord, { fs: memoryFs });
    await appendJsonlRecord(memoryJsonlPath, secondRecord, { fs: memoryFs });
    const memoryLatest = await readLatestJsonlRecord(memoryJsonlPath, { fs: memoryFs });

    await withTempDir("spx-record-store-boundary-", async (scopeDir) => {
      const realJsonlPath = join(scopeDir, recordFileName);
      await appendJsonlRecord(realJsonlPath, firstRecord);
      await appendJsonlRecord(realJsonlPath, secondRecord);
      const realLatest = await readLatestJsonlRecord(realJsonlPath);

      expect(memoryLatest).toEqual({ ok: true, value: secondRecord });
      expect(realLatest).toEqual(memoryLatest);

      const token = createStateStoreRunToken({ date, randomBytes: () => runBytes });
      const runsDir = join(scopeDir, STATE_STORE_DOMAIN.TEST, STATE_STORE_PATH.RUNS_DIR);
      const runFilePath = join(runsDir, runFileName(token.runToken));
      const redirectTarget = join(scopeDir, "record-store-redirect-target.jsonl");
      const targetContent = `${JSON.stringify({ planted: true })}\n`;
      await writeFile(redirectTarget, targetContent, STATE_STORE_TEXT_ENCODING);
      await mkdir(dirname(runFilePath), { recursive: true });
      await symlink(redirectTarget, runFilePath);

      const created = await createJsonlRunFile(scopeDir, STATE_STORE_DOMAIN.TEST, {
        now: () => date,
        randomBytes: () => runBytes,
      });

      expect(created).toEqual({ ok: false, error: STATE_STORE_ERROR.RUN_FILE_COLLISION_LIMIT });
      await expect(readFile(redirectTarget, STATE_STORE_TEXT_ENCODING)).resolves.toBe(targetContent);
    });
  });
});
