import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { DEFAULT_CONFIG } from "@/config/defaults";
import { SESSION_FILE_EXTENSION } from "@/domains/session/archive";
import { SESSION_FILE_ENCODING, SESSION_STATUSES } from "@/domains/session/types";
import { sampleSessionContent, sampleSessionId } from "@testing/generators/session/session";
import { createSessionHarness } from "@testing/harnesses/session/temp-harness";

describe("Scenario: the session harness in a temp directory", () => {
  it("creates one subdirectory per session status, writes sessions there, and removes all of it on cleanup", async () => {
    const harness = await createSessionHarness();
    try {
      expect(new Set(await readdir(harness.sessionsDir))).toEqual(
        new Set(SESSION_STATUSES.map((status) => DEFAULT_CONFIG.sessions.statusDirs[status])),
      );
      const id = sampleSessionId();
      const content = sampleSessionContent();
      for (const status of SESSION_STATUSES) {
        expect((await stat(harness.statusDir(status))).isDirectory()).toBe(true);
        await harness.writeRawSession(status, id, content);
        expect(await readFile(join(harness.statusDir(status), `${id}${SESSION_FILE_EXTENSION}`), SESSION_FILE_ENCODING))
          .toBe(content);
      }
    } finally {
      await harness.cleanup();
    }
    expect(existsSync(harness.sessionsDir)).toBe(false);
  });
});
