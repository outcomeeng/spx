import { describe, expect, it } from "vitest";

import { nodeFileTree } from "@/lib/file-system/file-tree";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { arbitraryFileTreeProduct } from "@testing/generators/test-environment/in-memory-file-tree";
import {
  readProductTree,
  withFileTreeBoundaryDir,
  writeProductTree,
} from "@testing/harnesses/test-environment/file-tree-boundary";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

describe("in-memory file tree, real boundary", () => {
  it("reads the same Nodes, specs and status claims as the real file system", async () => {
    const product = sampleGeneratedValue(arbitraryFileTreeProduct());
    await withFileTreeBoundaryDir(async (productDir) => {
      const memory = createInMemoryFileTree();
      await writeProductTree(nodeFileTree, productDir, product);
      await writeProductTree(memory, productDir, product);

      const fromDisk = await readProductTree(nodeFileTree, productDir, product.selection);
      const fromMemory = await readProductTree(memory, productDir, product.selection);

      expect(fromDisk.nodes.length).toBeGreaterThan(0);
      expect(fromMemory).toEqual(fromDisk);
    });
  });
});
