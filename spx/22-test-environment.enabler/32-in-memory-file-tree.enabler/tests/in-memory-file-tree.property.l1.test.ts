import { posix } from "node:path";

import { describe, expect, it } from "vitest";

import {
  arbitraryFileTreeWriteScenario,
  compareCodeUnits,
  FILE_TREE_WRITE_KIND,
} from "@testing/generators/test-environment/in-memory-file-tree";
import { assertProperty, PROPERTY_CLASSIFICATION } from "@testing/harnesses/property/property";
import { createInMemoryFileTree, FILE_TREE_ERROR_CODE } from "@testing/harnesses/test-environment/in-memory-file-tree";

describe("in-memory file tree", () => {
  it("reads back the last write, lists exactly the entries below each directory, and fails a never-written or removed read", async () => {
    await assertProperty(
      arbitraryFileTreeWriteScenario(),
      async (scenario) => {
        const tree = createInMemoryFileTree();
        for (const write of scenario.writes) {
          if (write.kind === FILE_TREE_WRITE_KIND.FILE) await tree.writeText(write.path, write.text);
          else tree.writeDirectory(write.path);
        }

        for (const [path, text] of scenario.files) {
          expect(await tree.readText(path)).toBe(text);
          expect(tree.readTextSync(path)).toBe(text);
        }
        for (const [directory, names] of scenario.listings) {
          const entries = await tree.readDirectory(directory);
          expect(entries.map(({ name }) => name).sort(compareCodeUnits)).toEqual(names);
          for (const entry of entries) {
            expect(entry.isFile).toBe(scenario.files.has(`${directory}/${entry.name}`));
            expect(entry.isDirectory).toBe(!entry.isFile);
          }
        }
        await expect(tree.readText(scenario.neverWritten)).rejects.toMatchObject({
          code: FILE_TREE_ERROR_CODE.NOT_FOUND,
        });
        await expect(tree.readDirectory(scenario.neverWritten)).rejects.toMatchObject({
          code: FILE_TREE_ERROR_CODE.NOT_FOUND,
        });

        for (const path of scenario.files.keys()) {
          await tree.removeFile(path);
          await expect(tree.readText(path)).rejects.toMatchObject({ code: FILE_TREE_ERROR_CODE.NOT_FOUND });
          const remaining = await tree.readDirectory(posix.dirname(path));
          expect(remaining.map(({ name }) => name)).not.toContain(posix.basename(path));
        }
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });
});
