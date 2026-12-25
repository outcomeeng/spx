import { beforeAll, describe, expect, it } from "vitest";

import { nodeFileTree } from "@/lib/file-system/file-tree";
import { PRODUCT_ROOT } from "@testing/harnesses/constants";
import { findReusedNodeLocalSupportFiles } from "@testing/harnesses/spec-tree/fixture-placement";
import {
  type MaterializedSpecTree,
  observeMaterializedSpecTree,
} from "@testing/harnesses/spec-tree/materialized-spec-tree";
import { decisionSignatures, nodeSignatures } from "@testing/harnesses/spec-tree/spec-tree-source";

describe("spec-tree fixtures on the real file system", () => {
  let observed: MaterializedSpecTree;
  let reusedSupportFiles: Awaited<ReturnType<typeof findReusedNodeLocalSupportFiles>>;

  beforeAll(async () => {
    [observed, reusedSupportFiles] = await Promise.all([
      observeMaterializedSpecTree(),
      findReusedNodeLocalSupportFiles(nodeFileTree, PRODUCT_ROOT),
    ]);
  });

  it("removes the temp product directory after the callback returns", () => {
    expect(observed.existedDuringCallback).toBe(true);
    expect(observed.existsAfterCallback).toBe(false);
  });

  it("reads the materialized fixture as its in-memory source reads", () => {
    const { filesystem, memory } = observed;

    expect(memory.product?.title).toBe(observed.fixture.product.title);
    expect(filesystem.product?.title).toBe(memory.product?.title);
    expect(nodeSignatures(memory).length).toBeGreaterThan(0);
    expect(nodeSignatures(filesystem)).toEqual(nodeSignatures(memory));
    expect(decisionSignatures(memory).length).toBeGreaterThan(0);
    expect(decisionSignatures(filesystem)).toEqual(decisionSignatures(memory));
  });

  it("refuses a fixture path that climbs out of the product directory and writes nothing there", () => {
    expect(observed.climbingWriteRefused).toBe(true);
    expect(observed.climbingPathExists).toBe(false);
  });

  it("finds no node-local support file of the product's spec tree reused across test files", () => {
    expect(reusedSupportFiles).toEqual([]);
  });
});
