import { beforeAll, describe, expect, it } from "vitest";

import { MINIMAL_SPEC_TREE_CONFIG } from "@testing/generators/config/config";
import {
  type EnvironmentObservations,
  observeTestEnvironments,
} from "@testing/harnesses/test-environment/environment-observations";

describe("test environments on the real file system", () => {
  let observed: EnvironmentObservations;

  beforeAll(async () => {
    observed = await observeTestEnvironments();
  });

  it("creates a directory under os.tmpdir() for the callback, removes it, and passes on its result or rejection", () => {
    const { payload, rejected, result, returned } = observed.primitive;

    expect(result).toBe(payload);
    expect(rejected.received).toBe(rejected.thrown);
    for (const directory of [returned, rejected.directory]) {
      expect(directory.underTempRoot).toBe(true);
      expect(directory.existedDuringCallback).toBe(true);
      expect(directory.existsAfterwards).toBe(false);
    }
    expect(returned.path).not.toBe(rejected.directory.path);
  });

  it("materializes the product config file from the Config into a fresh temp directory", () => {
    const { config, directory } = observed.environment;

    expect(directory.underTempRoot).toBe(true);
    expect(directory.existedDuringCallback).toBe(true);
    expect(config).toEqual({ ok: true, value: MINIMAL_SPEC_TREE_CONFIG });
  });

  it("removes the temp directory after the callback returns", () => {
    expect(observed.environment.directory.existsAfterwards).toBe(false);
  });

  it("removes the temp directory and passes on the original rejection, an Error or not, unchanged", () => {
    for (const { directory, received, thrown } of observed.rejections) {
      expect(received).toBe(thrown);
      expect(directory.existedDuringCallback).toBe(true);
      expect(directory.existsAfterwards).toBe(false);
    }
  });

  it("removes only the inner temp directory when a nested callback returns", () => {
    expect(observed.nested).toEqual({ innerExists: false, outerExists: true, distinct: true });
  });

  it("writes each helper's file under the temp product directory, where later reads see it", () => {
    for (const write of observed.environment.writes) {
      expect(write.throughEnvironment).toBe(write.expected);
      expect(write.throughFileSystem).toBe(write.expected);
    }
  });

  it("removes the directory of a callback that returns at once, throws at once, or suspends", () => {
    expect(observed.removed).toHaveLength(3);
    for (const directory of observed.removed) {
      expect(directory.existedDuringCallback).toBe(true);
      expect(directory.existsAfterwards).toBe(false);
    }
  });

  it("gives two parallel environments a directory each, neither holding the other's file", () => {
    const { parallel } = observed;

    expect(new Set(parallel.map(({ path }) => path)).size).toBe(parallel.length);
    for (const { fileName, names } of parallel) {
      const others = parallel.map((other) => other.fileName).filter((name) => name !== fileName);
      expect(names).toContain(fileName);
      for (const other of others) expect(names).not.toContain(other);
    }
  });

  it("recognizes every node of a materialized tree and resolves its spec file to its directory", () => {
    const { snapshot, tree } = observed.environment;

    expect(tree.entries.length).toBeGreaterThan(0);
    for (const entry of tree.entries) {
      const node = snapshot.allNodes.find(({ id }) => id === entry.path);
      expect(node?.kind).toBe(entry.kind);
      expect(node?.ref?.path).toBe(entry.fixturePath);
    }
  });

  it("refuses to remove a directory outside os.tmpdir(), which stays as it was, and removes its own", () => {
    expect(observed.outside).toEqual({ refused: true, intact: true });
    expect(observed.primitive.returned.underTempRoot).toBe(true);
    expect(observed.primitive.returned.existsAfterwards).toBe(false);
  });
});
