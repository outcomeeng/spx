import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  appendJsonlRecord,
  formatStateStoreError,
  latestNonEmptyJsonlLine,
  parseStateStoreError,
  readLatestJsonlRecord,
  STATE_STORE_ERROR,
} from "@/lib/state-store";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";

describe("state-store JSONL records", () => {
  function inMemoryFilePath(): string {
    const dir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    return join(dir, "records.jsonl");
  }

  it("appends records and reads the latest record", async () => {
    const [firstRecord, secondRecord] = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.jsonRecordPair());
    const fs = createInMemoryStateStoreFileSystem();
    const filePath = inMemoryFilePath();

    expect(await appendJsonlRecord(filePath, firstRecord, { fs })).toEqual({ ok: true, value: filePath });
    expect(await appendJsonlRecord(filePath, secondRecord, { fs })).toEqual({ ok: true, value: filePath });

    expect(await readLatestJsonlRecord(filePath, { fs })).toEqual({ ok: true, value: secondRecord });
  });

  it("ignores blank trailing lines and malformed latest lines", async () => {
    const [firstRecord] = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.jsonRecordPair());
    const fs = createInMemoryStateStoreFileSystem();
    const filePath = inMemoryFilePath();
    const malformedLine = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.scopeToken());
    await fs.mkdir(dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, `${JSON.stringify(firstRecord)}\n${malformedLine}\n\n`);

    expect(await readLatestJsonlRecord(filePath, { fs })).toEqual({ ok: true, value: firstRecord });
  });

  it("returns the latest non-empty raw line", () => {
    const [firstRecord] = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.jsonRecordPair());
    const latestLine = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.scopeToken());

    expect(latestNonEmptyJsonlLine(`${JSON.stringify(firstRecord)}\n${latestLine}\n\n`)).toBe(latestLine);
  });

  it("parses state-store error codes and details without consumer string replacement", () => {
    const detail = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.branchIdentity());
    const formatted = formatStateStoreError(STATE_STORE_ERROR.RECORD_WRITE_FAILED, detail);

    expect(parseStateStoreError(STATE_STORE_ERROR.RECORD_ALREADY_EXISTS)).toEqual({
      code: STATE_STORE_ERROR.RECORD_ALREADY_EXISTS,
    });
    expect(parseStateStoreError(formatted)).toEqual({
      code: STATE_STORE_ERROR.RECORD_WRITE_FAILED,
      detail,
    });
    expect(parseStateStoreError(detail)).toBeUndefined();
  });

  it("returns undefined when the file is absent", async () => {
    const fs = createInMemoryStateStoreFileSystem();
    const filePath = inMemoryFilePath();

    expect(await readLatestJsonlRecord(`${filePath}.missing`, { fs })).toEqual({ ok: true, value: undefined });
  });
});
