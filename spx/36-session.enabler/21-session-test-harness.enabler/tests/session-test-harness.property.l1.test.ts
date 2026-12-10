import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { SESSION_FILE_EXTENSION } from "@/domains/session/archive";
import { SESSION_STATUSES } from "@/domains/session/types";
import { arbitrarySessionContent, arbitrarySessionId } from "@testing/generators/session/session";
import { assertProperty, PROPERTY_LEVEL } from "@testing/harnesses/property/property";
import { createInMemorySessionHarness } from "@testing/harnesses/session/harness";

describe("in-memory sessions", () => {
  it("reads back every session with its content, listed in the one directory of its status", async () => {
    await assertProperty(
      fc.tuple(arbitrarySessionId(), arbitrarySessionContent()),
      async ([id, content]) => {
        for (const status of SESSION_STATUSES) {
          const harness = await createInMemorySessionHarness();

          await harness.writeRawSession(status, id, content);

          expect(await harness.readSession(status, id)).toBe(content);
          for (const listed of SESSION_STATUSES) {
            expect(await harness.fs.readdir(harness.statusDir(listed))).toEqual(
              listed === status ? [`${id}${SESSION_FILE_EXTENSION}`] : [],
            );
            expect(await harness.isInStatus(listed, id)).toBe(listed === status);
          }
        }
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});
