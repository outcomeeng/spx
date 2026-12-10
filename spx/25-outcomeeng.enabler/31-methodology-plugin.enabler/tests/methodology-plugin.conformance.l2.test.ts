import { join, posix } from "node:path";

import { describe, expect, it } from "vitest";

import {
  METHODOLOGY_CODING_AGENTS,
  METHODOLOGY_TREE_ROOT,
  MIGRATION_ENTRY_FILE_NAME,
  PLUGINS_REPOSITORY,
  runMethodologyFetch,
} from "@/lib/methodology";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import { arbitraryMarkdownBody, arbitraryPluginsContent } from "@testing/generators/methodology/plugin";
import { arbitraryMethodologyVersion } from "@testing/generators/methodology/tree";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  type PluginsRepository,
  withInMemoryPluginsRepository,
} from "@testing/harnesses/methodology/in-memory-plugins-repository";
import { withPluginsRepository } from "@testing/harnesses/methodology/plugins-repository";
import { shippedMethodologyLines, shippedMigrationObservation } from "@testing/harnesses/methodology/shipped-tree";

/** Fetches the published branch over a package that already holds the line, and reads the trees it leaves. */
async function fetchedTrees(repository: PluginsRepository, line: string): Promise<ReadonlyMap<string, string>> {
  const treeRoot = join(repository.packageRoot, METHODOLOGY_TREE_ROOT);
  await repository.seedMigration(line);
  await repository.dependencies.fs.writeFile(
    join(treeRoot, line, sampleGeneratedValue(arbitraryPathSegment())),
    sampleGeneratedValue(arbitraryMarkdownBody()),
  );
  const outcome = await runMethodologyFetch({
    repository: PLUGINS_REPOSITORY,
    repositoryUrl: repository.repositoryDir,
    revision: repository.branch,
    packageRoot: repository.packageRoot,
    dependencies: repository.dependencies,
  });
  expect(outcome).toMatchObject({ ok: true, value: { line, revision: repository.revision } });
  return repository.readTree(treeRoot);
}

describe("methodology fetch over a real repository", () => {
  it("replaces the line with the trees and source record an in-memory fetch of the same revision writes", async () => {
    const version = sampleGeneratedValue(arbitraryMethodologyVersion());
    const content = sampleGeneratedValue(arbitraryPluginsContent(version.text));
    await withPluginsRepository(content, async (repository) => {
      const fetched = await fetchedTrees(repository, version.line);
      const inMemory = await withInMemoryPluginsRepository(
        content,
        (inMemoryRepository) => fetchedTrees(inMemoryRepository, version.line),
        repository.revision,
      );

      expect(fetched.size).toBeGreaterThan(0);
      expect([...fetched]).toEqual([...inMemory]);
    });
  });
});

describe("shipped migration entry conformance", () => {
  it("resolves each coding agent's recorded migration entry to the one file of its migration directory and the recorded instructions to files beside it", async () => {
    const lines = await shippedMethodologyLines();
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      for (const codingAgent of METHODOLOGY_CODING_AGENTS) {
        const observed = await shippedMigrationObservation(line, codingAgent);
        const subject = `${line} ${codingAgent}`;
        expect(observed.entries, subject).toHaveLength(1);
        expect(posix.basename(observed.entries[0]), subject).toBe(MIGRATION_ENTRY_FILE_NAME);
        expect(observed.instructions.length, subject).toBeGreaterThan(0);
        for (const path of [...observed.entries, ...observed.instructions]) {
          expect(posix.dirname(path), `${subject} ${path}`).toBe(observed.directory);
          expect(observed.recordedFileExists.get(path), `${subject} ${path}`).toBe(true);
        }
      }
    }
  });

  it("has each shipped entry name every recorded instruction by its file name", async () => {
    for (const line of await shippedMethodologyLines()) {
      for (const codingAgent of METHODOLOGY_CODING_AGENTS) {
        const observed = await shippedMigrationObservation(line, codingAgent);
        for (const entry of observed.entries) {
          for (const instruction of observed.instructions) {
            expect(observed.entryText.get(entry), `${line} ${codingAgent} ${instruction}`).toContain(
              posix.basename(instruction),
            );
          }
        }
      }
    }
  });
});
