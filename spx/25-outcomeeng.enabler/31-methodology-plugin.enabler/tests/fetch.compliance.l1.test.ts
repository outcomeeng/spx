import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  FETCH_ARGUMENT_FLAGS,
  INSTRUCTION_TEMPLATE_RELATIVE_PATH,
  METHODOLOGY_TREE_ROOT,
  PLUGINS_REPOSITORY,
  runMethodologyFetch,
} from "@/lib/methodology";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import {
  arbitraryDisagreeingPluginsContent,
  arbitraryMarkdownBody,
  arbitraryPluginsContent,
  arbitraryTemplateDisagreeingPluginsContent,
  arbitraryTemplateLessPluginsContent,
  arbitraryUnsafeTreeSegment,
} from "@testing/generators/methodology/plugin";
import { arbitraryMethodologyLine, arbitraryMethodologyVersion } from "@testing/generators/methodology/tree";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { withInMemoryPluginsRepository } from "@testing/harnesses/methodology/in-memory-plugins-repository";

describe("methodology fetch compliance", () => {
  it("replaces the whole target line directory and writes nothing outside it", async () => {
    const version = sampleGeneratedValue(arbitraryMethodologyVersion());
    await withInMemoryPluginsRepository(
      sampleGeneratedValue(arbitraryPluginsContent(version.text)),
      async (repository) => {
        const staleName = sampleGeneratedValue(arbitraryPathSegment());
        const bystanderText = sampleGeneratedValue(arbitraryMarkdownBody());
        const stalePath = join(repository.packageRoot, METHODOLOGY_TREE_ROOT, version.line, staleName);
        const otherLinePath = join(
          repository.packageRoot,
          METHODOLOGY_TREE_ROOT,
          sampleGeneratedValue(arbitraryMethodologyLine().filter((line) => line !== version.line)),
          staleName,
        );
        const rootPath = join(repository.packageRoot, staleName);
        for (const path of [stalePath, otherLinePath, rootPath]) {
          await repository.dependencies.fs.writeFile(path, bystanderText);
        }

        await repository.seedMigration(version.line);
        const outcome = await runMethodologyFetch({
          repository: PLUGINS_REPOSITORY,
          repositoryUrl: repository.repositoryDir,
          revision: repository.revision,
          packageRoot: repository.packageRoot,
          dependencies: repository.dependencies,
        });

        expect(outcome.ok).toBe(true);
        await expect(repository.dependencies.fs.isFile(stalePath)).resolves.toBe(false);
        await expect(repository.dependencies.fs.readFile(otherLinePath)).resolves.toBe(bystanderText);
        await expect(repository.dependencies.fs.readFile(rootPath)).resolves.toBe(bystanderText);
      },
    );
  });

  it("takes the line from methodology.provides when the fetched plugin manifests declare it", async () => {
    const version = sampleGeneratedValue(arbitraryMethodologyVersion());
    await withInMemoryPluginsRepository(
      sampleGeneratedValue(arbitraryPluginsContent(version.text)),
      async (repository) => {
        await repository.seedMigration(version.line);
        const outcome = await runMethodologyFetch({
          repository: PLUGINS_REPOSITORY,
          repositoryUrl: repository.repositoryDir,
          revision: repository.revision,
          packageRoot: repository.packageRoot,
          dependencies: repository.dependencies,
        });
        expect(outcome).toMatchObject({ ok: true, value: { line: version.line } });
        await expect(repository.listDirectory(join(repository.packageRoot, METHODOLOGY_TREE_ROOT))).resolves.toEqual([
          version.line,
        ]);
      },
    );
  });

  it("requires the line argument when no fetched plugin manifest declares what it provides", async () => {
    await withInMemoryPluginsRepository(sampleGeneratedValue(arbitraryPluginsContent()), async (repository) => {
      const outcome = await runMethodologyFetch({
        repository: PLUGINS_REPOSITORY,
        repositoryUrl: repository.repositoryDir,
        revision: repository.revision,
        packageRoot: repository.packageRoot,
        dependencies: repository.dependencies,
      });
      expect(outcome.ok).toBe(false);
      expect(outcome.ok ? "" : outcome.error).toContain(FETCH_ARGUMENT_FLAGS.LINE);
      await expect(repository.listDirectory(join(repository.packageRoot, METHODOLOGY_TREE_ROOT))).resolves.toEqual([]);
    });
  });

  it("takes the line from the argument when no manifest declares one", async () => {
    const line = sampleGeneratedValue(arbitraryMethodologyLine());
    await withInMemoryPluginsRepository(sampleGeneratedValue(arbitraryPluginsContent()), async (repository) => {
      await repository.seedMigration(line);
      const outcome = await runMethodologyFetch({
        repository: PLUGINS_REPOSITORY,
        repositoryUrl: repository.repositoryDir,
        revision: repository.revision,
        line,
        packageRoot: repository.packageRoot,
        dependencies: repository.dependencies,
      });
      expect(outcome).toMatchObject({ ok: true, value: { line } });
      await expect(repository.listDirectory(join(repository.packageRoot, METHODOLOGY_TREE_ROOT))).resolves.toEqual([
        line,
      ]);
    });
  });

  it("fails when the coding agents' manifests disagree on the line they provide", async () => {
    await withInMemoryPluginsRepository(
      sampleGeneratedValue(arbitraryDisagreeingPluginsContent()),
      async (repository) => {
        const outcome = await runMethodologyFetch({
          repository: PLUGINS_REPOSITORY,
          repositoryUrl: repository.repositoryDir,
          revision: repository.revision,
          packageRoot: repository.packageRoot,
          dependencies: repository.dependencies,
        });
        expect(outcome.ok).toBe(false);
        await expect(repository.listDirectory(join(repository.packageRoot, METHODOLOGY_TREE_ROOT))).resolves.toEqual(
          [],
        );
      },
    );
  });

  it("rejects a manifest declaring a traversal-shaped provides and creates no directory for it", async () => {
    // The declared provides reaches the line the fetch writes, so a traversal,
    // separator, or empty value is refused before any path is composed.
    const unsafe = sampleGeneratedValue(arbitraryUnsafeTreeSegment());
    await withInMemoryPluginsRepository(sampleGeneratedValue(arbitraryPluginsContent(unsafe)), async (repository) => {
      const outcome = await runMethodologyFetch({
        repository: PLUGINS_REPOSITORY,
        repositoryUrl: repository.repositoryDir,
        revision: repository.revision,
        packageRoot: repository.packageRoot,
        dependencies: repository.dependencies,
      });

      expect(outcome.ok, unsafe).toBe(false);
      await expect(repository.listDirectory(join(repository.packageRoot, METHODOLOGY_TREE_ROOT))).resolves.toEqual([]);
    });
  });

  it("rejects a patch-versioned line and creates no directory for it", async () => {
    const version = sampleGeneratedValue(arbitraryMethodologyVersion());
    await withInMemoryPluginsRepository(sampleGeneratedValue(arbitraryPluginsContent()), async (repository) => {
      const outcome = await runMethodologyFetch({
        repository: PLUGINS_REPOSITORY,
        repositoryUrl: repository.repositoryDir,
        revision: repository.revision,
        line: version.text,
        packageRoot: repository.packageRoot,
        dependencies: repository.dependencies,
      });
      expect(outcome.ok).toBe(false);
      await expect(repository.listDirectory(join(repository.packageRoot, METHODOLOGY_TREE_ROOT))).resolves.toEqual([]);
    });
  });

  it("fails naming the template source and writes nothing when a coding agent's built plugin carries no template_version", async () => {
    const version = sampleGeneratedValue(arbitraryMethodologyVersion());
    await withInMemoryPluginsRepository(
      sampleGeneratedValue(arbitraryTemplateLessPluginsContent(version.text)),
      async (repository) => {
        await repository.seedMigration(version.line);
        const outcome = await runMethodologyFetch({
          repository: PLUGINS_REPOSITORY,
          repositoryUrl: repository.repositoryDir,
          revision: repository.revision,
          packageRoot: repository.packageRoot,
          dependencies: repository.dependencies,
        });
        expect(outcome.ok).toBe(false);
        expect(outcome.ok ? "" : outcome.error).toContain(INSTRUCTION_TEMPLATE_RELATIVE_PATH);
        await expect(repository.listDirectory(join(repository.packageRoot, METHODOLOGY_TREE_ROOT))).resolves.toEqual(
          [],
        );
      },
    );
  });

  it("fails naming the template source and each disagreeing version, and writes nothing, when the built plugins disagree on template_version", async () => {
    const version = sampleGeneratedValue(arbitraryMethodologyVersion());
    await withInMemoryPluginsRepository(
      sampleGeneratedValue(arbitraryTemplateDisagreeingPluginsContent(version.text)),
      async (repository) => {
        await repository.seedMigration(version.line);
        const outcome = await runMethodologyFetch({
          repository: PLUGINS_REPOSITORY,
          repositoryUrl: repository.repositoryDir,
          revision: repository.revision,
          packageRoot: repository.packageRoot,
          dependencies: repository.dependencies,
        });
        expect(outcome.ok).toBe(false);
        expect(outcome.ok ? "" : outcome.error).toContain(INSTRUCTION_TEMPLATE_RELATIVE_PATH);
        for (const agentContent of repository.content.agents.values()) {
          expect(outcome.ok ? "" : outcome.error).toContain(agentContent.templateVersion);
        }
        await expect(repository.listDirectory(join(repository.packageRoot, METHODOLOGY_TREE_ROOT))).resolves.toEqual(
          [],
        );
      },
    );
  });
});
